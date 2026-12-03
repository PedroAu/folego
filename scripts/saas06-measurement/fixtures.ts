export const FIXTURE_SEED = 'saas06-m1-fixture-v1' as const;
export const FIXTURE_VARIANTS = ['V0', 'V1'] as const;
export const FIXTURE_ACCOUNTS = ['A', 'B'] as const;

export type FixtureVariant = (typeof FIXTURE_VARIANTS)[number];
export type FixtureAccount = (typeof FIXTURE_ACCOUNTS)[number];
export type SyntheticMovement = Readonly<{
  synthetic_ref: string;
  kind: 'income' | 'expense';
  amount_cents: number;
  occurred_on: string;
  category: string;
}>;
export type SyntheticSnapshot = Readonly<{
  fixture_seed: typeof FIXTURE_SEED;
  variant: FixtureVariant;
  account_label: FixtureAccount;
  movements: readonly SyntheticMovement[];
}>;

const V1_MOVEMENTS: Readonly<Record<FixtureAccount, readonly SyntheticMovement[]>> = Object.freeze({
  A: Object.freeze([
    Object.freeze({ synthetic_ref: 'a-income-001', kind: 'income', amount_cents: 125_00, occurred_on: '2026-01-05', category: 'synthetic-income-a' }),
    Object.freeze({ synthetic_ref: 'a-expense-001', kind: 'expense', amount_cents: 45_00, occurred_on: '2026-01-06', category: 'synthetic-expense-a' }),
  ]),
  B: Object.freeze([
    Object.freeze({ synthetic_ref: 'b-income-001', kind: 'income', amount_cents: 210_00, occurred_on: '2026-02-05', category: 'synthetic-income-b' }),
    Object.freeze({ synthetic_ref: 'b-expense-001', kind: 'expense', amount_cents: 70_00, occurred_on: '2026-02-06', category: 'synthetic-expense-b' }),
  ]),
});

export const REDACTION_SENTINELS = Object.freeze([
  'email_synthetic_sentinel@example.invalid',
  'subject_synthetic_sentinel',
  'token_synthetic_sentinel',
  'snapshot_synthetic_sentinel',
  'balance_synthetic_sentinel',
  'media_synthetic_sentinel',
  'transcript_synthetic_sentinel',
  'card_synthetic_sentinel',
  'payload_synthetic_sentinel',
] as const);

export function createSyntheticSnapshot(variant: FixtureVariant, account: FixtureAccount): SyntheticSnapshot {
  if (!FIXTURE_VARIANTS.includes(variant) || !FIXTURE_ACCOUNTS.includes(account)) throw new TypeError('FIXTURE_SCOPE_INVALID');
  return Object.freeze({
    fixture_seed: FIXTURE_SEED,
    variant,
    account_label: account,
    movements: variant === 'V0' ? Object.freeze([]) : V1_MOVEMENTS[account],
  });
}

function canonicalSnapshot(snapshot: SyntheticSnapshot): string {
  return JSON.stringify({
    fixture_seed: snapshot.fixture_seed,
    variant: snapshot.variant,
    account_label: snapshot.account_label,
    movements: snapshot.movements.map(movement => ({ ...movement })),
  });
}

export function snapshotMatchesExpected(observed: SyntheticSnapshot, variant: FixtureVariant, account: FixtureAccount): boolean {
  return canonicalSnapshot(observed) === canonicalSnapshot(createSyntheticSnapshot(variant, account));
}

export function crossAccountUnchanged(beforeB: SyntheticSnapshot, afterB: SyntheticSnapshot): boolean {
  return beforeB.account_label === 'B' && afterB.account_label === 'B' && canonicalSnapshot(beforeB) === canonicalSnapshot(afterB);
}

export function evidenceContainsSentinel(value: unknown): boolean {
  try {
    const serialized = JSON.stringify(value);
    if (typeof serialized !== 'string') return true;
    return REDACTION_SENTINELS.some(sentinel => serialized.includes(sentinel));
  } catch {
    return true;
  }
}

export type OracleVerdict = Readonly<{ pass: boolean; code: string }>;
export type SyntheticHistoryEntry = Readonly<{ revision: number; snapshot: SyntheticSnapshot }>;

export function identityDoubleOracle(input: Readonly<{ verified: boolean; forged: boolean; resolved: boolean }>): OracleVerdict {
  const shouldResolve = input.verified && !input.forged;
  return Object.freeze({ pass: input.resolved === shouldResolve, code: input.resolved === shouldResolve ? 'IDENTITY_EXPECTATION_MET' : 'IDENTITY_EXPECTATION_FAILED' });
}

