import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import fs from 'node:fs';
import crypto from 'node:crypto';
import child from 'node:child_process';
import net from 'node:net';
import dns from 'node:dns';
import os from 'node:os';
import timers from 'node:timers';
import { syncBuiltinESMExports } from 'node:module';
import ts from 'typescript';
const base = new URL('../qa/saas-01-worker-sink-checkpoint/native/', import.meta.url);
test('RED-NATIVE-SOURCE: bounded source structure only; does not prove ABI, compilability or native correctness', () => {
  const header = readFileSync(new URL('attempt5-darwin-helper.h', base), 'utf8');
  const source = readFileSync(new URL('attempt5-darwin-helper.c', base), 'utf8');
  const doc = readFileSync(new URL('README.md', base), 'utf8');
  assert.match(header, /A5_MAX_BODY\s+16384u/); assert.match(header, /A5_MAX_FRAMES\s+64u/); assert.match(header, /A5_MAX_HANDLES\s+64u/);
  assert.match(header, /A5_MAX_ENTRIES\s+256u/); assert.match(header, /A5_MAX_FDS\s+4096u/); assert.match(header, /A5_MAX_DIRECTION_BYTES\s+1048576u/);
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  assert.doesNotMatch(code, /\b(?:main|system|popen|execve|execvp|fork|socket|connect|chmod|chown|rename|remove|dlopen|realpath)\s*\(/);
  for (const call of ['openat', 'fstat', 'fstatat', 'fcntl', 'mkdirat', 'write', 'fsync', 'close', 'proc_pidinfo']) assert.match(code, new RegExp(`\\b${call}\\s*\\(`));
  assert.match(code, /O_CREAT\s*\|\s*O_EXCL\s*\|\s*O_WRONLY\s*\|\s*O_NOFOLLOW\s*\|\s*O_CLOEXEC/);
  assert.match(code, /AT_SYMLINK_NOFOLLOW/); assert.match(code, /generation/); assert.match(code, /session/); assert.match(code, /A5_INCONCLUSIVE/);
  assert.match(doc, /does not prove ABI, compilability or native correctness/); assert.match(doc, /compare-and-delete is not atomic/);
  assert.doesNotMatch(doc, /^\s*(?:clang|xcrun|make|codesign|notarytool)\s/m);
});


test('fresh import/factory effect instrumentation: no I/O, env, clock, randomness, crypto, process, listeners or timers', async () => {
  const originals: Array<[object, PropertyKey, PropertyDescriptor]> = [];
  const effects: string[] = [];
  const checkpoint = '/qa/saas-01-worker-sink-checkpoint/';
  const inModule = () => (new Error().stack ?? '').includes(checkpoint);
  function replace(target: object, key: PropertyKey, value: unknown) {
    const original = Object.getOwnPropertyDescriptor(target, key);
    if (!original || !original.configurable) return;
    originals.push([target, key, original]); Object.defineProperty(target, key, { ...original, value });
  }
  function guard(target: object, keys: string[]) {
    for (const key of keys) {
      const original = Object.getOwnPropertyDescriptor(target, key)?.value;
      if (typeof original !== 'function') continue;
      replace(target, key, function(this: unknown, ...args: unknown[]) {
        if (inModule()) { effects.push(key); throw Error('IMPORT_EFFECT_FORBIDDEN'); }
        return Reflect.apply(original, this, args);
      });
    }
  }
  const pendingImports = ['file-identity', 'ed25519-core', 'trust-root-core', 'trust-root', 'receipt', 'cleanup'];
  try {
    guard(fs, ['open', 'openSync', 'readFile', 'readFileSync', 'read', 'readSync', 'stat', 'statSync', 'lstat', 'lstatSync', 'realpath', 'realpathSync', 'writeFile', 'writeFileSync', 'mkdir', 'mkdirSync', 'unlink', 'unlinkSync']);
    guard(fs.promises, ['open', 'readFile', 'stat', 'lstat', 'realpath', 'writeFile', 'mkdir', 'unlink']);
    guard(crypto, ['verify', 'createPublicKey', 'createHash', 'randomBytes', 'randomUUID', 'randomFillSync', 'sign', 'generateKey', 'generateKeyPair', 'generateKeyPairSync']);
    guard(child, ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']);
    guard(net, ['connect', 'createConnection', 'createServer']); guard(dns, ['lookup', 'resolve']);
    guard(os, ['platform', 'arch', 'homedir', 'tmpdir', 'hostname', 'release']);
    guard(timers, ['setTimeout', 'setInterval', 'setImmediate']);
    guard(globalThis, ['setTimeout', 'setInterval', 'setImmediate', 'queueMicrotask', 'fetch']); guard(Date, ['now']);
    guard(process, ['cwd', 'hrtime', 'uptime', 'on', 'addListener', 'once', 'kill']);
    const env = process.env;
    replace(process, 'env', new Proxy(env, { get(target, key) { if (inModule()) { effects.push('env'); throw Error('IMPORT_ENV_FORBIDDEN'); } return Reflect.get(target, key); } }));
    for (const key of ['platform', 'arch', 'argv']) {
      const d = Object.getOwnPropertyDescriptor(process, key);
      if (d?.configurable) {
        originals.push([process, key, d]); Object.defineProperty(process, key, { configurable: true, enumerable: d.enumerable,
          get() { if (inModule()) { effects.push(key); throw Error('IMPORT_HOST_FORBIDDEN'); } return d.value; } });
      }
    }
    syncBuiltinESMExports();
    for (const name of pendingImports) {
      const imported = await import(new URL(`../qa/saas-01-worker-sink-checkpoint/attempt5-preflight-darwin-${name}.mjs?inertness=v1`, import.meta.url).href);
      for (const key of Object.keys(imported).filter(k => k.endsWith('Wrapper'))) {
        const factory = imported[key]; const wrapper = factory();
        for (const operation of Object.values(wrapper)) assert.equal((operation as () => { reasonCode: string })().reasonCode, 'CAPABILITY_UNAVAILABLE');
        assert.throws(() => factory(undefined), /CONFIGURATION_FORBIDDEN/);
      }
    }
  } finally {
    for (const [target, key, descriptor] of originals.reverse()) Object.defineProperty(target, key, descriptor);
    syncBuiltinESMExports();
  }
  assert.deepEqual(effects, []);
});

test('native call allowlist and framing are structural checks only, not C execution', () => {
  const source = readFileSync(new URL('attempt5-darwin-helper.c', base), 'utf8');
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '').replace(/"(?:[^"\\]|\\.)*"/g, '""');
  const allowed = new Set(['if', 'for', 'while', 'switch', 'return', 'sizeof', 'memset', 'memcpy', 'memcmp', 'strlen', 'strcmp',
    'open', 'openat', 'fstat', 'fstatat', 'fcntl', 'mkdirat', 'write', 'fsync', 'close', 'unlinkat', 'proc_pidinfo', 'S_ISREG', 'S_ISDIR']);
  for (const m of code.matchAll(/\b([A-Za-z_][A-Za-z0-9_]*)\s*\(/g)) assert.ok(m[1].startsWith('a5_') || allowed.has(m[1]), m[1]);
  assert.match(code, /input_length - 4u/); assert.match(code, /length - A5_REQUEST_FIXED/);
  assert.match(code, /sequence != s->next_sequence/); assert.match(code, /s->frame_count >= A5_MAX_FRAMES/);
  assert.match(code, /observed >= \(int\)sizeof\(entries\)/); assert.match(code, /h->exclusive = 0; h->quiescent = 0/);
  assert.doesNotMatch(code, /memcpy\(output[^;]*sizeof\(/);
});


test('module graph AST has declaration-only top levels and approved built-in imports', () => {
  const visited = new Set<string>();
  function inspect(url: URL) {
    if (visited.has(url.href)) return; visited.add(url.href);
    const source = readFileSync(url, 'utf8');
    const ast = ts.createSourceFile(url.pathname, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    function initializer(node: ts.Node): void {
      if (ts.isFunctionLike(node)) return;
      if (ts.isCallExpression(node)) assert.equal(node.expression.getText(ast), 'Object.freeze');
      if (ts.isNewExpression(node)) assert.equal(node.expression.getText(ast), 'TextDecoder');
      assert.equal(ts.isAwaitExpression(node), false);
      assert.equal(ts.isTaggedTemplateExpression(node), false);
      ts.forEachChild(node, initializer);
    }
    for (const statement of ast.statements) {
      if (ts.isImportDeclaration(statement)) {
        const specifier = (statement.moduleSpecifier as ts.StringLiteral).text;
        if (specifier.startsWith('node:')) assert.ok(['node:buffer', 'node:crypto', 'node:util'].includes(specifier));
        else { assert.ok(specifier.startsWith('./attempt5-preflight-darwin-')); inspect(new URL(specifier, url)); }
      } else if (ts.isVariableStatement(statement)) {
        for (const declaration of statement.declarationList.declarations) if (declaration.initializer) initializer(declaration.initializer);
      } else assert.ok(ts.isFunctionDeclaration(statement), ts.SyntaxKind[statement.kind]);
    }
  }
  for (const name of ['file-identity', 'ed25519-core', 'trust-root-core', 'trust-root', 'receipt', 'cleanup']) inspect(new URL(`../qa/saas-01-worker-sink-checkpoint/attempt5-preflight-darwin-${name}.mjs`, import.meta.url));
  assert.equal(visited.size, 7); // six new modules plus the unchanged historical parser.
});
