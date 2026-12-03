import test from 'node:test';
import { CONTENT_SECURITY_POLICY, STANDALONE_CONTENT_SECURITY_POLICY } from '../app/content-security-policy.ts';
import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { runInNewContext } from 'node:vm';

const ROOT = fileURLToPath(new URL('../', import.meta.url)), ORIGIN = 'https://sw.fixture';
const digest = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');
type Metadata = { RELEASE: string; PRECACHE: string[]; HASHES: Record<string,string>; CACHE: string; DOCUMENT_CSP: string };
async function fixture(t: test.TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'saas-sw-build-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await mkdir(join(directory, 'assets'));
  await writeFile(join(directory, 'browser.html'), '<!doctype html><html lang="pt-BR"><body>Static shell<script src="/assets/main.js"></script></body></html>');
  await writeFile(join(directory, 'assets', 'main.js'), 'globalThis.syntheticStaticShell=true;');
  for (const name of ['icon.svg','icon-192.png','icon-512.png','manifest.webmanifest']) await cp(join(ROOT, 'public', name), join(directory, name));
  return directory;
}
async function generate(directory: string, generator = join(ROOT, 'scripts', 'precache.mjs'), mode = 'hosted') {
  const result = spawnSync(process.execPath, [generator, directory, mode], { encoding: 'utf8', cwd: ROOT });
  assert.equal(result.status, 0, result.stderr);
  const source = await readFile(join(directory, 'sw.js'), 'utf8');
  const metadata = JSON.parse(runInNewContext(`${source}\nJSON.stringify({RELEASE,PRECACHE,HASHES,CACHE,DOCUMENT_CSP})`, { self: { addEventListener() {} } })) as Metadata;
  const resources = new Map<string, Uint8Array>();
  for (const path of metadata.PRECACHE) resources.set(path, await readFile(join(directory, path === '/' ? 'index.html' : decodeURIComponent(path))));
  return { source, metadata, resources };
}
function response(body: Uint8Array | string, url: string, headers: Record<string,string> = {}, status = 200, redirected = false): Response {
  const decorate = (value: Response): Response => {
    Object.defineProperty(value, 'url', { value: url });
    Object.defineProperty(value, 'redirected', { value: redirected });
    const clone = value.clone.bind(value);
    value.clone = () => decorate(clone());
    return value;
  };
  return decorate(new Response(body as BodyInit, { status, headers }));
}
class CacheFixture {
  entries = new Map<string,Response>();
  key(input: string | Request) { return new URL(typeof input === 'string' ? input : input.url, ORIGIN).href; }
  async put(input: string | Request, value: Response) { this.entries.set(this.key(input), value.clone()); }
  async match(input: string | Request) { return this.entries.get(this.key(input))?.clone(); }
  async delete(input: string | Request) { return this.entries.delete(this.key(input)); }
  async keys() { return Array.from(this.entries.keys(), key => new Request(key)); }
}
class CacheStorageFixture {
  values = new Map<string,CacheFixture>();
  async open(name: string) { let value = this.values.get(name); if (!value) { value = new CacheFixture(); this.values.set(name, value); } return value; }
  async delete(name: string) { return this.values.delete(name); }
  async keys() { return Array.from(this.values.keys()); }
}
type WorkerEvent = { request?: { url: string; method: string; mode: string }; waitUntil: (promise: Promise<unknown>) => void; respondWith?: (response: Promise<Response>) => void };
function worker(build: Awaited<ReturnType<typeof generate>>, storage = new CacheStorageFixture()) {
  const listeners = new Map<string,(event: WorkerEvent) => void>();
  let offline = false, claims = 0, calls = 0;
  let transform: ((path: string, value: Response) => Response) | undefined;
  runInNewContext(build.source, { Request, Response, URL, Uint8Array, crypto: webcrypto, caches: storage,
    self: { location: { origin: ORIGIN }, addEventListener: (name: string, fn: (event: WorkerEvent) => void) => listeners.set(name, fn), clients: { claim: async () => { claims++; } } },
    fetch: async (input: Request | { url: string }) => {
      calls++;
      if (offline) throw new Error('SYNTHETIC_OFFLINE');
      const path = new URL(input.url).pathname, bytes = build.resources.get(path);
      if (!bytes) throw new Error('Unexpected fixture fetch');
      const value = response(bytes, `${ORIGIN}${path}`, path === '/' ? { 'Cache-Control': 'no-store', 'Content-Security-Policy': build.metadata.DOCUMENT_CSP } : {});
      return transform ? transform(path, value) : value;
    },
  });
  async function lifecycle(name: 'install'|'activate') {
    const promises: Promise<unknown>[] = [];
    listeners.get(name)!({ waitUntil: value => { promises.push(value); } });
    await Promise.all(promises);
  }
  async function fetch(path: string, method = 'GET', mode = 'cors') {
    const background: Promise<unknown>[] = []; let result: Promise<Response> | undefined;
    listeners.get('fetch')!({ request: { url: new URL(path, ORIGIN).href, method, mode }, waitUntil: value => { background.push(value); }, respondWith: value => { result = value; } });
    if (!result) return { intercepted: false, response: undefined };
    const value = await result; await Promise.all(background);
    return { intercepted: true, response: value };
  }
  return { storage, lifecycle, fetch, claims: () => claims, calls: () => calls, offline: (value: boolean) => { offline = value; }, transform: (fn?: typeof transform) => { transform = fn; } };
}