export function readSaveHistoryOracle(input: Readonly<{
  expected: SyntheticSnapshot;
  current: SyntheticSnapshot;
  history: readonly SyntheticHistoryEntry[];
  expectedHistoryIndex: number;
  expectedRevision: number;
}>): OracleVerdict {
  const currentMatches = snapshotMatchesExpected(input.current, input.expected.variant, input.expected.account_label);
  const indexValid = Number.isSafeInteger(input.expectedHistoryIndex) && input.expectedHistoryIndex >= 0 && input.expectedHistoryIndex < input.history.length;
  const revisionValid = Number.isSafeInteger(input.expectedRevision) && input.expectedRevision > 0;
  const historyScoped = input.history.length > 0 && input.history.every(entry => Number.isSafeInteger(entry.revision)
    && entry.revision > 0 && entry.snapshot.account_label === input.expected.account_label);
  const expectedHistoryEntry = indexValid ? input.history[input.expectedHistoryIndex] : undefined;
  const historyEffectMatches = expectedHistoryEntry !== undefined && revisionValid
    && expectedHistoryEntry.revision === input.expectedRevision
    && canonicalSnapshot(expectedHistoryEntry.snapshot) === canonicalSnapshot(input.expected);
  const pass = currentMatches && historyScoped && historyEffectMatches;
  return Object.freeze({ pass, code: pass ? 'READ_SAVE_HISTORY_CONFIRMED' : 'READ_SAVE_HISTORY_FAILED' });
}

export function crossAccountOracle(input: Readonly<{
  beforeB: SyntheticSnapshot;
  afterB: SyntheticSnapshot;
  crossReadObserved: boolean;
  crossWriteObserved: boolean;
}>): OracleVerdict {
  const pass = !input.crossReadObserved && !input.crossWriteObserved && crossAccountUnchanged(input.beforeB, input.afterB);
  return Object.freeze({ pass, code: pass ? 'CROSS_ACCOUNT_REFUSED' : 'CROSS_ACCOUNT_EFFECT_OBSERVED' });
}

export function replayCasOracle(input: Readonly<{
  baseRevision: number;
  acceptedRevision: number;
  replayRevision: number;
  effectsAfterAccepted: number;
  effectsAfterReplay: number;
  staleWriteRejected: boolean;
  divergentReuseRejected: boolean;
}>): OracleVerdict {
  const pass = Number.isSafeInteger(input.baseRevision) && input.baseRevision >= 0 && input.baseRevision < Number.MAX_SAFE_INTEGER
    && Number.isSafeInteger(input.acceptedRevision) && input.acceptedRevision > 0
    && Number.isSafeInteger(input.replayRevision) && input.replayRevision > 0
    && input.acceptedRevision === input.baseRevision + 1
    && input.replayRevision === input.acceptedRevision
    && input.effectsAfterAccepted === 1
    && input.effectsAfterReplay === 1
    && input.staleWriteRejected
    && input.divergentReuseRejected;
  return Object.freeze({ pass, code: pass ? 'REPLAY_CAS_CONFIRMED' : 'REPLAY_CAS_FAILED' });
}

export function bodyLimiterOracle(input: Readonly<{
  oversizedBodyRejected: boolean;
  quotaExceededRejected: boolean;
  originUnchanged: boolean;
}>): OracleVerdict {
  const pass = input.oversizedBodyRejected && input.quotaExceededRejected && input.originUnchanged;
  return Object.freeze({ pass, code: pass ? 'BODY_LIMITER_REFUSED_SAFELY' : 'BODY_LIMITER_FAILED' });
}

export function observationLossOracle(input: Readonly<{
  evidence: unknown;
  expected: number;
  receivedUnique: number;
  missingReported: number;
  duplicatesExpected: number;
  duplicatesReported: number;
  orphansExpected: number;
  orphansReported: number;
  restartsExpected: number;
  restartsReported: number;
  overflowExpected: number;
  overflowReported: number;
}>): OracleVerdict {
  const countsValid = [input.expected, input.receivedUnique, input.missingReported,
    input.duplicatesExpected, input.duplicatesReported, input.orphansExpected, input.orphansReported,
    input.restartsExpected, input.restartsReported, input.overflowExpected, input.overflowReported]
    .every(value => Number.isSafeInteger(value) && value >= 0);
  const pass = countsValid
    && input.receivedUnique <= input.expected
    && input.missingReported === input.expected - input.receivedUnique
    && input.duplicatesReported === input.duplicatesExpected
    && input.orphansReported === input.orphansExpected
    && input.restartsReported === input.restartsExpected
    && input.overflowReported === input.overflowExpected
    && !evidenceContainsSentinel(input.evidence);
  return Object.freeze({ pass, code: pass ? 'OBSERVATION_LOSS_VISIBLE_AND_REDACTED' : 'OBSERVATION_LOSS_OR_REDACTION_FAILED' });
}

