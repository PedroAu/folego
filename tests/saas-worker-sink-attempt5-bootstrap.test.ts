import test from 'node:test';
import assert from 'node:assert/strict';
// Synthetic adapters only: no fixture, Miniflare, converter, Worker or runner imports.
// @ts-expect-error Pure ESM contract has no separate declaration artifact, as in attempt4's pure tests.
import { composeModules, validateModules, createBootState, validateBootState, bootTransition, cleanupTransition, classifyBootFailure, observeBootstrap, makeBootFailureDiagnostic, validateBootFailureDiagnostic } from '../qa/saas-01-worker-sink-checkpoint/attempt5-bootstrap-contract.mjs';

const root = '/synthetic/server';
const composition = () => ({ serverDirectory: root, entrySource: 'private wrapper',
  privateRequestSource: 'private helper', moduleNames: ['index.js', 'chunks/product.js'] });
const operations = ['BOOT_READY', 'BOOT_GET_WORKER', 'BOOT_GET_D1'];
const unknown = { category: 'UNKNOWN', site: 'UNKNOWN' };
function failedState(index = 0) {
  let state = createBootState();
  for (let i = 0; i <= index; i++) {
    state = bootTransition(state, { kind: 'ENTER', suboperation: operations[i] });
    if (i < index) state = bootTransition(state, { kind: 'RETURN', suboperation: operations[i] });
  }
  return bootTransition(state, { kind: 'FAIL', suboperation: operations[index], classification: unknown });
}
const adapters = () => ({ ready: async (): Promise<unknown> => undefined, getWorker: async (): Promise<unknown> => 'worker',
  getD1: async (): Promise<unknown> => 'database', dispose: async (): Promise<unknown> => undefined, remove: async (): Promise<unknown> => undefined });

test('wrapper is first, private helper remains verbatim second and compiled dependencies are preserved', () => {
  const input = composition(), before = structuredClone(input);
  const modules = composeModules(input);
  assert.deepEqual(modules, [
    { type: 'ESModule', path: `${root}/qa-sink-entry.mjs`, contents: 'private wrapper' },
    { type: 'ESModule', path: `${root}/qa-private-request.mjs`, contents: 'private helper' },
    { type: 'ESModule', path: `${root}/index.js` },
    { type: 'ESModule', path: `${root}/chunks/product.js` },
  ]);
  assert.deepEqual(input, before);
  assert.equal(validateModules(modules, root), true);
});

test('regression: helper-first attempt4 composition fails; index.js cannot replace the private wrapper', () => {
  const modules = composeModules(composition());
  assert.equal(validateModules([modules[1], modules[0], ...modules.slice(2)], root), false);
  assert.equal(validateModules([modules[2], modules[1], ...modules.slice(2)], root), false);
  assert.equal(validateModules([modules[0], ...modules.slice(2)], root), false);
});

test('compiled bundle names containing tilde remain accepted without rewriting inventory order', () => {
  const input = { ...composition(), moduleNames: ['index.js', '_next/static/framework~index-A1.js'] };
  const modules = composeModules(input);
  assert.equal(modules[3].path, `${root}/_next/static/framework~index-A1.js`);
  assert.equal(validateModules(modules, root), true);
});

test('composition rejects extra metadata, missing compiled entry, duplicates, traversal and wrapper collisions', () => {
  assert.throws(() => composeModules({ ...composition(), token: 'secret' }), /BOOT_CONTRACT_INVALID/);
  for (const moduleNames of [[], ['chunks/product.js'], ['index.js', 'index.js'],
    ['index.js', '../escape.js'], ['index.js', 'qa-sink-entry.mjs'], ['index.js', 'qa-private-request.mjs'],
    ['index.js', '/absolute.js'], ['index.js', 'chunks//product.js'], ['index.js', 'x\\evil.js']]) {
    assert.throws(() => composeModules({ ...composition(), moduleNames }), /BOOT_CONTRACT_INVALID/);
  }
  assert.throws(() => composeModules({ ...composition(), serverDirectory: 'relative' }), /BOOT_CONTRACT_INVALID/);
  const modules = composeModules(composition());
  assert.equal(validateModules([{ ...modules[0], secret: true }, ...modules.slice(1)], root), false);
});