test('official generation derives exact recursive allowlist, root digest and deterministic release from actual files', async t => {
  const directory = await fixture(t);
  await mkdir(join(directory, 'assets', 'nested'));
  await writeFile(join(directory, 'assets', 'nested', 'extra file.css'), 'body{color:green}');
  const a = await generate(directory), b = await generate(directory);
  assert.deepEqual(a.metadata, b.metadata); assert.equal(a.source, b.source);
  assert.match(a.metadata.RELEASE, /^[a-f0-9]{64}$/); assert.equal(a.metadata.CACHE, `folego-shell-${a.metadata.RELEASE}`);
  assert.ok(a.metadata.PRECACHE.includes('/assets/nested/extra%20file.css'));
  assert.equal(a.metadata.HASHES['/'], digest(await readFile(join(directory, 'index.html'))));
  assert.equal(a.metadata.PRECACHE.length, a.resources.size);
  for (const [path, bytes] of a.resources) assert.equal(a.metadata.HASHES[path], digest(bytes));
  for (const path of ['/api','/api/capabilities','/signin-with-chatgpt','/export','/sw.js','/index.html']) assert.equal(a.metadata.PRECACHE.includes(path), false);
});

test('official generator paths match native Request pathnames and serve ordinary punctuation and encoded delimiters offline', async t => {
  const directory = await fixture(t);
  const assets = [
    ['chunk@1.js', '/assets/chunk@1.js'], ['chunk+1.js', '/assets/chunk+1.js'],
    ['currency$1.js', '/assets/currency$1.js'], ['amp&1.js', '/assets/amp&1.js'],
    ['comma,1.js', '/assets/comma,1.js'], ['semi;1.js', '/assets/semi;1.js'],
    ['equal=1.js', '/assets/equal=1.js'], ['colon:1.js', '/assets/colon:1.js'],
    ['square[1].js', '/assets/square[1].js'], ['extra file.css', '/assets/extra%20file.css'],
    ['query?.js', '/assets/query%3F.js'], ['fragment#.js', '/assets/fragment%23.js'],
    ['match$&.js', '/assets/match$&.js'], ['dollar$$.js', '/assets/dollar$$.js'],
    ['before$`.js', '/assets/before$%60.js'], ["after$'.js", "/assets/after$'.js"],
  ];
  for (const [name] of assets) await writeFile(join(directory, 'assets', name), `/* exact static bytes for ${name} */`);
  await mkdir(join(directory, 'assets', 'nested@+'));
  await writeFile(join(directory, 'assets', 'nested@+', 'combined[$&;,=:].js'), '/* exact nested asset */');
  const build = await generate(directory), w = worker(build);
  await w.lifecycle('install'); await w.lifecycle('activate'); w.offline(true);
  const cases = [...assets, ['nested@+/combined[$&;,=:].js', '/assets/nested@+/combined[$&;,=:].js']];
  for (const [name, pathname] of cases) {
    // A real Request canonicalizes the reference; the generated worker decides interception using its actual URL.
    const request = new Request(`${ORIGIN}${pathname}`);
    const result = await w.fetch(request.url);
    assert.equal(result.intercepted, true, name);
    assert.equal(new URL(request.url).pathname, pathname);
    assert.ok(build.metadata.PRECACHE.includes(pathname), name);
    const original = await readFile(join(directory, 'assets', name));
    assert.equal(digest(new Uint8Array(await result.response!.arrayBuffer())), digest(original), name);
    assert.equal(build.metadata.HASHES[pathname], digest(original), name);
  }
  for (const path of ['/assets/query?.js', '/assets/fragment#.js']) assert.equal(build.metadata.PRECACHE.includes(path), false);
});

