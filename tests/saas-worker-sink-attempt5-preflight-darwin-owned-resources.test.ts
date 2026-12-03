import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
// @ts-expect-error Deliberately disconnected ESM contract has no declaration artifact.
import * as resourcesModule from '../qa/saas-01-worker-sink-checkpoint/attempt5-preflight-darwin-owned-resources.mjs';

const { ATTEMPT5_DARWIN_OWNED_RESOURCE_SYSCALLS, createAttempt5DarwinOwnedResourcesCore } = resourcesModule;
const HEX = ['a', 'b', 'c', 'd', 'e'].map(value => value.repeat(64));

function deepFreeze<T>(value: T, seen = new Set<unknown>()): T {
  if (!value || (typeof value !== 'object' && typeof value !== 'function') || seen.has(value)) return value;
  seen.add(value);
  for (const descriptor of Object.values(Object.getOwnPropertyDescriptors(value))) {
    if (Object.hasOwn(descriptor, 'value')) deepFreeze(descriptor.value, seen);
  }
  return Object.freeze(value);
}

function request(root = '/private/root') {
  return deepFreeze({ recordType: 'ATTEMPT_5_DARWIN_OWNED_RESOURCES_REQUEST', schemaVersion: 1,
    attemptId: 'attempt-5', authoritySha256: HEX[0], canonicalRoot: root,
    profileLiterals: { ownedRoot: `${root}/owned`, allowCanary: `${root}/owned/allow`,
      denyRoot: '/private/deny' } });
}

function harness(overrides: Record<string, unknown> = {}) {
  const calls: Array<[string, unknown?]> = [];
  const syscalls = deepFreeze({
    randomToken: () => { calls.push(['random']); return 'random_token_0123456789abcdef'; },
    sha256: (value: string) => { calls.push(['sha', value]); return value.startsWith('instance:') ? HEX[2] : HEX[1]; },
    materializeOwnedTree: async (value: unknown) => { calls.push(['materialize', value]); return deepFreeze({
      outcome: 'MATERIALIZED', ownershipDigest: HEX[3], registeredObjects: 5,
      identitiesRevalidated: true }); },
    cleanupPartialOwnedTree: async (value: unknown) => { calls.push(['cleanup', value]); return deepFreeze({
      outcome: 'RESIDUAL_PRESERVED', removedObjects: 0 }); },
    ...overrides,
  });
  return { calls, core: createAttempt5DarwinOwnedResourcesCore(deepFreeze({ syscalls })) };
}

test('RED-B-OWNED: factory is inert and builds a closed profile only through exact frozen doubles', async () => {
  const { calls, core } = harness();
  assert.deepEqual(ATTEMPT5_DARWIN_OWNED_RESOURCE_SYSCALLS,
    ['randomToken', 'sha256', 'materializeOwnedTree', 'cleanupPartialOwnedTree']);
  assert.deepEqual(calls, []);
  const result = await core.prepareOwnedResources(request()) as Record<string, unknown>;
  assert.equal(result.outcome, 'OWNED_RESOURCES_PREPARED_NOT_AUTHORIZED');
  assert.equal(result.profilePolicySha256, HEX[1]);
  assert.equal(result.profileInstanceSha256, HEX[2]);
  assert.notEqual(result.profilePolicySha256, result.profileInstanceSha256);
  assert.equal(result.ownershipDigest, HEX[3]);
  assert.equal(Object.isFrozen(result), true);
  assert.equal(JSON.stringify(result).includes('/private/'), false);
  const materializeEntry = calls.find(entry => entry[0] === 'materialize');
  assert.ok(materializeEntry);
  const materialize = materializeEntry[1] as Record<string, unknown>;
  assert.match(materialize.profile as string, /^\(version 1\)\n\(deny default\)/);
  assert.equal((materialize.profile as string).includes('/private/deny'), true);
  const replay = await core.prepareOwnedResources(request()) as Record<string, unknown>;
  assert.equal(replay.reasonCode, 'OWNED_RESOURCES_ALREADY_ATTEMPTED');
  assert.equal(calls.filter(entry => entry[0] === 'materialize').length, 1);
  assert.equal('default' in resourcesModule, false);
  for (const flag of ['staticImplementationAuthorized', 'gateBRealAuthorized',
    'executionAuthorized', 'committedPass']) assert.equal(result[flag], false, flag);
});