test('closed schemas reject symbols, hidden properties and getters without evaluating them', () => {
  let reads = 0;
  const input = Object.defineProperty(composition(), 'entrySource', { get() { reads++; return 'secret'; } });
  assert.throws(() => composeModules(input), /BOOT_CONTRACT_INVALID/);
  assert.equal(reads, 0);
  for (const key of [Symbol('secret'), 'hidden']) {
    const state = Object.defineProperty(createBootState(), key, { value: 'secret' });
    assert.equal(validateBootState(state), false);
  }
  const state = Object.assign(Object.create({ secret: 'secret' }), createBootState());
  assert.equal(validateBootState(state), false);
});

test('boot has one ordered ENTER and awaited RETURN per suboperation without mutating prior state', () => {
  let state = createBootState();
  for (const suboperation of operations) {
    const before = structuredClone(state);
    const entered = bootTransition(state, { kind: 'ENTER', suboperation });
    assert.deepEqual(state, before);
    assert.equal(entered.started, state.started + 1);
    assert.equal(entered.returned, state.returned);
    state = bootTransition(entered, { kind: 'RETURN', suboperation });
    assert.equal(validateBootState(state), true);
  }
  assert.equal(state.started, 3); assert.equal(state.returned, 3);
  assert.equal(state.primaryFailure, null);
  assert.throws(() => makeBootFailureDiagnostic(state, 1, 0), /BOOT_CONTRACT_INVALID/);
});

test('skip, duplicate ENTER, RETURN before ENTER, extra event fields and late promotion are rejected', () => {
  const initial = createBootState();
  for (const event of [{ kind: 'ENTER', suboperation: 'BOOT_GET_D1' },
    { kind: 'RETURN', suboperation: 'BOOT_READY' },
    { kind: 'ENTER', suboperation: 'BOOT_READY', message: 'secret' }]) {
    assert.throws(() => bootTransition(initial, event), /BOOT_CONTRACT_INVALID/);
  }
  const entered = bootTransition(initial, { kind: 'ENTER', suboperation: 'BOOT_READY' });
  assert.throws(() => bootTransition(entered, { kind: 'ENTER', suboperation: 'BOOT_READY' }), /BOOT_CONTRACT_INVALID/);
  assert.throws(() => bootTransition(failedState(), { kind: 'RETURN', suboperation: 'BOOT_READY' }), /BOOT_CONTRACT_INVALID/);
  assert.equal(validateBootState({ ...initial, returned: 1 }), false);
  assert.equal(validateBootState({ ...failedState(), primaryFailure: { suboperation: 'BOOT_GET_D1', ...unknown } }), false);
});

test('readiness is actually awaited before worker acquisition; boot success performs no creation cleanup', async () => {
  const calls: string[] = [];
  let release: () => void = () => { throw Error('release not initialized'); };
  const pending = new Promise<void>(resolve => { release = resolve; });
  const result = observeBootstrap({
    ready: async () => { calls.push('ready'); await pending; calls.push('ready returned'); },
    getWorker: async () => { calls.push('worker'); return 'worker'; },
    getD1: async () => { calls.push('d1'); return 'database'; },
    dispose: async () => { calls.push('dispose'); }, remove: async () => { calls.push('remove'); },
  });
  await Promise.resolve();
  assert.deepEqual(calls, ['ready']);
  release();
  const outcome = await result;
  assert.deepEqual(calls, ['ready', 'ready returned', 'worker', 'd1']);
  assert.equal(outcome.primaryError, null);
  assert.equal(outcome.worker, 'worker'); assert.equal(outcome.database, 'database');
  assert.equal(outcome.state.returned, 3);
  assert.deepEqual(outcome.state.cleanup.dispose, { attempted: false, outcome: 'unknown' });
});

