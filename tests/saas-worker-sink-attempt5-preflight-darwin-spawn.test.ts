import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import crypto from 'node:crypto';
import child from 'node:child_process';
import net from 'node:net';
import dns from 'node:dns';
import os from 'node:os';
import timers from 'node:timers';
import { syncBuiltinESMExports } from 'node:module';
// @ts-expect-error Deliberately disconnected ESM contract has no declaration artifact.
import * as spawnModule from '../qa/saas-01-worker-sink-checkpoint/attempt5-preflight-darwin-spawn.mjs';

const { ATTEMPT5_DARWIN_LITERAL_SPAWN, createAttempt5DarwinSpawnCore,
  createAttempt5DarwinSpawnWrapper } = spawnModule;
const HEX = ['a', 'b', 'c', 'd'].map(value => value.repeat(64));

function deepFreeze<T>(value: T, seen = new Set<unknown>()): T {
  if (!value || (typeof value !== 'object' && typeof value !== 'function') || seen.has(value)) return value;
  seen.add(value);
  for (const descriptor of Object.values(Object.getOwnPropertyDescriptors(value))) {
    if (Object.hasOwn(descriptor, 'value')) deepFreeze(descriptor.value, seen);
  }
  return Object.freeze(value);
}

function request() {
  return deepFreeze({ recordType: 'ATTEMPT_5_DARWIN_SPAWN_REQUEST', schemaVersion: 1,
    attemptId: 'attempt-5', ownershipDigest: HEX[0], profileInstanceSha256: HEX[1],
    profilePath: '/private/owned/profile.sb', nodeRealpath: '/usr/local/bin/node',
    helperRealpath: '/private/owned/helper.mjs', canonicalRoot: '/private/owned/root',
    environment: { TMPDIR: '/private/owned/root', TMP: '/private/owned/root',
      TEMP: '/private/owned/root', WRANGLER_SEND_METRICS: 'false',
      CLOUDFLARE_CF_FETCH_ENABLED: 'false' } });
}

const handle = () => deepFreeze({ handleBound: true, stdioBound: true, detached: true,
  childIdentityDigest: HEX[2], groupIdentityDigest: HEX[3] });

test('RED-B-SPAWN: import/factories are inert and literal model reaches only the injected syscall', async () => {
  const calls: unknown[] = [];
  const core = createAttempt5DarwinSpawnCore(deepFreeze({ spawn: async (model: unknown) => {
    calls.push(model); return handle(); } }));
  const wrapper = createAttempt5DarwinSpawnWrapper();
  assert.deepEqual(calls, []);
  assert.deepEqual(Reflect.ownKeys(core), ['spawnOwnedChild']);
  assert.deepEqual(Reflect.ownKeys(wrapper), ['spawnOwnedChild']);
  assert.equal(ATTEMPT5_DARWIN_LITERAL_SPAWN.executable, '/usr/bin/sandbox-exec');
  assert.deepEqual(ATTEMPT5_DARWIN_LITERAL_SPAWN.stdio, ['ignore', 'pipe', 'pipe', 'duplex']);
  assert.equal(ATTEMPT5_DARWIN_LITERAL_SPAWN.shell, false);
  assert.equal(ATTEMPT5_DARWIN_LITERAL_SPAWN.detached, true);

  const result = await core.spawnOwnedChild(request()) as Record<string, unknown>;
  assert.equal(result.outcome, 'CHILD_SPAWNED_NOT_AUTHORIZED');
  assert.equal(calls.length, 1);
  const model = calls[0] as Record<string, unknown>;
  assert.equal(model.executable, '/usr/bin/sandbox-exec');
  assert.deepEqual(model.argv, ['-f', '/private/owned/profile.sb', '/usr/local/bin/node',
    '/private/owned/helper.mjs', '--owned-seatbelt-preflight-child', '/private/owned/root']);
  assert.deepEqual(model.environment, request().environment);
  assert.equal(model.cwd, '/private/owned/root');
  assert.deepEqual(model.stdio, ['ignore', 'pipe', 'pipe', 'duplex']);
  assert.equal(model.shell, false);
  assert.equal(model.detached, true);
  assert.equal(model.fd4PlusInherited, false);
  assert.equal(JSON.stringify(result).includes('/private/'), false);
  assert.equal(JSON.stringify(result).match(/"(?:pid|pgid|proof)"|PASS/u), null);
  assert.equal(result.executionAuthorized, false);
  assert.equal(result.committedPass, false);
});

