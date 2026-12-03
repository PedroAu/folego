import assert from 'node:assert/strict';
import test from 'node:test';
// @ts-expect-error Disconnected ESM has no declaration artifact.
import * as mod from '../qa/saas-01-worker-sink-checkpoint/attempt5-preflight-darwin-cleanup.mjs';
const f = Object.freeze; const handle = () => f(Object.create(null));
const QUIESCENCE = f({ childClosed: true, stdoutEnd: true, stdoutClose: true, stderrEnd: true, stderrClose: true, fd3End: true, fd3Close: true, callbacksSealed: true, groupAbsenceStable: true, exclusiveOwnership: true, noAliases: true, noConcurrentWriters: true });
function harness(overrides = {}, component = 'canary') {
  const calls: string[] = []; const root = handle();
  const entries = f([f({ handle: handle(), parentHandle: root, component, kind: 'LEAF', identity: f({ dev: '1', ino: '18446744073709551615', type: 'REGULAR', uid: 501, gid: 20, mode: 0o600, nlink: 1, size: '1', mtimeNs: '1', ctimeNs: '1', atimeNs: '1' }), role: 'RESOURCE' })]);
  const syscalls = f({ observeQuiescence: () => QUIESCENCE,
    openOwnedLedger: () => f({ handle: root, entries, owned: true, exclusive: true }),
    revalidateLedger: () => f({ stable: true, exclusive: true, noConcurrentWriters: true }),
    enumerateOwnedExact: () => f({ complete: true, entries }),
    unlinkOwnedLeafAt: () => { calls.push('leaf'); return f({ removed: true }); },
    removeOwnedDirectoryAt: () => { calls.push('dir'); return f({ removed: true }); },
    observeAbsence: () => f({ absent: true }), fsyncParentDirectory: () => f({ synced: true }), ...overrides });
  return { calls, core: mod.createAttempt5DarwinCleanupCore(f({ syscalls })) };
}
test('RED-CLEANUP: bounded ledger cleanup facts only; no atomic compare-delete claim', async () => {
  const h = harness(); const result = await h.core.cleanupOwned(); assert.equal(result.outcome, 'CLEANUP_FACTS_CLOSED_NOT_AUTHORIZED');
  assert.equal(result.removedObjects, 1); assert.equal(result.residualObjects, 0); assert.equal(result.atomicCompareDelete, false); assert.equal(result.runInput, null); assert.equal(result.committedPass, false);
  assert.deepEqual(h.calls, ['leaf']); assert.equal((await h.core.cleanupOwned()).reasonCode, 'ALREADY_ATTEMPTED');
});
test('every quiescence/ownership/exclusion prerequisite is mandatory: zero deletes on absence', async () => {
  for (const key of Object.keys(QUIESCENCE)) { const h = harness({ observeQuiescence: () => f({ ...QUIESCENCE, [key]: false }) });
    assert.equal((await h.core.cleanupOwned()).outcome, 'BLOCKED_NOT_AUTHORIZED'); assert.equal(h.calls.length, 0, key); }
  for (const overrides of [{ revalidateLedger: () => f({ stable: false, exclusive: true, noConcurrentWriters: true }) },
    { enumerateOwnedExact: () => f({ complete: false, entries: f([]) }) }, { enumerateOwnedExact: () => f({ complete: true, entries: f([]) }) }]) {
    const h = harness(overrides); assert.equal((await h.core.cleanupOwned()).outcome, 'BLOCKED_NOT_AUTHORIZED'); assert.equal(h.calls.length, 0);
  }
});
test('protected resources, unknown entries, race, partial delete, dir fsync and hostile inputs preserve residuals', async () => {
  for (const component of ['receipt', 'authority.json', 'proof', '..', '/root']) { const h = harness({}, component); assert.equal((await h.core.cleanupOwned()).outcome, 'BLOCKED_NOT_AUTHORIZED'); assert.equal(h.calls.length, 0); }
  for (const overrides of [{ unlinkOwnedLeafAt: () => f({ removed: false }) }, { observeAbsence: () => f({ absent: false }) }, { fsyncParentDirectory: () => { throw Error('/raw/dir'); } }]) {
    const result = await harness(overrides).core.cleanupOwned(); assert.equal(result.outcome, 'BLOCKED_NOT_AUTHORIZED'); assert.equal(result.residualPreserved, true); assert.equal(JSON.stringify(result).includes('/raw/'), false);
  }
  let traps = 0; const getter = f(Object.defineProperty({}, 'then', { get() { traps++; throw Error('trap'); } }));
  assert.equal((await harness({ observeQuiescence: () => getter }).core.cleanupOwned()).outcome, 'BLOCKED_NOT_AUTHORIZED');
  assert.throws(() => mod.createAttempt5DarwinCleanupCore(new Proxy({}, { get() { traps++; } })), /CONFIG_INVALID/);
  assert.equal(traps, 0); assert.throws(() => mod.createAttempt5DarwinCleanupWrapper(undefined), /CONFIGURATION_FORBIDDEN/);
  assert.equal(mod.createAttempt5DarwinCleanupWrapper().cleanupOwned().reasonCode, 'CAPABILITY_UNAVAILABLE');
});

test('loss of exclusion after enumeration gives zero delete; uncertain absence never reports zero residues', async () => {
  let observations = 0;
  const h = harness({ revalidateLedger: () => f({ stable: true, exclusive: true, noConcurrentWriters: ++observations === 1 }) });
  assert.equal((await h.core.cleanupOwned()).reasonCode, 'EXCLUSION_OR_IDENTITY_LOST'); assert.equal(h.calls.length, 0);
  const uncertain = await harness({ observeAbsence: () => f({ absent: false }) }).core.cleanupOwned();
  assert.equal(uncertain.residualObjects, null); assert.equal(uncertain.residualPreserved, true);
});