test('partial materialization invokes bounded partial cleanup once and never reports removal as success', async () => {
  const { calls, core } = harness({ materializeOwnedTree: async (value: unknown) => {
    calls.push(['materialize', value]); return deepFreeze({ outcome: 'PARTIAL', ownershipDigest: HEX[3],
      registeredObjects: 2, identitiesRevalidated: false }); } });
  const result = await core.prepareOwnedResources(request()) as Record<string, unknown>;
  assert.equal(result.outcome, 'BLOCKED_NOT_AUTHORIZED');
  assert.equal(result.reasonCode, 'OWNED_RESOURCES_PARTIAL');
  assert.equal(calls.filter(([name]) => name === 'cleanup').length, 1);
  assert.equal(JSON.stringify(result).includes('/private/'), false);
});

test('QA-A5-DARWIN-PARTIAL-01 RED: policy digest is root-independent while instance digest binds rendered roots', async () => {
  const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
  const make = () => createAttempt5DarwinOwnedResourcesCore(deepFreeze({ syscalls: {
    randomToken: () => 'random_token_0123456789abcdef', sha256,
    materializeOwnedTree: async () => deepFreeze({ outcome: 'MATERIALIZED',
      ownershipDigest: HEX[3], registeredObjects: 5, identitiesRevalidated: true }),
    cleanupPartialOwnedTree: async () => deepFreeze({ outcome: 'RESIDUAL_PRESERVED',
      removedObjects: 0 }),
  } }));
  const rootA = await make().prepareOwnedResources(request('/private/root-a')) as Record<string, unknown>;
  const rootB = await make().prepareOwnedResources(request('/private/root-b')) as Record<string, unknown>;
  assert.equal(rootA.profilePolicySha256, rootB.profilePolicySha256);
  assert.notEqual(rootA.profileInstanceSha256, rootB.profileInstanceSha256);
});

test('policy/instance collision, forged outcomes, throws and hostile configuration fail closed', async () => {
  const collision = harness({ sha256: () => HEX[1] });
  const result = await collision.core.prepareOwnedResources(request()) as Record<string, unknown>;
  assert.equal(result.outcome, 'BLOCKED_NOT_AUTHORIZED');
  assert.equal(result.reasonCode, 'PROFILE_DIGEST_COLLISION');
  assert.equal(collision.calls.some(([name]) => name === 'materialize'), false);

  let reads = 0;
  const fakeThenable = Object.freeze(Object.defineProperty({}, 'then', { enumerable: true,
    get: () => { reads++; throw Error('/raw/then'); } }));
  const thenable = harness({ materializeOwnedTree: () => fakeThenable });
  assert.equal((await thenable.core.prepareOwnedResources(request()) as Record<string, unknown>).reasonCode,
    'OWNED_RESOURCES_FACTS_INVALID');
  const getter = Object.freeze(Object.defineProperty({}, 'syscalls', { enumerable: true,
    get: () => { reads++; throw Error('/raw/getter'); } }));
  const proxy = new Proxy({}, { get: () => { reads++; throw Error('/raw/proxy'); } });
  const cycle: Record<string, unknown> = { syscalls: {} };
  cycle.extra = cycle;
  deepFreeze(cycle);
  for (const config of [getter, proxy, deepFreeze({ syscalls: {}, extra: true }), cycle]) {
    assert.throws(() => createAttempt5DarwinOwnedResourcesCore(config), /CONFIG_INVALID/);
  }
  assert.equal(reads, 0);
});
