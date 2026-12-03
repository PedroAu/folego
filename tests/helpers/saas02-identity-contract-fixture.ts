/** PREPARATION_ONLY. Synthetic contract oracle; never import this from runtime code. */
export type VerifiedIdentity = Readonly<{
  provider: string;
  subject: string;
  email?: string;
  emailVerified?: boolean;
  authenticatedAt: string;
  assurance: readonly string[];
}>;

/** Proposed boundary from D-03/D-04, without a selected provider or protocol. */
export interface PublicIdentityAdapter {
  verify(request: Request): Promise<VerifiedIdentity | null>;
  verifyRecentAuth(request: Request, requiredAssurance: string[]): Promise<boolean>;
}

export const CONTRACT_SCOPE = Object.freeze({
  status: 'PREPARATION_ONLY', implementation: 'NO_GO', sandbox: 'NO_GO', beta: 'NO_GO',
  pendingDecisions: Object.freeze(['D-02', 'D-03', 'D-04']),
});

export const FIXTURE_NOW = '2026-10-22T12:00:00.000Z';
// This is an opaque oracle fact, NOT a duration or a production reauth policy.
export type SyntheticState = 'active' | 'absent' | 'invalid' | 'revoked' | 'unavailable';
export type SyntheticEvidence = Readonly<{
  identity: VerifiedIdentity;
  state: SyntheticState;
  recentProof: boolean;
}>;

const pair = (identity: Pick<VerifiedIdentity, 'provider' | 'subject'>) =>
  JSON.stringify([identity.provider, identity.subject]);

const syntheticIdentity = (provider: string, subject: string): VerifiedIdentity => Object.freeze({
  provider, subject, email: 'shared-contact@fixture.invalid', emailVerified: true,
  authenticatedAt: FIXTURE_NOW, assurance: Object.freeze(['fixture-primary', 'fixture-step-up']),
});

export const SYNTHETIC_IDENTITIES = Object.freeze({
  A: syntheticIdentity('fixture-provider-one', 'synthetic-principal-A'),
  B: syntheticIdentity('fixture-provider-one', 'synthetic-principal-B'),
  C: syntheticIdentity('fixture-provider-two', 'synthetic-principal-A'),
});

export class ContractFixtureError extends Error {
  constructor() { super('CONTRACT_FIXTURE_REJECTED'); this.name = 'ContractFixtureError'; }
}

/** Request object identity is the private test channel; no header/cookie is trusted. */
export function createSyntheticAdapter() {
  const oracle = new WeakMap<Request, SyntheticEvidence>();
  function record(request: Request, evidence: SyntheticEvidence) {
    oracle.set(request, Object.freeze({ ...evidence,
      identity: Object.freeze({ ...evidence.identity, assurance: Object.freeze([...evidence.identity.assurance]) }),
    }));
  }
  const adapter: PublicIdentityAdapter = {
    async verify(request) {
      const evidence = oracle.get(request);
      if (evidence?.state === 'unavailable') throw new ContractFixtureError();
      if (!evidence || evidence.state !== 'active') return null;
      const identity = evidence.identity;
      const time = Date.parse(identity.authenticatedAt);
      if (!identity.provider.trim() || !identity.subject.trim() || !Number.isFinite(time) ||
          time > Date.parse(FIXTURE_NOW) ||
          identity.assurance.some(value => !value.trim())) return null;
      return identity;
    },
    async verifyRecentAuth(request, requiredAssurance) {
      const identity = await adapter.verify(request);
      return Boolean(identity && oracle.get(request)?.recentProof && requiredAssurance.length &&
        requiredAssurance.every(value => Boolean(value.trim()) && identity.assurance.includes(value)));
    },
  };
  return {
    adapter,
    issue(evidence: SyntheticEvidence, headers?: HeadersInit) {
      const request = new Request('https://contract.fixture.invalid/', { headers });
      record(request, evidence);
      return request;
    },
    // Only the test oracle can revoke evidence; a public request cannot call this.
    revoke(request: Request) {
      const evidence = oracle.get(request);
      if (evidence) record(request, { ...evidence, state: 'revoked' });
    },
  };
}

export type SyntheticBinding = Readonly<{ identity: VerifiedIdentity; accountId: string }>;
export const SYNTHETIC_BINDINGS: readonly SyntheticBinding[] = Object.freeze([
  Object.freeze({ identity: SYNTHETIC_IDENTITIES.A, accountId: 'fixture-account-A' }),
  Object.freeze({ identity: SYNTHETIC_IDENTITIES.B, accountId: 'fixture-account-B' }),
  Object.freeze({ identity: SYNTHETIC_IDENTITIES.C, accountId: 'fixture-account-C' }),
]);

export type ProbeCode = 'VERIFIED' | 'AUTH_REQUIRED' | 'IDENTITY_UNBOUND' |
  'ADAPTER_UNAVAILABLE' | 'RECENT_AUTH_REQUIRED' | 'ACCOUNT_CHANGED';
export type ProbeResult = Readonly<{ ok: boolean; code: ProbeCode; accountId?: string }>;
export type ProbeEvent = Readonly<{ phase: 'contract-probe'; code: ProbeCode }>;

/** In-memory prebound lookup, not AccountResolver or public provisioning. */
export function createContractProbe(adapter: PublicIdentityAdapter, bindings = SYNTHETIC_BINDINGS) {
  const accounts = new Map<string, string>();
  for (const binding of bindings) {
    const key = pair(binding.identity);
    if (accounts.has(key) || !binding.accountId.trim()) throw new ContractFixtureError();
    accounts.set(key, binding.accountId);
  }
  const events: ProbeEvent[] = [];
  function result(code: ProbeCode, accountId?: string): ProbeResult {
    events.push(Object.freeze({ phase: 'contract-probe', code }));
    return Object.freeze({ ok: code === 'VERIFIED', code, ...(accountId ? { accountId } : {}) });
  }
  return {
    events: () => events.slice(),
    async inspect(request: Request, options: {
      requiredAssurance?: string[];
      expectedAccountId?: string;
    } = {}): Promise<ProbeResult> {
      try {
        const identity = await adapter.verify(request);
        if (!identity) return result('AUTH_REQUIRED');
        const accountId = accounts.get(pair(identity));
        if (!accountId) return result('IDENTITY_UNBOUND');
        // Expected account is only a precondition, never an ownership source.
        if (options.expectedAccountId !== undefined && options.expectedAccountId !== accountId)
          return result('ACCOUNT_CHANGED');
        if (options.requiredAssurance !== undefined &&
            !await adapter.verifyRecentAuth(request, options.requiredAssurance))
          return result('RECENT_AUTH_REQUIRED');
        return result('VERIFIED', accountId);
      } catch {
        // Upstream message/cause/stack may contain sensitive material: never echo it.
        return result('ADAPTER_UNAVAILABLE');
      }
    },
  };
}

/** Fixture intent only: no age verification, enrollment, legal policy or account creation. */
export function eligibilityContract(ageBand: '<16' | '16' | '17' | '18+') {
  return Object.freeze({
    ageBand,
    productIntent: ageBand === '<16' ? 'BELOW_PRODUCT_MINIMUM' : 'WITHIN_PRODUCT_AGE_INTENT',
    policyStatus: 'PENDING_D_02',
    legalDecision: 'NOT_MADE',
    provisionAccount: false,
    activateExternally: false,
    grantsGuardianFinancialAccess: false,
  });
}
