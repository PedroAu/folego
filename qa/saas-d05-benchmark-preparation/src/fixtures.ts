import {
  HISTORY_RETENTION,
  SNAPSHOT_LIMIT_BYTES,
  ENVELOPE_LIMIT_BYTES,
  type DigestPort,
  type MutationInput,
  type SanitizedAccountContext,
  type ShadowMode,
  type SnapshotInput,
} from './contracts';

export const FIXTURE_SEED = 'saas-d05-synthetic-v1' as const;
const ENVELOPE_OVERHEAD_BYTES = 96;

export interface SyntheticIdentityFixture {
  readonly identityRef: string;
  readonly account: SanitizedAccountContext;
}

export interface SyntheticMutationFixture {
  readonly accountRef: string;
  readonly mutation: MutationInput;
  readonly snapshot: SnapshotInput;
}

export interface FixtureSet {
  readonly seed: typeof FIXTURE_SEED;
  readonly identities: readonly [SyntheticIdentityFixture, SyntheticIdentityFixture];
  readonly retentionCohort: readonly SyntheticMutationFixture[];
  readonly boundarySnapshots: Readonly<Record<'minimum' | 'atLimit' | 'overLimit' | 'envelopeAtLimit' | 'envelopeOverLimit', SnapshotInput>>;
  readonly shadow: ShadowMode;
}

function mutationId(index: number): string {
  return `00000000-0000-4000-8000-${index.toString().padStart(12, '0')}`;
}

function asciiPayload(bytes: number, marker: string): string {
  if (!Number.isSafeInteger(bytes) || bytes < marker.length) throw new Error('invalid synthetic byte target');
  return `${marker}${'x'.repeat(bytes - marker.length)}`;
}

async function syntheticSnapshot(bytes: number, marker: string, digest: DigestPort): Promise<SnapshotInput> {
  const canonicalBytes = asciiPayload(bytes, marker);
  const envelopeCanonicalBytes = `${'e'.repeat(ENVELOPE_OVERHEAD_BYTES / 2)}${canonicalBytes}${'e'.repeat(ENVELOPE_OVERHEAD_BYTES / 2)}`;
  return {
    canonicalBytes,
    utf8Bytes: new TextEncoder().encode(canonicalBytes).byteLength,
    envelopeCanonicalBytes,
    envelopeBytes: new TextEncoder().encode(envelopeCanonicalBytes).byteLength,
    digest: await digest.sha256Utf8(canonicalBytes),
  };
}

export async function createFixtureSet(shadow: ShadowMode, digest: DigestPort): Promise<FixtureSet> {
  const accountA: SanitizedAccountContext = { accountRef: '00000000-0000-4000-8000-0000000000a1', status: 'active', generation: 1 };
  const accountB: SanitizedAccountContext = { accountRef: '00000000-0000-4000-8000-0000000000b2', status: 'active', generation: 1 };
  const retentionCohort: SyntheticMutationFixture[] = [];
  for (let index = 0; index < HISTORY_RETENTION + 1; index += 1) {
    const snapshot = await syntheticSnapshot(128 + index, `fixture-${index}-`, digest);
    const legacyUserRef = 'synthetic-identity-a';
    const legacyKey = JSON.stringify(['synthetic', legacyUserRef]);
    const legacyRequestHash = await digest.sha256Utf8(`legacy-user-v1|${legacyKey}|${snapshot.canonicalBytes}|${index + 1}`);
    const requestHash = await digest.sha256Utf8(`account-v1|${accountA.accountRef}|${snapshot.canonicalBytes}|${index + 1}`);
    retentionCohort.push({
      accountRef: accountA.accountRef,
      mutation: {
        mutationId: mutationId(index + 1), requestHash, hashVersion: 'account-v1',
        legacyRequestHash, baseRevision: index + 1, reason: 'save',
      },
      snapshot,
    });
  }
  return Object.freeze({
    seed: FIXTURE_SEED,
    identities: [
      { identityRef: 'synthetic-identity-a', account: accountA },
      { identityRef: 'synthetic-identity-b', account: accountB },
    ],
    retentionCohort,
    boundarySnapshots: {
      minimum: await syntheticSnapshot(2, '{}', digest),
      atLimit: await syntheticSnapshot(SNAPSHOT_LIMIT_BYTES, 'limit-', digest),
      overLimit: await syntheticSnapshot(SNAPSHOT_LIMIT_BYTES + 1, 'over-', digest),
      envelopeAtLimit: await syntheticSnapshot(ENVELOPE_LIMIT_BYTES - ENVELOPE_OVERHEAD_BYTES, 'envelope-limit-', digest),
      envelopeOverLimit: await syntheticSnapshot(ENVELOPE_LIMIT_BYTES - ENVELOPE_OVERHEAD_BYTES + 1, 'envelope-over-', digest),
    },
    shadow,
  });
}
