import type { FixtureAccount, SyntheticHistoryEntry, SyntheticSnapshot } from './fixtures.ts';

export const ADAPTER_CAPABILITY_STATES = ['SUPPORTED', 'UNSUPPORTED', 'NOT_MEASURED'] as const;
export type AdapterCapabilityState = (typeof ADAPTER_CAPABILITY_STATES)[number];

export type LocalIdentityDouble = Readonly<{
  fixtureAccount: FixtureAccount;
  verified: boolean;
  forged: boolean;
}>;

export type AdapterContext = Readonly<{
  identity: LocalIdentityDouble;
  attemptId: string;
}>;

export type AdapterResult<T> =
  | Readonly<{ state: 'SUPPORTED'; value: T; serverCorrelationPresent: boolean }>
  | Readonly<{ state: 'UNSUPPORTED' | 'NOT_MEASURED'; reason: 'CAPABILITY_UNAVAILABLE' | 'M1_NOT_AUTHORIZED' }>;

export interface LocalMeasurementAdapter {
  readonly capability: AdapterCapabilityState;
  resolveIdentity(context: AdapterContext): Promise<AdapterResult<Readonly<{ account: FixtureAccount }>>>;
  readCurrent(context: AdapterContext): Promise<AdapterResult<SyntheticSnapshot>>;
  save(context: AdapterContext, snapshot: SyntheticSnapshot, baseRevision: number, mutationRef: string): Promise<AdapterResult<Readonly<{ revision: number }>>>;
  listHistory(context: AdapterContext): Promise<AdapterResult<readonly SyntheticHistoryEntry[]>>;
}

export type InjectedLocalOperations = Readonly<{
  resolveIdentity(context: AdapterContext): Promise<AdapterResult<Readonly<{ account: FixtureAccount }>>>;
  readCurrent(context: AdapterContext): Promise<AdapterResult<SyntheticSnapshot>>;
  save(context: AdapterContext, snapshot: SyntheticSnapshot, baseRevision: number, mutationRef: string): Promise<AdapterResult<Readonly<{ revision: number }>>>;
  listHistory(context: AdapterContext): Promise<AdapterResult<readonly SyntheticHistoryEntry[]>>;
}>;

function validateContext(context: AdapterContext): void {
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(context.attemptId)) throw new TypeError('ATTEMPT_ID_INVALID');
  if (!['A', 'B'].includes(context.identity.fixtureAccount)) throw new TypeError('FIXTURE_ACCOUNT_INVALID');
  if (!context.identity.verified || context.identity.forged) throw new TypeError('LOCAL_IDENTITY_REFUSED');
}

export function createInjectedLocalAdapter(operations: InjectedLocalOperations): LocalMeasurementAdapter {
  const adapter: LocalMeasurementAdapter = {
    capability: 'SUPPORTED',
    async resolveIdentity(context) { validateContext(context); return operations.resolveIdentity(context); },
    async readCurrent(context) { validateContext(context); return operations.readCurrent(context); },
    async save(context, snapshot, baseRevision, mutationRef) {
      validateContext(context);
      if (!Number.isSafeInteger(baseRevision) || baseRevision < 0 || baseRevision >= Number.MAX_SAFE_INTEGER || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(mutationRef)) throw new TypeError('SAVE_INPUT_INVALID');
      if (snapshot.account_label !== context.identity.fixtureAccount) throw new TypeError('CROSS_ACCOUNT_REFUSED');
      return operations.save(context, snapshot, baseRevision, mutationRef);
    },
    async listHistory(context) {
      validateContext(context);
      const observed = await operations.listHistory(context);
      // Preserve the observed revision; never reconstruct it from an index or expectation.
      if (observed.state === 'SUPPORTED'
        && (!Array.isArray(observed.value) || observed.value.some(entry => !entry
          || !Number.isSafeInteger(entry.revision) || entry.revision <= 0 || !entry.snapshot))) {
        throw new TypeError('HISTORY_OBSERVATION_INVALID');
      }
      return observed;
    },
  };
  return Object.freeze(adapter);
}

export function createUnavailableLocalAdapter(): LocalMeasurementAdapter {
  const unavailable = async <T>(): Promise<AdapterResult<T>> => Object.freeze({ state: 'NOT_MEASURED', reason: 'M1_NOT_AUTHORIZED' });
  return Object.freeze({
    capability: 'NOT_MEASURED',
    resolveIdentity: unavailable,
    readCurrent: unavailable,
    save: unavailable,
    listHistory: unavailable,
  });
}