for (const invalid of ['ambiguous%40.js', 'encoded%2Fsegment.js', 'literal\\backslash.js']) test(`ambiguous asset filename ${invalid} rejects generation without publishing a replacement`, async t => {
  const directory = await fixture(t), original = await generate(directory);
  await writeFile(join(directory, 'assets', invalid), '/* must never become a precache URL */');
  const result = spawnSync(process.execPath, [join(ROOT, 'scripts', 'precache.mjs'), directory, 'hosted'], { encoding: 'utf8' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Build asset names must not contain percent or backslash characters/);
  assert.equal(await readFile(join(directory, 'sw.js'), 'utf8'), original.source);
});

test('release changes for shell, static resource, asset list and SW implementation bytes', async t => {
  const directory = await fixture(t), releases = [(await generate(directory)).metadata.RELEASE];
  for (const [name, bytes] of [['index.html','<html>Release B static shell</html>'], ['icon.svg','<svg>Changed icon bytes</svg>'], ['assets/new.js','globalThis.newBuildAsset=true;']]) {
    await writeFile(join(directory, name), bytes); releases.push((await generate(directory)).metadata.RELEASE);
  }
  const generator = join(directory, 'tool', 'scripts', 'precache.mjs');
  await mkdir(dirname(generator), { recursive: true }); await cp(join(ROOT, 'scripts', 'precache.mjs'), generator);
  await mkdir(join(directory, 'tool', 'public'));
  await mkdir(join(directory, 'tool', 'app'));
  await cp(join(ROOT, 'app', 'content-security-policy.ts'), join(directory, 'tool', 'app', 'content-security-policy.ts'));
  await writeFile(join(directory, 'tool', 'public', 'sw.js'), `${await readFile(join(ROOT, 'public', 'sw.js'), 'utf8')}\n// A changed SW implementation release.\n`);
  releases.push((await generate(directory, generator)).metadata.RELEASE);
  assert.equal(new Set(releases).size, releases.length);
});

test('missing or linked build asset rejects generation without replacing an existing SW artifact', async t => {
  const directory = await fixture(t);
  const original = await generate(directory);
  await rm(join(directory, 'icon-192.png'));
  const missing = spawnSync(process.execPath, [join(ROOT, 'scripts', 'precache.mjs'), directory, 'hosted'], { encoding: 'utf8' });
  assert.notEqual(missing.status, 0); assert.equal(await readFile(join(directory, 'sw.js'), 'utf8'), original.source);
  await cp(join(ROOT, 'public', 'icon-192.png'), join(directory, 'icon-192.png'));
  await symlink(join(directory, 'icon.svg'), join(directory, 'assets', 'linked.svg'));
  const linked = spawnSync(process.execPath, [join(ROOT, 'scripts', 'precache.mjs'), directory, 'hosted'], { encoding: 'utf8' });
  assert.notEqual(linked.status, 0); assert.equal(await readFile(join(directory, 'sw.js'), 'utf8'), original.source);
});

test('generated worker installs and serves only verified root/assets offline, with no duplicate root fetch', async t => {
  const build = await generate(await fixture(t)), w = worker(build);
  await w.lifecycle('install'); assert.equal(w.calls(), build.metadata.PRECACHE.length);
  await w.lifecycle('activate'); assert.equal(w.claims(), 1);
  const online = await w.fetch('/', 'GET', 'navigate'); assert.equal(await online.response!.text(), Buffer.from(build.resources.get('/')!).toString());
  assert.equal(w.calls(), build.metadata.PRECACHE.length + 1);
  w.offline(true);
  for (const path of build.metadata.PRECACHE) {
    const offline = await w.fetch(path, 'GET', path === '/' ? 'navigate' : 'cors');
    assert.equal(offline.intercepted, true); assert.equal(digest(new Uint8Array(await offline.response!.arrayBuffer())), build.metadata.HASHES[path]);
  }
});

test('private/auth/export/unknown/query/foreign/credential URLs and non-GET never enter respondWith or cache', async t => {
  const build = await generate(await fixture(t)), w = worker(build);
  await w.lifecycle('install'); const calls = w.calls();
  for (const path of ['/api','/api/capabilities','/api/v1/finance/snapshot','/api/bank/status','/signin-with-chatgpt','/callback?token=PRIVATE',
    '/session','/logout','/export','/download','/unknown','/assets/not-built.js','/?','/icon.svg?','/?account=PRIVATE','/icon.svg?token=PRIVATE',
    'https://foreign.fixture/','https://username:password@sw.fixture/']) {
    assert.equal((await w.fetch(path, 'GET', 'navigate')).intercepted, false, path);
  }
  for (const method of ['POST','PUT','DELETE']) assert.equal((await w.fetch('/', method)).intercepted, false);
  assert.equal(w.calls(), calls);
  const cached = await (await w.storage.open(build.metadata.CACHE)).keys();
  assert.deepEqual(cached.map(value => new URL(value.url).pathname).sort(), [...build.metadata.PRECACHE].sort());
});

for (const failure of ['login-root','private-root','redirect-root','http401-root','http500-root','missing-asset','private-asset','no-store-asset','wrong-bytes-asset'] as const) {
  test(`install failure ${failure} preserves old active cache and removes only the incomplete new release`, async t => {
    const directory = await fixture(t), a = await generate(directory), storage = new CacheStorageFixture(), active = worker(a, storage);
    await active.lifecycle('install');
    await writeFile(join(directory, 'index.html'), '<!doctype html><html>Release B</html>');
    const b = await generate(directory), candidate = worker(b, storage);
    candidate.transform((path, value) => {
      if (path === '/') {
        if (failure === 'login-root') return response('<html>PRIVATE_LOGIN_SENTINEL</html>', `${ORIGIN}/`, { 'Cache-Control': 'no-store', 'Content-Security-Policy': b.metadata.DOCUMENT_CSP });
        if (failure === 'private-root') return response(b.resources.get('/')!, `${ORIGIN}/`, { 'Cache-Control': 'private', 'Content-Security-Policy': b.metadata.DOCUMENT_CSP });
        if (failure === 'redirect-root') return response(b.resources.get('/')!, `${ORIGIN}/`, { 'Content-Security-Policy': b.metadata.DOCUMENT_CSP }, 200, true);
        if (failure === 'http401-root' || failure === 'http500-root') return response('PRIVATE_ERROR_SENTINEL', `${ORIGIN}/`, {}, failure === 'http401-root' ? 401 : 500);
      }
      if (path === '/assets/main.js') {
        if (failure === 'missing-asset') return response('missing', `${ORIGIN}${path}`, {}, 404);
        if (failure === 'private-asset' || failure === 'no-store-asset') return response(b.resources.get(path)!, `${ORIGIN}${path}`, { 'Cache-Control': failure === 'private-asset' ? 'private' : 'no-store' });
        if (failure === 'wrong-bytes-asset') return response('PRIVATE_DYNAMIC_SENTINEL', `${ORIGIN}${path}`);
      }
      return value;
    });
    await assert.rejects(candidate.lifecycle('install'));
    assert.deepEqual(await storage.keys(), [a.metadata.CACHE]);
    active.offline(true); assert.equal(digest(new Uint8Array(await (await active.fetch('/')).response!.arrayBuffer())), a.metadata.HASHES['/']);
  });
}

test('unexpected online root remains a normal network response and never replaces the verified offline shell', async t => {
  const build = await generate(await fixture(t)), w = worker(build);
  await w.lifecycle('install');
  for (const status of [200,401,500]) {
    w.transform(path => response('PRIVATE_SESSION_SENTINEL', `${ORIGIN}${path}`, { 'Cache-Control': 'no-store' }, status));
    const online = await w.fetch('/'); assert.equal(online.response!.status, status); assert.equal(await online.response!.text(), 'PRIVATE_SESSION_SENTINEL');
    w.offline(true); assert.equal(digest(new Uint8Array(await (await w.fetch('/')).response!.arrayBuffer())), build.metadata.HASHES['/']); w.offline(false);
  }
});

test('same-release partial cache is rebuilt; complete cache is verified before reuse or activation', async t => {
  const build = await generate(await fixture(t)), w = worker(build), cache = await w.storage.open(build.metadata.CACHE);
  await cache.put('/', response('PRIVATE_PARTIAL_SENTINEL', `${ORIGIN}/`));
  await cache.put('/api/snapshot', response('PRIVATE_FINANCE_SENTINEL', `${ORIGIN}/api/snapshot`));
  await assert.rejects(w.lifecycle('activate')); assert.equal(w.claims(), 0);
  await w.lifecycle('install'); assert.equal((await (await w.storage.open(build.metadata.CACHE)).keys()).length, build.metadata.PRECACHE.length);
  const calls = w.calls(); w.offline(true); await w.lifecycle('install'); assert.equal(w.calls(), calls);
  await w.lifecycle('activate'); assert.equal(w.claims(), 1);
});

test('activation cleans only own release hashes and known legacy caches, preserving unrelated caches', async t => {
  const build = await generate(await fixture(t)), w = worker(build);
  for (const name of [`folego-shell-${'a'.repeat(64)}`, 'folego-cloud-v1','folego-cloud-v2','other-app-cache','folego-shell-unrelated-metadata']) await w.storage.open(name);
  await w.lifecycle('install'); await w.lifecycle('activate');
  assert.deepEqual((await w.storage.keys()).sort(), [build.metadata.CACHE,'other-app-cache','folego-shell-unrelated-metadata'].sort());
});


test('failed retry of an existing partial same-release cache never deletes its preexisting verified shell', async t => {
  const build = await generate(await fixture(t)), w = worker(build), cache = await w.storage.open(build.metadata.CACHE);
  await cache.put('/', response(build.resources.get('/')!, `${ORIGIN}/`, { 'Cache-Control': 'no-store', 'Content-Security-Policy': CONTENT_SECURITY_POLICY }));
  w.transform((path, value) => path === '/icon.svg' ? response('missing', `${ORIGIN}${path}`, {}, 404) : value);
  await assert.rejects(w.lifecycle('install'));
  assert.deepEqual(await w.storage.keys(), [build.metadata.CACHE]);
  assert.deepEqual((await cache.keys()).map(key => new URL(key.url).pathname), ['/']);
  w.offline(true); assert.equal(digest(new Uint8Array(await (await w.fetch('/')).response!.arrayBuffer())), build.metadata.HASHES['/']);
});

test('background cache quota failure never discards a successful network response', async t => {
  const build = await generate(await fixture(t)), w = worker(build);
  await w.lifecycle('install');
  const cache = await w.storage.open(build.metadata.CACHE);
  cache.put = async () => { throw new Error('SYNTHETIC_CACHE_QUOTA'); };
  const network = await w.fetch('/');
  assert.equal(network.response!.status, 200); assert.equal(digest(new Uint8Array(await network.response!.arrayBuffer())), build.metadata.HASHES['/']);
  w.offline(true); assert.equal(digest(new Uint8Array(await (await w.fetch('/')).response!.arrayBuffer())), build.metadata.HASHES['/']);
});

for (const policy of [null, "default-src 'self'", "default-src 'none'; script-src 'self' 'unsafe-eval'"]) {
  test(`document without exact release CSP rejects install even when every byte matches: ${policy}`, async t => {
    const build = await generate(await fixture(t)), w = worker(build);
    w.transform((path, value) => {
      if (path === '/') {
        if (policy === null) value.headers.delete('Content-Security-Policy');
        else value.headers.set('Content-Security-Policy', policy);
      }
      return value;
    });
    await assert.rejects(w.lifecycle('install'));
    assert.deepEqual(await w.storage.keys(), []);
  });
}

test('policy-only change versions RELEASE with identical shell and asset hashes', async t => {
  const directory = await fixture(t), original = await generate(directory);
  const tool = join(directory, 'policy-tool');
  for (const folder of ['scripts', 'public', 'app']) await mkdir(join(tool, folder), { recursive: true });
  await cp(join(ROOT, 'scripts', 'precache.mjs'), join(tool, 'scripts', 'precache.mjs'));
  await cp(join(ROOT, 'public', 'sw.js'), join(tool, 'public', 'sw.js'));
  const policyFile = join(tool, 'app', 'content-security-policy.ts');
  await cp(join(ROOT, 'app', 'content-security-policy.ts'), policyFile);
  const generator = join(tool, 'scripts', 'precache.mjs');
  const baseline = await generate(directory, generator);
  assert.equal(baseline.metadata.RELEASE, original.metadata.RELEASE);
  await writeFile(policyFile, (await readFile(policyFile, 'utf8')).replace("form-action 'self'", "form-action 'none'"));
  const changed = await generate(directory, generator);
  assert.deepEqual(changed.metadata.HASHES, original.metadata.HASHES);
  assert.deepEqual(changed.metadata.PRECACHE, original.metadata.PRECACHE);
  assert.notEqual(changed.metadata.RELEASE, original.metadata.RELEASE);
  assert.match(changed.source, /form-action 'none'/);
  assert.equal((await generate(directory, generator)).metadata.RELEASE, changed.metadata.RELEASE);
  // Even if two policies later converge, the selected mode remains part of release identity.
  await writeFile(policyFile, `export const CONTENT_SECURITY_POLICY = ${JSON.stringify(CONTENT_SECURITY_POLICY)};\nexport const STANDALONE_CONTENT_SECURITY_POLICY = CONTENT_SECURITY_POLICY;\n`);
  const identicalHosted = await generate(directory, generator, 'hosted');
  const identicalStandalone = await generate(directory, generator, 'standalone');
  assert.equal(identicalHosted.metadata.DOCUMENT_CSP, identicalStandalone.metadata.DOCUMENT_CSP);
  assert.deepEqual(identicalHosted.metadata.HASHES, identicalStandalone.metadata.HASHES);
  assert.notEqual(identicalHosted.metadata.RELEASE, identicalStandalone.metadata.RELEASE);
});

for (const header of [null, "default-src 'self'"]) {
  test(`cached root header is checked on offline read, activation and same-release reuse: ${header}`, async t => {
    const build = await generate(await fixture(t)), w = worker(build);
    await w.lifecycle('install');
    const cache = await w.storage.open(build.metadata.CACHE), root = await cache.match('/');
    assert.equal(root!.headers.get('Content-Security-Policy'), CONTENT_SECURITY_POLICY);
    const bytes = await root!.clone().arrayBuffer();
    if (header === null) root!.headers.delete('Content-Security-Policy');
    else root!.headers.set('Content-Security-Policy', header);
    await cache.put('/', root!);
    assert.equal(digest(new Uint8Array(bytes)), build.metadata.HASHES['/']);
    w.offline(true);
    assert.equal((await w.fetch('/')).response!.type, 'error');
    await assert.rejects(w.lifecycle('activate'));
    assert.equal(w.claims(), 0);
    await assert.rejects(w.lifecycle('install'));
    w.offline(false);
    await w.lifecycle('install'); await w.lifecycle('activate');
    w.offline(true);
    const offline = (await w.fetch('/')).response!;
    assert.equal(offline.headers.get('Content-Security-Policy'), CONTENT_SECURITY_POLICY);
    assert.equal(digest(new Uint8Array(await offline.arrayBuffer())), build.metadata.HASHES['/']);
  });
}

test('matching online bytes without CSP never overwrite the protected cached document', async t => {
  const build = await generate(await fixture(t)), w = worker(build);
  await w.lifecycle('install');
  w.transform((path, value) => { if (path === '/') value.headers.delete('Content-Security-Policy'); return value; });
  const online = (await w.fetch('/')).response!;
  assert.equal(online.headers.get('Content-Security-Policy'), null);
  assert.equal(digest(new Uint8Array(await online.arrayBuffer())), build.metadata.HASHES['/']);
  w.offline(true);
  assert.equal((await w.fetch('/')).response!.headers.get('Content-Security-Policy'), CONTENT_SECURITY_POLICY);
});

for (const mode of [undefined, 'invalid', 'HOSTED', '']) {
  test(`precache rejects absent or invalid policy mode before replacing artifacts: ${mode}`, async t => {
    const directory = await fixture(t), original = await generate(directory);
    const result = spawnSync(process.execPath, [join(ROOT, 'scripts', 'precache.mjs'), directory, ...(mode === undefined ? [] : [mode])], { encoding: 'utf8' });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /hosted\|standalone/);
    assert.equal(await readFile(join(directory, 'sw.js'), 'utf8'), original.source);
  });
}