for (let index = 0; index < operations.length; index++) {
  test(`rejection at ${operations[index]} preserves original error and forbids later operations`, async () => {
    const calls: string[] = [], primary = new TypeError('synthetic private token/path/payload');
    const input = adapters();
    const names = ['ready', 'getWorker', 'getD1'] as const;
    for (let i = 0; i < names.length; i++) input[names[i]] = async () => {
      calls.push(operations[i]); if (i === index) throw primary; return undefined;
    };
    input.dispose = async () => { calls.push('dispose'); };
    input.remove = async () => { calls.push('remove'); };
    const outcome = await observeBootstrap(input);
    assert.strictEqual(outcome.primaryError, primary);
    assert.deepEqual(calls, [...operations.slice(0, index + 1), 'dispose', 'remove']);
    assert.equal(outcome.state.started, index + 1); assert.equal(outcome.state.returned, index);
    assert.deepEqual(outcome.state.primaryFailure, { suboperation: operations[index], category: 'TYPE_ERROR', site: 'UNKNOWN' });
    assert.equal(outcome.state.cleanup.dispose.outcome, 'succeeded');
    assert.equal(outcome.state.cleanup.remove.outcome, 'succeeded');
    assert.equal(JSON.stringify(outcome.state).includes('synthetic private'), false);
  });
}

test('classifier uses fixed categories without reading message, stack or hostile getters', () => {
  assert.deepEqual(classifyBootFailure(new TypeError('private')), { category: 'TYPE_ERROR', site: 'UNKNOWN' });
  assert.deepEqual(classifyBootFailure(new Error('private')), { category: 'ERROR', site: 'UNKNOWN' });
  assert.deepEqual(classifyBootFailure(Object.assign(new Error('private'), { code: 'ERR_ASSERTION' })), { category: 'ASSERTION_ERROR', site: 'UNKNOWN' });
  assert.deepEqual(classifyBootFailure({ name: 'TypeError', message: 'private', stack: 'private' }), unknown);
  let reads = 0;
  const error = Object.defineProperties(new Error(), {
    message: { get() { reads++; throw Error('private'); } }, stack: { get() { reads++; throw Error('private'); } },
    code: { get() { reads++; throw Error('private'); } },
  });
  assert.deepEqual(classifyBootFailure(error), { category: 'ERROR', site: 'UNKNOWN' });
  assert.equal(reads, 0);
  assert.deepEqual(classifyBootFailure(new Proxy({}, { getPrototypeOf() { throw Error('private'); } })), unknown);
});

test('classifier rejection or invalid/extra metadata becomes UNKNOWN and never replaces primary error', async () => {
  const primary = new Error('original private failure');
  for (const classify of [() => { throw Error('classifier private failure'); },
    () => ({ ...unknown, message: 'private' }), () => ({ category: 'TYPE_ERROR', site: '/private/path' }),
    () => Promise.resolve(unknown), () => null]) {
    const outcome = await observeBootstrap({ ...adapters(), ready: async () => { throw primary; } }, classify);
    assert.strictEqual(outcome.primaryError, primary);
    assert.deepEqual(outcome.state.primaryFailure, { suboperation: 'BOOT_READY', ...unknown });
  }
});

test('dispose/remove failures remain separate from the original boot failure; removal is still attempted', async () => {
  const primary = new Error('primary');
  const outcome = await observeBootstrap({ ...adapters(), ready: async () => { throw primary; },
    dispose: async () => { throw Error('dispose'); }, remove: async () => { throw Error('remove'); } });
  assert.strictEqual(outcome.primaryError, primary);
  assert.deepEqual(outcome.state.cleanup, {
    dispose: { attempted: true, outcome: 'failed' }, remove: { attempted: true, outcome: 'failed' },
  });
  assert.equal(outcome.state.primaryFailure.category, 'ERROR');
  assert.equal(outcome.state.returned, 0);
});

for (const failing of ['dispose', 'remove'] as const) {
  test(`isolated ${failing} rejection cannot make either cleanup operation look successful`, async () => {
    const primary = new Error('primary');
    const input = { ...adapters(), ready: async () => { throw primary; } };
    input[failing] = async () => { throw Error('cleanup private failure'); };
    const result = await observeBootstrap(input);
    assert.strictEqual(result.primaryError, primary);
    assert.equal(result.state.cleanup.dispose.outcome, failing === 'dispose' ? 'failed' : 'succeeded');
    assert.equal(result.state.cleanup.remove.outcome, failing === 'remove' ? 'failed' : 'succeeded');
    assert.equal(result.state.primaryFailure.suboperation, 'BOOT_READY');
  });
}