test('spawn latch is fixed before await: concurrent/sequential reuse performs at most one syscall', async () => {
  let release!: (value: unknown) => void;
  const pending = new Promise(resolve => { release = resolve; });
  let calls = 0;
  const core = createAttempt5DarwinSpawnCore(deepFreeze({ spawn: () => { calls++; return pending; } }));
  const winner = core.spawnOwnedChild(request());
  const loser = await core.spawnOwnedChild(request()) as Record<string, unknown>;
  assert.equal(loser.reasonCode, 'SPAWN_ALREADY_ATTEMPTED');
  release(handle());
  assert.equal((await winner as Record<string, unknown>).outcome, 'CHILD_SPAWNED_NOT_AUTHORIZED');
  assert.equal((await core.spawnOwnedChild(request()) as Record<string, unknown>).reasonCode,
    'SPAWN_ALREADY_ATTEMPTED');
  assert.equal(calls, 1);
});

test('throw, forged handle, fake thenable and hostile records remain consumed and sanitized', async () => {
  let calls = 0;
  const core = createAttempt5DarwinSpawnCore(deepFreeze({ spawn: () => { calls++;
    throw Object.freeze({ message: '/raw/path', pid: 999, stack: 'secret' }); } }));
  const failed = await core.spawnOwnedChild(request()) as Record<string, unknown>;
  assert.equal(failed.reasonCode, 'SPAWN_SYSCALL_FAILED');
  assert.equal(JSON.stringify(failed).match(/raw|999|secret/), null);
  await core.spawnOwnedChild(request());
  assert.equal(calls, 1);

  let reads = 0;
  const fakeThenable = Object.freeze(Object.defineProperty({}, 'then', { enumerable: true,
    get: () => { reads++; throw Error('/raw/then'); } }));
  const thenableCore = createAttempt5DarwinSpawnCore(deepFreeze({ spawn: () => fakeThenable }));
  assert.equal((await thenableCore.spawnOwnedChild(request()) as Record<string, unknown>).reasonCode,
    'SPAWN_SYSCALL_FAILED');
  const getter = Object.freeze(Object.defineProperty({}, 'spawn', { enumerable: true,
    get: () => { reads++; throw Error('/getter'); } }));
  const proxy = new Proxy({}, { get: () => { reads++; throw Error('/proxy'); } });
  const cycle: Record<string, unknown> = { spawn: () => handle() };
  cycle.extra = cycle;
  deepFreeze(cycle);
  for (const config of [getter, proxy, deepFreeze({ spawn: () => handle(), extra: true }), cycle]) {
    assert.throws(() => createAttempt5DarwinSpawnCore(config), /CONFIG_INVALID/);
  }
  assert.equal(reads, 0);
});

// GC-READINESS-01: these are synthetic regression sources, not execution evidence.
function assertUnavailable(value: unknown) {
  const result = value as Record<string, unknown>;
  assert.deepEqual(result, Object.assign(Object.create(null), {
    recordType: 'ATTEMPT_5_DARWIN_SPAWN_RESULT', schemaVersion: 1,
    outcome: 'BLOCKED_NOT_AUTHORIZED', reasonCode: 'CAPABILITY_UNAVAILABLE',
    spawnOrdinal: 0, childIdentityDigest: null, groupIdentityDigest: null, detached: false,
    staticImplementationAuthorized: false, gateBRealAuthorized: false,
    converterPreflightAuthorized: false, converterGateAuthorized: false,
    executionAuthorized: false, automaticRerunAllowed: false, committedPass: false,
  }));
  assert.equal(Object.getPrototypeOf(result), null);
  assert.equal(Object.isFrozen(result), true);
  for (const descriptor of Object.values(Object.getOwnPropertyDescriptors(result))) {
    assert.equal(Object.hasOwn(descriptor, 'value'), true);
    assert.equal(descriptor.writable, false);
    assert.equal(descriptor.configurable, false);
  }
  assert.doesNotMatch(JSON.stringify(result),
    /\/private\/|\/raw\/|secret|PASS|CHILD_SPAWNED|"(?:pid|pgid|epoch|proof|runInput|trustAnchor|verified|executionEligible|runnable)"/u);
}