test('explicit standalone release installs and serves its own policy offline without weakening HOSTED', async t => {
  const directory = await fixture(t), hosted = await generate(directory);
  const standalone = await generate(directory, undefined, 'standalone');
  assert.equal(hosted.metadata.DOCUMENT_CSP, CONTENT_SECURITY_POLICY);
  assert.equal(standalone.metadata.DOCUMENT_CSP, STANDALONE_CONTENT_SECURITY_POLICY);
  assert.notEqual(hosted.metadata.RELEASE, standalone.metadata.RELEASE);
  assert.deepEqual(hosted.metadata.HASHES, standalone.metadata.HASHES);
  const local = worker(standalone);
  await local.lifecycle('install'); await local.lifecycle('activate'); local.offline(true);
  assert.equal((await local.fetch('/')).response!.headers.get('Content-Security-Policy'), STANDALONE_CONTENT_SECURITY_POLICY);
  const strict = worker(hosted);
  strict.transform((path, value) => { if (path === '/') value.headers.set('Content-Security-Policy', STANDALONE_CONTENT_SECURITY_POLICY); return value; });
  await assert.rejects(strict.lifecycle('install'));
  const confined = worker(standalone);
  confined.transform((path, value) => { if (path === '/') value.headers.set('Content-Security-Policy', CONTENT_SECURITY_POLICY); return value; });
  await assert.rejects(confined.lifecycle('install'));
});

