import assert from 'node:assert/strict';
import test from 'node:test';
// @ts-expect-error Disconnected ESM has no declaration artifact.
import * as mod from '../qa/saas-01-worker-sink-checkpoint/attempt5-preflight-darwin-receipt.mjs';
const f = Object.freeze; const handle = () => f(Object.create(null));
function harness(overrides = {}) {
  const calls: Array<[string, unknown?]> = [];
  const syscalls = f({ openReceiptParent: () => { calls.push(['parent']); return f({ handle: handle(), ancestryValidated: true, exclusiveOwner: true }); },
    createReceiptExclusiveAt: (v: unknown) => { calls.push(['open', v]); return f({ outcome: 'OPENED', handle: handle() }); },
    writeAllBounded: (v: { bytes: Buffer }) => { calls.push(['write', v]); return f({ bytesWritten: v.bytes.length }); },
    fsyncOwnedFile: () => { calls.push(['fsync']); return f({ synced: true }); },
    closeObserved: () => { calls.push(['close']); return f({ closed: true }); },
    fsyncParentDirectory: () => { calls.push(['dirsync']); return f({ synced: true }); }, ...overrides });
  return { calls, core: mod.createAttempt5DarwinReceiptCore(f({ syscalls })) };
}
const request = () => f({ authoritySha256: 'a'.repeat(64) });
test('RED-RECEIPT: latch precedes await/reentry, exclusive write and fsync order, never authorizes', async () => {
  let resume!: (v: unknown) => void; const pending = new Promise(resolve => { resume = resolve; });
  const h = harness({ createReceiptExclusiveAt: (v: unknown) => { h.calls.push(['open', v]); return pending; } });
  const first = h.core.consumeReceipt(request()); const second = await h.core.consumeReceipt(request());
  assert.equal(second.reasonCode, 'ALREADY_ATTEMPTED');
  resume(f({ outcome: 'OPENED', handle: handle() })); const result = await first;
  assert.equal(result.outcome, 'DURABLE_CONSUMED_NOT_AUTHORIZED'); assert.equal(result.runInput, null); assert.equal(result.executionAuthorized, false);
  assert.deepEqual(h.calls.map(c => c[0]), ['parent', 'open', 'write', 'fsync', 'close', 'dirsync', 'close']);
  const open = h.calls[1][1] as { flags: string[]; mode: number }; assert.deepEqual(open.flags, ['O_CREAT', 'O_EXCL', 'O_WRONLY', 'O_NOFOLLOW', 'O_CLOEXEC']); assert.equal(open.mode, 0o600);
});
test('receipt retains consumed or uncertain artifact forever; EEXIST is replay; no retry on any failure', async () => {
  for (const overrides of [{ createReceiptExclusiveAt: () => f({ outcome: 'EEXIST', handle: null }) },
    { writeAllBounded: () => f({ bytesWritten: 1 }) }, { fsyncOwnedFile: () => f({ synced: false }) },
    { closeObserved: () => f({ closed: false }) }, { fsyncParentDirectory: () => { throw Error('/raw/fsync'); } }]) {
    const h = harness(overrides); const result = await h.core.consumeReceipt(request()); assert.equal(result.outcome, 'BLOCKED_NOT_AUTHORIZED');
    assert.equal(result.retainedAlways, true); assert.equal(JSON.stringify(result).includes('/raw/'), false);
    assert.equal((await h.core.consumeReceipt(request())).reasonCode, 'ALREADY_ATTEMPTED'); assert.ok(h.calls.filter(c => c[0] === 'open').length <= 1);
  }
});
test('O_EXCL double has one winner across two closures', async () => {
  let exists = false; const exclusive = () => { if (exists) return f({ outcome: 'EEXIST', handle: null }); exists = true; return f({ outcome: 'OPENED', handle: handle() }); };
  const results = await Promise.all([harness({ createReceiptExclusiveAt: exclusive }).core.consumeReceipt(request()), harness({ createReceiptExclusiveAt: exclusive }).core.consumeReceipt(request())]);
  assert.deepEqual(results.map((r: { outcome: string }) => r.outcome).sort(), ['BLOCKED_NOT_AUTHORIZED', 'DURABLE_CONSUMED_NOT_AUTHORIZED']);
});
test('receipt hostile arguments/config/thenables fail closed without traps; wrapper is unavailable', async () => {
  let traps = 0; const hostile = f(Object.defineProperty({}, 'authoritySha256', { get() { traps++; throw Error('trap'); } }));
  for (const r of [hostile, new Proxy({}, { get() { traps++; } }), f({ authoritySha256: 'a'.repeat(64), then() { traps++; } }), f({ [Symbol()]: 1 })]) {
    const h = harness(); assert.equal((await h.core.consumeReceipt(r)).outcome, 'BLOCKED_NOT_AUTHORIZED'); assert.equal(h.calls.length, 0);
  }
  const thenable = f(Object.defineProperty({}, 'then', { get() { traps++; throw Error('trap'); } }));
  assert.equal((await harness({ openReceiptParent: () => thenable }).core.consumeReceipt(request())).outcome, 'BLOCKED_NOT_AUTHORIZED');
  assert.equal(traps, 0); assert.throws(() => mod.createAttempt5DarwinReceiptWrapper(undefined), /CONFIGURATION_FORBIDDEN/);
  assert.equal(mod.createAttempt5DarwinReceiptWrapper().consumeReceipt().reasonCode, 'CAPABILITY_UNAVAILABLE');
});

test('invalid parent facts still close the observed parent once, with zero exclusive open', async () => {
  const h = harness({ openReceiptParent: () => f({ handle: handle(), ancestryValidated: false, exclusiveOwner: true }) });
  assert.equal((await h.core.consumeReceipt(request())).outcome, 'BLOCKED_NOT_AUTHORIZED');
  assert.deepEqual(h.calls.map(c => c[0]), ['close']);
});