test('cleanup distinguishes unknown, attempted, succeeded and failed; no external success can erase boot failure', () => {
  const failed = failedState(), primary = structuredClone(failed.primaryFailure);
  let state = cleanupTransition(failed, { kind: 'ATTEMPT', operation: 'DISPOSE' });
  assert.deepEqual(state.cleanup.dispose, { attempted: true, outcome: 'attempted' });
  assert.deepEqual(failed.cleanup.dispose, { attempted: false, outcome: 'unknown' });
  state = cleanupTransition(state, { kind: 'UNKNOWN', operation: 'DISPOSE' });
  assert.deepEqual(state.cleanup.dispose, { attempted: true, outcome: 'unknown' });
  assert.throws(() => cleanupTransition(state, { kind: 'SUCCEEDED', operation: 'DISPOSE' }), /BOOT_CONTRACT_INVALID/);
  state = cleanupTransition(state, { kind: 'ATTEMPT', operation: 'REMOVE_TEMP' });
  state = cleanupTransition(state, { kind: 'SUCCEEDED', operation: 'REMOVE_TEMP' });
  assert.deepEqual(state.cleanup.remove, { attempted: true, outcome: 'succeeded' });
  assert.deepEqual(state.primaryFailure, primary);
  assert.throws(() => cleanupTransition(state, { kind: 'ATTEMPT', operation: 'DISPOSE' }), /BOOT_CONTRACT_INVALID/);
  assert.throws(() => cleanupTransition(failed, { kind: 'SUCCEEDED', operation: 'DISPOSE' }), /BOOT_CONTRACT_INVALID/);
  assert.throws(() => cleanupTransition(failed, { kind: 'ATTEMPT', operation: 'DISPOSE', error: 'private' }), /BOOT_CONTRACT_INVALID/);
  assert.throws(() => cleanupTransition(createBootState(), { kind: 'ATTEMPT', operation: 'DISPOSE' }), /BOOT_CONTRACT_INVALID/);
});

test('missing cleanup adapters remain unknown instead of fabricating dispose success', async () => {
  const primary = new Error('primary');
  const result = await observeBootstrap({ ...adapters(), ready: async () => { throw primary; }, dispose: null, remove: null });
  assert.strictEqual(result.primaryError, primary);
  assert.deepEqual(result.state.cleanup, { dispose: { attempted: false, outcome: 'unknown' }, remove: { attempted: false, outcome: 'unknown' } });
  await assert.rejects(observeBootstrap({ ...adapters(), token: 'private' }), /BOOT_CONTRACT_INVALID/);
});

test('failure metadata reuses one bounded STAGE_FAILED record with version 5 and rejects historical/extra fields', () => {
  const event = makeBootFailureDiagnostic(failedState(2), 64, Number.MAX_SAFE_INTEGER);
  assert.equal(event.v, 5); assert.equal(event.kind, 'STAGE_FAILED'); assert.equal(event.stage, 'BOOT_DB');
  assert.equal(event.boot.suboperation, 'BOOT_GET_D1');
  assert.equal(event.boot.started, 3); assert.equal(event.boot.returned, 2);
  assert.equal(validateBootFailureDiagnostic(event), true);
  const bytes = new TextEncoder().encode(JSON.stringify(event)).byteLength;
  assert.ok(bytes <= 512);
  // Synthetic accounting only. Replace the existing failure frame; add no progress frames.
  assert.ok(62 + 0 <= 64); assert.ok(64 * (bytes + 1) <= 32 * 1024);
  for (const invalid of [{ ...event, v: 1 }, { ...event, message: 'private' },
    { ...event, boot: { ...event.boot, stack: 'private' } },
    { ...event, boot: { ...event.boot, returned: 3 } }, { ...event, seq: 65 }]) {
    assert.equal(validateBootFailureDiagnostic(invalid), false);
  }
});