test('standalone real static server satisfies official release verification and keeps document/API/errors no-store', async t => {
  const { createAppServer } = await import('../server/server.ts');
  const { createBankService } = await import('../server/bank.ts');
  const { once } = await import('node:events');
  const { request } = await import('node:http');
  const directory = await fixture(t), build = await generate(directory, undefined, 'standalone');
  const server = createAppServer({ dist: directory, bank: createBankService({ ownerFile: join(directory, 'unused-owner.json') }) });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  const address = server.address(); assert.ok(address && typeof address === 'object');
  const origin = `http://127.0.0.1:${address.port}`;
  // Use the actual product header/body over HTTP with its required local Host.
  const get = (path: string): Promise<Response> => new Promise((resolve, reject) => {
    const call = request(`${origin}${path}`, { headers: { Host: '127.0.0.1:4318' } }, incoming => {
      const chunks: Buffer[] = [];
      incoming.on('data', chunk => chunks.push(Buffer.from(chunk)));
      incoming.on('error', reject);
      incoming.on('end', () => resolve(response(Buffer.concat(chunks), `${origin}${path}`,
        Object.fromEntries(Object.entries(incoming.headers).map(([name, value]) => [name, Array.isArray(value) ? value.join(', ') : value ?? ''])), incoming.statusCode)));
    });
    call.on('error', reject); call.end();
  });
  const verified = runInNewContext(`${build.source}\nverified`, {
    Request, Response, URL, Uint8Array, crypto: webcrypto,
    self: { location: { origin }, addEventListener() {} },
  }) as (value: Response, path: string) => Promise<boolean>;
  for (const path of build.metadata.PRECACHE) {
    const served = await get(path);
    assert.equal(served.status, 200, path);
    assert.equal(await verified(served, path), true, path);
    assert.equal(served.headers.get('Content-Security-Policy'), STANDALONE_CONTENT_SECURITY_POLICY);
    assert.equal(served.headers.get('Cache-Control'), path === '/' ? 'no-store' : 'public, max-age=3600', path);
  }
  assert.equal((await get('/sw.js')).headers.get('Cache-Control'), 'no-cache');
  assert.equal((await get('/spa-route')).headers.get('Cache-Control'), 'no-store');
  const api = await get('/api/bank/status');
  assert.equal(api.status, 200); assert.equal(api.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(await api.json(), { configured: false });
  const missing = await get('/missing.js');
  assert.equal(missing.status, 404); assert.equal(missing.headers.get('Cache-Control'), 'no-store');
});