function hostileInputs() {
  let reads = 0;
  const trap = () => { reads++; throw Error('/raw/secret'); };
  const getter = Object.freeze(Object.defineProperties({}, Object.fromEntries(
    ['spawn', 'then', 'profilePath', 'environment', 'ownershipDigest', 'toJSON', 'toString']
      .map(key => [key, { enumerable: true, get: trap }]))));
  const handler = { get: trap, set: trap, ownKeys: trap, getOwnPropertyDescriptor: trap,
    getPrototypeOf: trap, isExtensible: trap, defineProperty: trap, deleteProperty: trap,
    preventExtensions: trap, setPrototypeOf: trap, apply: trap, construct: trap };
  const proxy = new Proxy({}, handler);
  const callableProxy = new Proxy(() => undefined, handler);
  const revoked = Proxy.revocable({}, handler);
  revoked.revoke();
  const cycle: Record<string, unknown> = {};
  cycle.self = cycle;
  return { values: [undefined, null, false, 0, 'secret', Symbol('secret'), getter, proxy,
    callableProxy, revoked.proxy, cycle, request(), Object.freeze({ ...request(), environment: proxy })],
  reads: () => reads };
}

test('GC-READINESS-01 factory rejects every present argument without getters, proxies or override calls', () => {
  const hostile = hostileInputs();
  let callbacks = 0;
  const callback = () => { callbacks++; throw Error('FACTORY_OVERRIDE_CALLED'); };
  for (const args of [...hostile.values.map(value => [value]), [], [undefined, callback],
    [Object.freeze({ spawn: callback })]]) {
    if (!args.length) {
      const wrapper = createAttempt5DarwinSpawnWrapper();
      assert.equal(Object.isFrozen(wrapper), true);
      assert.deepEqual(Reflect.ownKeys(wrapper), ['spawnOwnedChild']);
      continue;
    }
    assert.throws(() => createAttempt5DarwinSpawnWrapper(...args), error => {
      assert.ok(error instanceof TypeError);
      assert.equal(error.message, 'DARWIN_SPAWN_WRAPPER_OVERRIDE_FORBIDDEN');
      assert.doesNotMatch(error.message, /secret|\/raw\//u);
      return true;
    });
  }
  for (const input of hostile.values) {
    assert.equal(Object.isFrozen(Reflect.apply(createAttempt5DarwinSpawnWrapper, input, [])), true);
  }
  assert.equal(callbacks, 0);
  assert.equal(hostile.reads(), 0);
});

test('GC-READINESS-01 method ignores hostile arguments/this and never claims identities or authorization', async () => {
  const hostile = hostileInputs();
  const wrapper = createAttempt5DarwinSpawnWrapper();
  const operation = wrapper.spawnOwnedChild;
  for (const input of hostile.values) {
    assertUnavailable(await operation(input));
    assertUnavailable(await Reflect.apply(operation, input, [input, input]));
  }
  assertUnavailable(await operation());
  assert.equal(hostile.reads(), 0);
});

test('GC-READINESS-01 sequential/concurrent calls and fresh factories remain deterministically unavailable', async () => {
  const hostile = hostileInputs();
  const wrapper = createAttempt5DarwinSpawnWrapper();
  const baseline = JSON.stringify(await wrapper.spawnOwnedChild(request()));
  for (let index = 0; index < 3; index++) {
    assertUnavailable(await wrapper.spawnOwnedChild(request()));
    assertUnavailable(await createAttempt5DarwinSpawnWrapper().spawnOwnedChild(request()));
  }
  const results = await Promise.all(Array.from({ length: 32 }, (_, index) =>
    wrapper.spawnOwnedChild(hostile.values[index % hostile.values.length])));
  for (const result of results) {
    assertUnavailable(result);
    assert.equal(JSON.stringify(result), baseline);
  }
  assert.equal(hostile.reads(), 0);
});

test('GC-READINESS-01 source imports only util and contains no operational fallback', () => {
  // Read repository text only; never use the literal executable or request paths.
  const source = fs.readFileSync(new URL(
    '../qa/saas-01-worker-sink-checkpoint/attempt5-preflight-darwin-spawn.mjs', import.meta.url), 'utf8');
  assert.deepEqual([...source.matchAll(/^import\s+[^;]+from\s+['"]([^'"]+)['"];$/gm)]
    .map(match => match[1]), ['node:util']);
  assert.doesNotMatch(source,
    /node:child_process|\bnodeSpawn\b|\b(?:require|import|eval|Function)\s*\(|\bprocess\b|\bDate\b|Math\.random|\b(?:fetch|setTimeout|setInterval|setImmediate|queueMicrotask)\s*\(/u);
  const wrapper = source.slice(source.indexOf('export function createAttempt5DarwinSpawnWrapper'));
  assert.doesNotMatch(wrapper, /\b(?:createAttempt5DarwinSpawnCore|parseRequest|invokeSpawn)\s*\(/u);
});

test('GC-READINESS-01 fresh import/factory/method effect guards observe zero host effects', async () => {
  // Adapt the existing disconnected native-source instrumentation. No real operation is invoked.
  const originals: Array<[object, PropertyKey, PropertyDescriptor]> = [];
  const effects: string[] = [];
  const inModule = () => (new Error().stack ?? '').includes('/attempt5-preflight-darwin-spawn.mjs');
  function replace(target: object, key: PropertyKey, value: unknown) {
    const descriptor = Object.getOwnPropertyDescriptor(target, key);
    assert.ok(descriptor?.configurable, String(key));
    originals.push([target, key, descriptor]);
    Object.defineProperty(target, key, { ...descriptor, value });
  }
  function guard(target: object, keys: string[]) {
    for (const key of keys) {
      const original = Object.getOwnPropertyDescriptor(target, key)?.value;
      if (typeof original !== 'function') continue;
      replace(target, key, function(this: unknown, ...args: unknown[]) {
        if (inModule()) { effects.push(key); throw Error('SPAWN_HOST_EFFECT_FORBIDDEN'); }
        return Reflect.apply(original, this, args);
      });
    }
  }
  const hostile = hostileInputs();
  try {
    guard(fs, ['open', 'openSync', 'readFile', 'readFileSync', 'read', 'readSync', 'stat', 'statSync',
      'lstat', 'lstatSync', 'realpath', 'realpathSync', 'writeFile', 'writeFileSync', 'mkdir',
      'mkdirSync', 'unlink', 'unlinkSync', 'rm', 'rmSync']);
    guard(fs.promises, ['open', 'readFile', 'stat', 'lstat', 'realpath', 'writeFile', 'mkdir', 'unlink', 'rm']);
    guard(crypto, ['verify', 'createPublicKey', 'createHash', 'randomBytes', 'randomUUID',
      'randomFillSync', 'sign', 'generateKey', 'generateKeyPair', 'generateKeyPairSync']);
    guard(child, ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']);
    guard(net, ['connect', 'createConnection', 'createServer']);
    guard(dns, ['lookup', 'resolve']);
    guard(os, ['platform', 'arch', 'homedir', 'tmpdir', 'hostname', 'release']);
    guard(timers, ['setTimeout', 'setInterval', 'setImmediate']);
    guard(globalThis, ['setTimeout', 'setInterval', 'setImmediate', 'queueMicrotask', 'fetch']);
    guard(Date, ['now']); guard(Math, ['random']);
    guard(process, ['cwd', 'hrtime', 'uptime', 'on', 'addListener', 'once', 'kill']);
    guard(process.stdout, ['write']); guard(process.stderr, ['write']);
    const env = process.env;
    replace(process, 'env', new Proxy(env, { get(target, key) {
      if (inModule()) { effects.push('env'); throw Error('SPAWN_ENV_EFFECT_FORBIDDEN'); }
      return Reflect.get(target, key);
    } }));
    for (const key of ['platform', 'arch', 'argv']) {
      const descriptor = Object.getOwnPropertyDescriptor(process, key);
      assert.ok(descriptor?.configurable, key);
      originals.push([process, key, descriptor]);
      Object.defineProperty(process, key, { configurable: true, enumerable: descriptor.enumerable,
        get() {
          if (inModule()) { effects.push(key); throw Error('SPAWN_HOST_READ_FORBIDDEN'); }
          return descriptor.value;
        } });
    }
    syncBuiltinESMExports();
    const imported = await import(new URL(
      '../qa/saas-01-worker-sink-checkpoint/attempt5-preflight-darwin-spawn.mjs?gc-readiness-01=inertness',
      import.meta.url).href);
    const wrapper = imported.createAttempt5DarwinSpawnWrapper();
    const core = imported.createAttempt5DarwinSpawnCore(Object.freeze({
      spawn: () => { effects.push('injected-core-called'); throw Error('CORE_NOT_REQUESTED'); },
    }));
    assert.deepEqual(Reflect.ownKeys(core), ['spawnOwnedChild']);
    assertUnavailable(await wrapper.spawnOwnedChild(request()));
    for (const input of hostile.values) {
      assert.throws(() => imported.createAttempt5DarwinSpawnWrapper(input),
        /^TypeError: DARWIN_SPAWN_WRAPPER_OVERRIDE_FORBIDDEN$/u);
      assertUnavailable(await wrapper.spawnOwnedChild(input));
    }
    for (const result of await Promise.all(Array.from({ length: 16 }, () =>
      wrapper.spawnOwnedChild(request())))) assertUnavailable(result);
  } finally {
    for (const [target, key, descriptor] of originals.reverse()) {
      Object.defineProperty(target, key, descriptor);
    }
    syncBuiltinESMExports();
  }
  assert.equal(hostile.reads(), 0);
  assert.deepEqual(effects, []);
});
