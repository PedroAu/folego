var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res, err) => function __init() {
  if (err) throw err[0];
  try {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  } catch (e) {
    throw err = [e], e;
  }
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// src/core.ts
function object(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("Arquivo de dados inv\xE1lido.");
  return v;
}
function text(v, max = 160) {
  if (typeof v !== "string" || !v.trim() || v.length > max) throw new Error("Texto ausente ou muito longo.");
  return v;
}
function integer(v, zero = false) {
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v < (zero ? 0 : 1) || v > 1e11) throw new Error("Valor monet\xE1rio inv\xE1lido.");
  return v;
}
function date(v) {
  const s = text(v, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || !Number.isFinite(Date.parse(s)) || new Date(s).toISOString().slice(0, 10) !== s) throw new Error("Data inv\xE1lida.");
  return s;
}
function unique(list) {
  if (new Set(list.map((x) => x.id)).size !== list.length) throw new Error("Identificadores duplicados.");
}
function validateState(raw) {
  const r = object(raw);
  if (r.version !== 1) throw new Error("Vers\xE3o de backup n\xE3o suportada.");
  for (const k of ["transactions", "debts", "goals", "connections"]) if (!Array.isArray(r[k]) || r[k].length > 1e5) throw new Error("Lista de dados inv\xE1lida ou muito grande.");
  const transactions = r.transactions.map((v) => {
    const t = object(v);
    if (!["income", "expense", "transfer"].includes(String(t.type)) || !["manual", "bank"].includes(String(t.source))) throw new Error("Tipo ou origem inv\xE1lida.");
    const tx = { id: text(t.id, 180), description: text(t.description), amountCents: integer(t.amountCents), type: t.type, date: date(t.date), category: text(t.category, 60), source: t.source };
    for (const key of ["accountId", "debtId", "goalId"]) if (t[key] !== void 0) tx[key] = text(t[key], 180);
    return tx;
  });
  const debts = r.debts.map((v) => {
    const d = object(v);
    if (d.rate !== null && (typeof d.rate !== "number" || !Number.isFinite(d.rate) || d.rate < 0 || d.rate > 100)) throw new Error("Taxa mensal inv\xE1lida.");
    const due = integer(d.dueDay);
    if (due > 31) throw new Error("Dia de vencimento inv\xE1lido.");
    const balance = integer(d.balanceCents, true), original = integer(d.originalCents);
    if (balance > original) throw new Error("Saldo da d\xEDvida maior que valor original.");
    return { id: text(d.id), name: text(d.name), balanceCents: balance, originalCents: original, rate: d.rate, minimumCents: integer(d.minimumCents, true), dueDay: due };
  });
  const goals = r.goals.map((v) => {
    const g = object(v);
    return { id: text(g.id), name: text(g.name), targetCents: integer(g.targetCents), savedCents: integer(g.savedCents, true), monthlyCents: integer(g.monthlyCents, true) };
  });
  const connections = r.connections.map((v) => {
    const c = object(v);
    const last = text(c.lastSyncedAt, 40);
    if (!Number.isFinite(Date.parse(last))) throw new Error("\xDAltima sincroniza\xE7\xE3o inv\xE1lida.");
    return { itemId: text(c.itemId), institution: text(c.institution), status: text(c.status, 80), lastSyncedAt: last };
  });
  unique(transactions);
  unique(debts);
  unique(goals);
  if (new Set(connections.map((c) => c.itemId)).size !== connections.length) throw new Error("Conex\xF5es duplicadas.");
  for (const values of [transactions.map((t) => t.amountCents), debts.map((d) => d.originalCents), goals.map((g) => g.savedCents), goals.map((g) => g.targetCents), goals.map((g) => g.monthlyCents)]) {
    if (!Number.isSafeInteger(values.reduce((n, v) => n + v, 0))) throw new Error("O total excede o limite de precis\xE3o em centavos.");
  }
  for (const t of transactions) {
    if (t.debtId && (t.goalId || t.type !== "expense")) throw new Error("V\xEDnculo de pagamento inv\xE1lido.");
    if (t.goalId && t.type !== "transfer") throw new Error("V\xEDnculo de aporte inv\xE1lido.");
    if (t.debtId && !debts.some((d) => d.id === t.debtId)) throw new Error("Pagamento sem d\xEDvida correspondente.");
    if (t.goalId && !goals.some((g) => g.id === t.goalId)) throw new Error("Aporte sem meta correspondente.");
  }
  return { version: 1, transactions, debts, goals, connections };
}
var emptyState;
var init_core = __esm({
  "src/core.ts"() {
    "use strict";
    emptyState = () => ({ version: 1, transactions: [], debts: [], goals: [], connections: [] });
  }
});

// server/saas/types.ts
var MIGRATION_NAME, UUID, SaasError;
var init_types = __esm({
  "server/saas/types.ts"() {
    "use strict";
    MIGRATION_NAME = "saas-account-identity-v1";
    UUID = /^[a-f\d]{8}-[a-f\d]{4}-[1-8][a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i;
    SaasError = class extends Error {
      status;
      code;
      constructor(status, code, message) {
        super(message);
        this.name = "SaasError";
        this.status = status;
        this.code = code;
      }
    };
  }
});

// server/saas/storage.ts
function statement(db, sql, ...values) {
  return db.prepare(sql).bind(...values);
}
function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(",")}}`;
  }
  const encoded = JSON.stringify(value);
  if (encoded === void 0) throw new SaasError(503, "INTEGRITY_INVALID", "N\xE3o foi poss\xEDvel validar a integridade.");
  return encoded;
}
async function canonicalHash(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonicalJson(value)));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
var init_storage = __esm({
  "server/saas/storage.ts"() {
    "use strict";
    init_types();
  }
});

// server/saas/shadow.ts
import { createHash } from "node:crypto";
function shadowLegacyKey(identity2) {
  return canonicalJson([identity2.provider, identity2.subject]);
}
function receiptCoverageSql(allowExtraCloud = false) {
  return `NOT EXISTS (SELECT 1 FROM account_mutations m LEFT JOIN account_mutation_protocols p ON p.account_id=m.account_id AND p.mutation_id=m.mutation_id
    LEFT JOIN cloud_mutations c ON c.user_id=${U} AND c.mutation_id=m.mutation_id
    WHERE m.account_id=${A} AND (c.mutation_id IS NULL OR c.revision<>m.revision OR c.updated_at<>m.updated_at OR COALESCE((${mapped}),0)<>1))
    AND NOT EXISTS (SELECT 1 FROM account_mutation_protocols p LEFT JOIN account_mutations m ON m.account_id=p.account_id AND m.mutation_id=p.mutation_id
      WHERE p.account_id=${A} AND (m.mutation_id IS NULL OR m.hash_version<>'account-v1' OR p.account_request_hash<>m.request_hash
      OR p.revision<>m.revision OR p.updated_at<>m.updated_at OR p.legacy_key<>${K} OR p.mapping_version<>'account-legacy-v1'))
    ${allowExtraCloud ? "" : `AND NOT EXISTS (SELECT 1 FROM cloud_mutations c WHERE c.user_id=${U} AND NOT EXISTS (SELECT 1 FROM account_mutations m WHERE m.account_id=${A} AND m.mutation_id=c.mutation_id))`}`;
}
function shadowInvariantSql() {
  const equivalentCurrent = `c.revision=a.revision AND c.snapshot=a.snapshot AND c.updated_at=a.updated_at AND c.mutation_id=a.mutation_id
    AND c.request_hash=CASE WHEN m.hash_version='account-v1' THEN p.legacy_request_hash ELSE m.request_hash END AND a.request_hash=m.request_hash`;
  const equivalentHistory = "c.revision=a.revision AND c.snapshot=a.snapshot AND c.updated_at=a.updated_at AND c.reason=a.reason";
  return `${receiptCoverageSql()}
    AND NOT EXISTS (SELECT 1 FROM account_current a LEFT JOIN account_mutations m ON m.account_id=a.account_id AND m.mutation_id=a.mutation_id
      LEFT JOIN account_mutation_protocols p ON p.account_id=m.account_id AND p.mutation_id=m.mutation_id
      WHERE a.account_id=${A} AND NOT EXISTS (SELECT 1 FROM cloud_current c WHERE c.user_id=${U} AND ${equivalentCurrent}))
    AND NOT EXISTS (SELECT 1 FROM cloud_current c WHERE c.user_id=${U} AND NOT EXISTS (SELECT 1 FROM account_current a WHERE a.account_id=${A}))
    AND NOT EXISTS (SELECT 1 FROM account_history a WHERE a.account_id=${A} AND NOT EXISTS (SELECT 1 FROM cloud_history c WHERE c.user_id=${U} AND ${equivalentHistory}))
    AND NOT EXISTS (SELECT 1 FROM cloud_history c WHERE c.user_id=${U} AND NOT EXISTS (SELECT 1 FROM account_history a WHERE a.account_id=${A} AND ${equivalentHistory}))
    AND ((SELECT count(*) FROM account_history WHERE account_id=${A})<=50 OR (NOT EXISTS(SELECT 1 FROM account_mutations WHERE account_id=${A} AND hash_version='account-v1') AND EXISTS(SELECT 1 FROM migration_ledger WHERE account_id=${A} AND migration_name='saas-account-identity-v1' AND legacy_key=${K} AND data_generation=0)))
    AND NOT EXISTS (SELECT 1 FROM account_current a WHERE a.account_id=${A} AND (
      NOT EXISTS (SELECT 1 FROM account_history h WHERE h.account_id=a.account_id AND h.revision=a.revision AND h.snapshot=a.snapshot AND h.updated_at=a.updated_at)
      OR NOT EXISTS (SELECT 1 FROM account_mutations m WHERE m.account_id=a.account_id AND m.mutation_id=a.mutation_id AND m.revision=a.revision AND m.request_hash=a.request_hash AND m.updated_at=a.updated_at)
      OR EXISTS (SELECT 1 FROM account_history h WHERE h.account_id=a.account_id AND h.revision>a.revision)
      OR EXISTS (SELECT 1 FROM account_mutations m WHERE m.account_id=a.account_id AND m.revision>a.revision)))
    AND ((SELECT count(*) FROM account_current WHERE account_id=${A})=1 OR ((SELECT count(*) FROM account_history WHERE account_id=${A})=0 AND (SELECT count(*) FROM account_mutations WHERE account_id=${A})=0))`;
}
function shadowAssertion(db, accountId, identity2, condition = "1", extra = []) {
  return statement(db, `${SHADOW_SCOPE} SELECT CASE WHEN NOT (${condition}) OR (${shadowInvariantSql()}) THEN 1 ELSE json('saas-shadow-invariant-failed') END AS valid`, accountId, identity2.subject, shadowLegacyKey(identity2), ...extra);
}
function validateRow(row, kind) {
  if (!Number.isSafeInteger(row.revision) || Number(row.revision) < 1 || Number(row.revision) >= Number.MAX_SAFE_INTEGER || typeof row.updated_at !== "string" || !Number.isFinite(Date.parse(row.updated_at))) throw new SaasError(409, "SHADOW_DIVERGED", "Uma vers\xE3o n\xE3o passou na verifica\xE7\xE3o de integridade.");
  if (kind === "protocols") {
    if (!UUID.test(String(row.mutation_id)) || row.mapping_version !== PROTOCOL_MAPPING || !/^[a-f0-9]{64}$/.test(String(row.account_request_hash)) || !/^[a-f0-9]{64}$/.test(String(row.legacy_request_hash))) throw new SaasError(409, "SHADOW_DIVERGED", "O v\xEDnculo de protocolo n\xE3o passou na verifica\xE7\xE3o.");
  } else {
    if (kind !== "history" && (!UUID.test(String(row.mutation_id)) || !/^[a-f0-9]{64}$/.test(String(row.request_hash)))) throw new SaasError(409, "SHADOW_DIVERGED", "Um recibo n\xE3o passou na verifica\xE7\xE3o.");
    if (kind === "history" && !["save", "migration", "import", "restore"].includes(String(row.reason))) throw new SaasError(409, "SHADOW_DIVERGED", "Um motivo n\xE3o passou na verifica\xE7\xE3o.");
    if (kind !== "mutations") {
      try {
        if (typeof row.snapshot !== "string" || new TextEncoder().encode(row.snapshot).byteLength > MAX_BYTES) throw Error("size");
        const parsed = JSON.parse(row.snapshot);
        validateState(parsed);
        row.snapshot = parsed;
      } catch {
        throw new SaasError(409, "SHADOW_DIVERGED", "Um snapshot n\xE3o passou na verifica\xE7\xE3o.");
      }
    }
  }
}
async function streamData(db, side, owner) {
  const counts = { current: 0, history: 0, mutations: 0 }, hash = createHash("sha256");
  hash.update("{");
  for (const kind of ["current", "history", "mutations"]) {
    if (kind !== "current") hash.update(",");
    hash.update(`${JSON.stringify(kind)}:[`);
    let cursor = kind === "mutations" ? "" : 0, seen = 0;
    const table = side === "legacy" ? `cloud_${kind}` : `account_${kind}`, key = side === "legacy" ? "user_id" : "account_id";
    const ordering = kind === "mutations" ? "mutation_id" : "revision";
    const snap = `CASE WHEN length(CAST(t.snapshot AS BLOB))<=${MAX_BYTES} THEN t.snapshot ELSE NULL END AS snapshot`;
    let fields = kind === "current" ? `t.revision,${snap},t.updated_at,t.mutation_id,t.request_hash` : kind === "history" ? `t.revision,${snap},t.updated_at,t.reason` : "t.mutation_id,t.request_hash,t.revision,t.updated_at";
    let joins = "";
    if (side === "native" && kind === "mutations") fields += ",t.hash_version";
    if (side === "projected" && kind !== "history") {
      joins = kind === "current" ? " LEFT JOIN account_mutations m ON m.account_id=t.account_id AND m.mutation_id=t.mutation_id" : "";
      const receipt = kind === "current" ? "m" : "t";
      joins += ` LEFT JOIN account_mutation_protocols p ON p.account_id=${receipt}.account_id AND p.mutation_id=${receipt}.mutation_id`;
      fields = fields.replace("t.request_hash", `CASE WHEN ${receipt}.hash_version='account-v1' THEN p.legacy_request_hash ELSE ${receipt}.request_hash END AS request_hash`);
    }
    while (true) {
      const rows = await statement(db, `SELECT ${fields} FROM ${table} t${joins} WHERE t.${key}=? AND t.${ordering}>? ORDER BY t.${ordering} LIMIT ?`, owner, cursor, kind === "mutations" ? 128 : 1).all();
      if (!rows.success) throw new SaasError(503, "STORAGE_UNAVAILABLE", "A leitura n\xE3o foi confirmada.");
      if (!rows.results.length) break;
      for (const row of rows.results) {
        validateRow(row, kind);
        if (seen++) hash.update(",");
        hash.update(canonicalJson(row));
        cursor = kind === "mutations" ? String(row.mutation_id) : Number(row.revision);
      }
      if (rows.results.length < (kind === "mutations" ? 128 : 1)) break;
    }
    counts[kind] = seen;
    hash.update("]");
  }
  hash.update("}");
  return { hash: hash.digest("hex"), counts };
}
async function shadowManifest(db, identity2, account, generation2) {
  const args = [account.accountId, identity2.subject, shadowLegacyKey(identity2)];
  const coverage = await statement(db, `${SHADOW_SCOPE} SELECT CASE WHEN ${shadowInvariantSql()} THEN 1 ELSE 0 END AS valid`, ...args).first();
  if (coverage?.valid !== 1) throw new SaasError(409, "SHADOW_DIVERGED", "A sombra n\xE3o corresponde \xE0 conta. Preserve ambos os estados.");
  const legacy = await streamData(db, "legacy", identity2.subject), projected = await streamData(db, "projected", account.accountId), native = await streamData(db, "native", account.accountId);
  const protocolHash = createHash("sha256");
  protocolHash.update("[");
  let cursor = "", seen = 0;
  while (true) {
    const rows = await statement(db, "SELECT * FROM account_mutation_protocols WHERE account_id=? AND mutation_id>? ORDER BY mutation_id LIMIT 128", account.accountId, cursor).all();
    for (const row of rows.results) {
      validateRow(row, "protocols");
      if (seen++) protocolHash.update(",");
      protocolHash.update(canonicalJson(row));
      cursor = String(row.mutation_id);
    }
    if (rows.results.length < 128) break;
  }
  protocolHash.update("]");
  if (legacy.hash !== projected.hash || canonicalJson(legacy.counts) !== canonicalJson(projected.counts)) throw new SaasError(409, "SHADOW_DIVERGED", "A sombra mudou durante a verifica\xE7\xE3o.");
  return { algorithm: "canonical-shadow-v1", hash: legacy.hash, counts: { ...native.counts, protocols: seen }, legacyHash: legacy.hash, projectedHash: projected.hash, accountHash: native.hash, protocolsHash: protocolHash.digest("hex"), generation: generation2 };
}
var MAX_BYTES, PROTOCOL_MAPPING, A, U, K, SHADOW_SCOPE, mapped;
var init_shadow = __esm({
  "server/saas/shadow.ts"() {
    "use strict";
    init_core();
    init_storage();
    init_types();
    MAX_BYTES = 1024 * 1024;
    PROTOCOL_MAPPING = "account-legacy-v1";
    A = "(SELECT account_id FROM scope)";
    U = "(SELECT user_id FROM scope)";
    K = "(SELECT legacy_key FROM scope)";
    SHADOW_SCOPE = "WITH scope AS (SELECT ? AS account_id, ? AS user_id, ? AS legacy_key)";
    mapped = `(m.hash_version='legacy-user-v1' AND p.mutation_id IS NULL AND c.request_hash=m.request_hash)
 OR (m.hash_version='account-v1' AND p.mapping_version='account-legacy-v1' AND p.legacy_key=${K}
 AND p.account_request_hash=m.request_hash AND p.revision=m.revision AND p.updated_at=m.updated_at AND c.request_hash=p.legacy_request_hash)`;
  }
});

// server/saas/observability.ts
function correlationId(_request) {
  return crypto.randomUUID();
}
function observationCode(value) {
  return typeof value === "string" && CODES.has(value) ? value : "UNEXPECTED_ERROR";
}
function finite(value) {
  return Number.isFinite(value) ? Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, value)) : 0;
}
function add(a, b) {
  return Math.min(Number.MAX_SAFE_INTEGER, a + b);
}
function sanitized(event) {
  return {
    event: EVENTS.includes(event.event) ? event.event : "cli",
    stage: STAGES.includes(event.stage) ? event.stage : "run",
    outcome: OUTCOMES.includes(event.outcome) ? event.outcome : "failed",
    status: STATUSES.includes(event.status) ? event.status : 503,
    durationMs: finite(event.durationMs),
    correlationId: typeof event.correlationId === "string" && UUID.test(event.correlationId) ? event.correlationId : correlationId(),
    route: event.route && ROUTES.includes(event.route) ? event.route : "unknown",
    ...event.code !== void 0 ? { code: observationCode(event.code) } : {}
  };
}
function createSaasObservability(writeLine) {
  const counters = /* @__PURE__ */ new Map();
  let key;
  async function pseudonym(kind, id) {
    if (typeof id !== "string" || !UUID.test(id)) return void 0;
    key ??= crypto.subtle.importKey("raw", crypto.getRandomValues(new Uint8Array(32)), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const bytes2 = await crypto.subtle.sign("HMAC", await key, new TextEncoder().encode(`${kind}:${id}`));
    return `${kind}:${Array.from(new Uint8Array(bytes2), (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
  }
  return {
    async record(event, ids = {}) {
      try {
        const safe = sanitized(event);
        const { event: name, stage: stage2, route = "unknown", outcome, status, code } = safe;
        let dimensions = { event: name, stage: stage2, route, outcome, status, ...code ? { code } : {} };
        let metricKey = JSON.stringify(dimensions);
        if (!counters.has(metricKey) && counters.size >= MAX_METRIC_SERIES) {
          metricKey = "overflow";
          dimensions = { event: "overflow", stage: "overflow", route: "unknown", outcome: "progress", status: 200 };
        }
        const prior = counters.get(metricKey);
        const metric = { ...dimensions, count: add(prior?.count ?? 0, 1), durationTotalMs: add(prior?.durationTotalMs ?? 0, safe.durationMs), durationMaxMs: Math.max(prior?.durationMaxMs ?? 0, safe.durationMs) };
        counters.set(metricKey, metric);
        const [accountRef, identityRef] = await Promise.all([pseudonym("account", ids.accountId), pseudonym("identity", ids.identityId)]);
        const output = {
          ...safe,
          version: "saas-01",
          ...accountRef ? { accountRef } : {},
          ...identityRef ? { identityRef } : {},
          metrics: { count: metric.count, durationTotalMs: metric.durationTotalMs, durationMaxMs: metric.durationMaxMs, ...metricKey === "overflow" ? { overflow: true } : {} }
        };
        void Promise.resolve(writeLine(JSON.stringify(output))).catch(() => {
        });
      } catch {
      }
    },
    metrics: () => Array.from(counters.values(), (metric) => ({ ...metric }))
  };
}
async function emitObservation(context, event, ids) {
  try {
    await context?.observer?.record({ ...event, correlationId: context.correlationId }, ids);
  } catch {
  }
}
async function observeOperation(context, operation, ids, run) {
  const started = performance.now();
  try {
    const result = await run();
    await emitObservation(context, { ...operation, outcome: "completed", status: 200, durationMs: performance.now() - started }, ids);
    return result;
  } catch (error) {
    await emitObservation(context, {
      ...operation,
      outcome: "failed",
      status: error instanceof SaasError ? error.status : 503,
      code: error instanceof SaasError ? observationCode(error.code) : "UNEXPECTED_ERROR",
      durationMs: performance.now() - started
    }, ids);
    throw error;
  }
}
function emitApiEvent(sink, event) {
  try {
    const safe = sanitized({ ...event, event: "http", stage: "http", outcome: event.status >= 400 ? "failed" : "completed" });
    void Promise.resolve(sink?.({
      correlationId: safe.correlationId,
      route: safe.route,
      status: safe.status,
      durationMs: safe.durationMs,
      ...safe.code ? { code: safe.code } : {},
      version: "saas-01"
    })).catch(() => {
    });
  } catch {
  }
}
var EVENTS, STAGES, ROUTES, OUTCOMES, STATUSES, CODES, MAX_METRIC_SERIES, operationalObservability;
var init_observability = __esm({
  "server/saas/observability.ts"() {
    "use strict";
    init_types();
    EVENTS = ["http", "identity", "migration", "shadow", "cli"];
    STAGES = ["http", "resolve", "provision", "preflight", "migrate", "verify", "rollback", "fenced", "copied", "verified", "rollback-fenced", "reconcile", "run"];
    ROUTES = ["account", "snapshot", "history", "restore", "health", "unknown"];
    OUTCOMES = ["completed", "failed", "progress"];
    STATUSES = [200, 400, 401, 403, 404, 405, 409, 413, 415, 429, 503];
    CODES = /* @__PURE__ */ new Set([
      "AUTH_REQUIRED",
      "ACCOUNT_FORBIDDEN",
      "PROVISION_FORBIDDEN",
      "IDENTITY_UNAVAILABLE",
      "STORAGE_UNAVAILABLE",
      "METHOD_NOT_ALLOWED",
      "RESOURCE_NOT_FOUND",
      "OWNERSHIP_SELECTOR_FORBIDDEN",
      "CSRF_INVALID",
      "ORIGIN_FORBIDDEN",
      "CONTENT_TYPE_INVALID",
      "INVALID_LENGTH",
      "INVALID_BODY",
      "PAYLOAD_TOO_LARGE",
      "INVALID_FIELDS",
      "INVALID_REASON",
      "INVALID_REVISION",
      "INVALID_SNAPSHOT",
      "INVALID_UUID",
      "INVALID_IDENTITY_PRECONDITION",
      "HISTORY_NOT_FOUND",
      "ACCOUNT_CHANGED",
      "IDEMPOTENCY_CONFLICT",
      "MUTATION_RESULT_PRUNED",
      "REVISION_CONFLICT",
      "FLAGS_INVALID",
      "SAAS_DISABLED",
      "SAAS_WRITE_DISABLED",
      "SHADOW_UNAVAILABLE",
      "SHADOW_DIVERGED",
      "SHADOW_WRITE_FAILED",
      "RATE_LIMITED",
      "RATE_LIMIT_UNAVAILABLE",
      "MIGRATION_ACCOUNT_INVALID",
      "MIGRATION_PROVIDER_INVALID",
      "MIGRATION_BUSY",
      "MIGRATION_CONFIRMATION_REQUIRED",
      "MIGRATION_DIVERGED",
      "MIGRATION_LEDGER_INVALID",
      "MIGRATION_MANIFEST_CHANGED",
      "MIGRATION_NOT_VERIFIED",
      "MIGRATION_TARGET_OCCUPIED",
      "ROLLBACK_BLOCKED",
      "ROLLBACK_REPLAY_UNPROVEN",
      "ROLLBACK_AUDIT_REQUIRED",
      "INTEGRITY_INVALID",
      "MIGRATION_BINDING_INVALID",
      "MIGRATION_COPY_FAILED",
      "MIGRATION_DATA_INVALID",
      "SCHEMA_UNAVAILABLE",
      "CLI_ARGUMENT_INVALID",
      "CLI_IDENTITY_INVALID",
      "CLI_SYNTHETIC_REQUIRED",
      "CLI_ACCOUNT_MISSING",
      "CLI_PATH_INVALID",
      "CLI_UNAVAILABLE",
      "UNEXPECTED_ERROR"
    ]);
    MAX_METRIC_SERIES = 512;
    operationalObservability = createSaasObservability((line) => console.info(line));
  }
});

// server/saas/identity.ts
var identity_exports = {};
__export(identity_exports, {
  findAccount: () => findAccount,
  resolveAccount: () => resolveAccount,
  sitesIdentityProvider: () => sitesIdentityProvider,
  validateIdentity: () => validateIdentity
});
function validateIdentity(identity2) {
  if (!identity2 || typeof identity2.provider !== "string" || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(identity2.provider) || typeof identity2.subject !== "string" || !identity2.subject.trim() || identity2.subject.length > 256) {
    throw new SaasError(401, "AUTH_REQUIRED", "Entre na sua conta para continuar.");
  }
  return identity2;
}
function sitesIdentityProvider(getVerifiedUser) {
  return { async verify(request) {
    try {
      const user = await getVerifiedUser(request);
      return user ? validateIdentity({ provider: "chatgpt-sites", subject: user.id, emailVerified: user.emailVerified }) : null;
    } catch (error) {
      if (error instanceof SaasError && error.status === 401) return null;
      throw new SaasError(503, "IDENTITY_UNAVAILABLE", "A identidade est\xE1 indispon\xEDvel. Preserve sua c\xF3pia local.");
    }
  } };
}
async function lookupAccount(db, identity2) {
  validateIdentity(identity2);
  const row = await statement(db, `SELECT a.*, i.id AS identity_id, i.provider, i.email_verified
    FROM auth_identities i JOIN accounts a ON a.id = i.account_id WHERE i.provider = ? AND i.subject = ?`, identity2.provider, identity2.subject).first();
  if (!row) return null;
  if (row.status !== "active") throw new SaasError(403, "ACCOUNT_FORBIDDEN", "Esta conta n\xE3o permite opera\xE7\xF5es financeiras.");
  return {
    accountId: String(row.id),
    status: "active",
    identityId: String(row.identity_id),
    provider: String(row.provider),
    ...identity2.authenticatedAt ? { authenticatedAt: identity2.authenticatedAt } : {},
    locale: String(row.locale),
    currency: String(row.currency),
    timezone: String(row.timezone),
    emailVerified: row.email_verified === 1
  };
}
async function findAccount(db, identity2, observability) {
  const ids = {};
  return observeOperation(observability, { event: "identity", stage: "resolve" }, ids, async () => {
    const account = await lookupAccount(db, identity2);
    if (account) {
      ids.accountId = account.accountId;
      ids.identityId = account.identityId;
    }
    return account;
  });
}
async function resolveAccount(db, identity2, options) {
  const ids = {};
  return observeOperation(options.observability, { event: "identity", stage: "resolve" }, ids, async () => {
    const verified = validateIdentity(identity2);
    const existing = await lookupAccount(db, verified);
    if (existing) {
      ids.accountId = existing.accountId;
      ids.identityId = existing.identityId;
      return existing;
    }
    if (!options.allowProvision) throw new SaasError(403, "PROVISION_FORBIDDEN", "O provisionamento desta identidade n\xE3o est\xE1 autorizado.");
    return observeOperation(options.observability, { event: "identity", stage: "provision" }, ids, async () => {
      const accountId = crypto.randomUUID(), identityId = crypto.randomUUID(), now = options.now ?? (/* @__PURE__ */ new Date()).toISOString();
      const result = await db.batch([
        statement(db, `INSERT INTO accounts (id, status, locale, currency, timezone, created_at, updated_at)
          SELECT ?, 'active', 'pt-BR', 'BRL', 'America/Sao_Paulo', ?, ?
          WHERE NOT EXISTS (SELECT 1 FROM auth_identities WHERE provider = ? AND subject = ?)`, accountId, now, now, verified.provider, verified.subject),
        statement(db, `INSERT INTO auth_identities (id, account_id, provider, subject, email_verified, created_at, updated_at)
          SELECT ?, id, ?, ?, ?, ?, ? FROM accounts WHERE id = ?`, identityId, verified.provider, verified.subject, verified.emailVerified ? 1 : 0, now, now, accountId)
      ]);
      if (result.some((item) => !item.success)) throw new SaasError(503, "STORAGE_UNAVAILABLE", "N\xE3o foi poss\xEDvel resolver a conta.");
      const resolved = await lookupAccount(db, verified);
      if (!resolved) throw new SaasError(503, "STORAGE_UNAVAILABLE", "N\xE3o foi poss\xEDvel resolver a conta.");
      ids.accountId = resolved.accountId;
      ids.identityId = resolved.identityId;
      return resolved;
    });
  });
}
var init_identity = __esm({
  "server/saas/identity.ts"() {
    "use strict";
    init_types();
    init_storage();
    init_observability();
  }
});

// server/saas/migration.ts
var migration_exports = {};
__export(migration_exports, {
  ensureEmptyAuthority: () => ensureEmptyAuthority,
  legacyKey: () => legacyKey,
  migrateLegacy: () => migrateLegacy,
  migrationAuthority: () => migrationAuthority,
  migrationPreflight: () => migrationPreflight,
  readMigrationLedger: () => readMigrationLedger,
  rollbackMigration: () => rollbackMigration,
  verifyMigration: () => verifyMigration
});
import { createHash as createHash2 } from "node:crypto";
function legacyKey(identity2) {
  return canonicalJson([identity2.provider, identity2.subject]);
}
function revision(value) {
  if (!Number.isSafeInteger(value) || Number(value) < 1 || Number(value) >= Number.MAX_SAFE_INTEGER) throw new SaasError(503, "MIGRATION_DATA_INVALID", "Uma revis\xE3o n\xE3o p\xF4de ser validada.");
}
function validateRow2(row, kind) {
  revision(row.revision);
  if (typeof row.updated_at !== "string" || !Number.isFinite(Date.parse(row.updated_at))) throw new SaasError(503, "MIGRATION_DATA_INVALID", "Uma data n\xE3o p\xF4de ser validada.");
  if (kind !== "history" && (typeof row.request_hash !== "string" || !HASH.test(row.request_hash) || typeof row.mutation_id !== "string" || !UUID.test(row.mutation_id))) {
    throw new SaasError(503, "MIGRATION_DATA_INVALID", "Um recibo n\xE3o p\xF4de ser validado.");
  }
  if (kind === "history" && !REASONS.includes(String(row.reason))) throw new SaasError(503, "MIGRATION_DATA_INVALID", "O motivo de uma vers\xE3o n\xE3o p\xF4de ser validado.");
  if (kind !== "mutations") {
    try {
      if (typeof row.snapshot !== "string" || new TextEncoder().encode(row.snapshot).byteLength > MAX_BYTES2) throw new Error("Invalid size");
      const parsed = JSON.parse(row.snapshot);
      validateState(parsed);
      return parsed;
    } catch {
      throw new SaasError(503, "MIGRATION_DATA_INVALID", "Um snapshot n\xE3o p\xF4de ser validado. Preserve a origem.");
    }
  }
}
async function dataManifest(db, side, owner) {
  const prefix = side === "legacy" ? "cloud" : "account", key = side === "legacy" ? "user_id" : "account_id";
  const counts = { current: 0, history: 0, mutations: 0 };
  for (const kind of ["current", "history", "mutations"]) {
    const count = await statement(db, `SELECT count(*) AS n FROM ${prefix}_${kind} WHERE ${key}=?`, owner).first();
    if (!Number.isSafeInteger(count?.n) || Number(count?.n) < 0) throw new SaasError(503, "MIGRATION_DATA_INVALID", "A contagem de vers\xF5es n\xE3o p\xF4de ser validada.");
    counts[kind] = Number(count?.n);
  }
  if (!counts.current && (counts.history || counts.mutations)) throw new SaasError(503, "MIGRATION_DATA_INVALID", "A origem n\xE3o possui uma vers\xE3o atual consistente.");
  if (counts.current) {
    const consistency = await statement(db, `SELECT c.revision AS revision,
      CASE WHEN h.revision=c.revision AND h.snapshot=c.snapshot AND h.updated_at=c.updated_at
        AND m.revision=c.revision AND m.request_hash=c.request_hash THEN 1 ELSE 0 END AS valid
      FROM ${prefix}_current c LEFT JOIN ${prefix}_history h ON h.${key}=c.${key} AND h.revision=c.revision
      LEFT JOIN ${prefix}_mutations m ON m.${key}=c.${key} AND m.mutation_id=c.mutation_id
      WHERE c.${key}=?`, owner).first();
    if (consistency?.valid !== 1) throw new SaasError(503, "MIGRATION_DATA_INVALID", "As vers\xF5es e os recibos n\xE3o s\xE3o consistentes. Preserve a origem.");
    revision(consistency.revision);
    for (const kind of ["history", "mutations"]) {
      const future = await statement(db, `SELECT revision FROM ${prefix}_${kind} WHERE ${key}=? AND revision>? LIMIT 1`, owner, Number(consistency.revision)).first();
      if (future) throw new SaasError(503, "MIGRATION_DATA_INVALID", "A sequ\xEAncia de revis\xF5es n\xE3o p\xF4de ser validada.");
    }
  }
  const hash = createHash2("sha256");
  hash.update("{");
  let firstKind = true;
  for (const kind of ["current", "history", "mutations"]) {
    if (!firstKind) hash.update(",");
    firstKind = false;
    hash.update(`${JSON.stringify(kind)}:[`);
    let seen = 0, cursor = kind === "mutations" ? "" : 0;
    const ordering = kind === "mutations" ? "mutation_id" : "revision";
    const snapshotField = `CASE WHEN length(CAST(snapshot AS BLOB))<=${MAX_BYTES2} THEN snapshot ELSE NULL END AS snapshot`;
    const fields = kind === "current" ? `revision,${snapshotField},updated_at,mutation_id,request_hash` : kind === "history" ? `revision,${snapshotField},updated_at,reason` : "mutation_id,request_hash,revision,updated_at";
    const pageSize = kind === "mutations" ? 128 : 1;
    while (true) {
      const rows = await statement(db, `SELECT ${fields} FROM ${prefix}_${kind} WHERE ${key}=? AND ${ordering}>? ORDER BY ${ordering} LIMIT ?`, owner, cursor, pageSize).all();
      if (!rows.success) throw new SaasError(503, "STORAGE_UNAVAILABLE", "O armazenamento n\xE3o confirmou a leitura.");
      if (!rows.results.length) break;
      for (const row of rows.results) {
        const snapshot = validateRow2(row, kind);
        if (seen++) hash.update(",");
        hash.update(canonicalJson(kind === "mutations" ? row : { ...row, snapshot }));
        cursor = kind === "mutations" ? String(row.mutation_id) : Number(row.revision);
      }
      if (rows.results.length < pageSize) break;
    }
    if (seen !== counts[kind]) throw new SaasError(409, "MIGRATION_MANIFEST_CHANGED", "A origem mudou durante a verifica\xE7\xE3o. Execute o preflight novamente.");
    hash.update("]");
  }
  hash.update("}");
  return { algorithm: "canonical-json-v1", counts, hash: hash.digest("hex") };
}
async function emptyManifest() {
  return { algorithm: "canonical-json-v1", counts: { current: 0, history: 0, mutations: 0 }, hash: await canonicalHash({ current: [], history: [], mutations: [] }) };
}
function persistedManifest(ledger, actual) {
  try {
    if (typeof ledger.manifest !== "string" || ledger.manifest.length > 2048) throw new Error("Invalid manifest");
    const stored = JSON.parse(ledger.manifest);
    if (canonicalJson(stored) !== canonicalJson(actual) || ledger.source_hash !== actual.hash || ledger.target_hash !== actual.hash) throw new Error("Invalid integrity");
  } catch {
    throw new SaasError(409, "MIGRATION_LEDGER_INVALID", "O manifesto persistido n\xE3o passou na verifica\xE7\xE3o de integridade. Preserve os dois estados.");
  }
}
async function boundAccount(db, identity2, account) {
  validateIdentity(identity2);
  if (identity2.provider !== "chatgpt-sites") throw new SaasError(403, "MIGRATION_PROVIDER_INVALID", "Esta origem n\xE3o participa da migra\xE7\xE3o do piloto.");
  const resolved = await findAccount(db, identity2);
  if (!resolved || resolved.accountId !== account.accountId) throw new SaasError(403, "MIGRATION_ACCOUNT_INVALID", "A migra\xE7\xE3o n\xE3o pertence \xE0 conta autenticada.");
}
async function migrationPreflight(db, identity2, account, observability = {}) {
  return observeOperation(observability, { event: "migration", stage: "preflight" }, accountIds(account), async () => {
    await boundAccount(db, identity2, account);
    const names = ["cloud_current", "cloud_history", "cloud_mutations", "accounts", "auth_identities", "account_current", "account_history", "account_mutations", "migration_ledger", "rate_limit_buckets", "account_mutation_protocols"];
    const tables = await statement(db, `SELECT name FROM sqlite_master WHERE type='table' AND name IN (${names.map(() => "?").join(",")})`, ...names).all();
    if (tables.results.length !== names.length) throw new SaasError(503, "SCHEMA_UNAVAILABLE", "As migrations esperadas n\xE3o est\xE3o dispon\xEDveis.");
    if ((await db.prepare("PRAGMA foreign_key_check").all()).results.length) throw new SaasError(503, "INTEGRITY_INVALID", "O armazenamento n\xE3o passou na verifica\xE7\xE3o de integridade.");
    return dataManifest(db, "legacy", identity2.subject);
  });
}
async function readMigrationLedger(db, accountId) {
  return statement(db, "SELECT * FROM migration_ledger WHERE migration_name=? AND account_id=?", MIGRATION_NAME, accountId).first();
}
async function migrationAuthority(db, accountId, legacySubject) {
  const ledger = await readMigrationLedger(db, accountId);
  if (!ledger) return "legacy";
  if (ledger.legacy_key !== legacyKey({ provider: "chatgpt-sites", subject: legacySubject })) throw new SaasError(503, "MIGRATION_BINDING_INVALID", "A autoridade da conta n\xE3o p\xF4de ser validada.");
  return ledger.state === "verified" ? "v2" : ledger.state === "rolled_back" ? "legacy" : "blocked";
}
function activeAccountGuard() {
  return `EXISTS (SELECT 1 FROM accounts WHERE accounts.id=migration_ledger.account_id AND status='active')
  AND EXISTS (SELECT 1 FROM auth_identities i WHERE i.account_id=migration_ledger.account_id AND i.provider=json_extract(migration_ledger.legacy_key,'$[0]') AND i.subject=json_extract(migration_ledger.legacy_key,'$[1]'))`;
}
function accountIds(account) {
  return { accountId: account.accountId, identityId: account.identityId };
}
function generation(ledger) {
  if (!Number.isSafeInteger(ledger.data_generation) || Number(ledger.data_generation) < 0) throw new SaasError(409, "MIGRATION_LEDGER_INVALID", "A gera\xE7\xE3o n\xE3o passou na verifica\xE7\xE3o.");
  return Number(ledger.data_generation);
}
function transitionGuard() {
  return `EXISTS(SELECT 1 FROM migration_ledger WHERE migration_name=? AND account_id=? AND state='preparing' AND run_id=? AND data_generation=? AND ${activeAccountGuard()})`;
}
async function stage(options, value, account) {
  await emitObservation(options.observability, { event: "migration", stage: value, outcome: "progress", status: 200, durationMs: 0 }, accountIds(account));
  await options.onStage?.(value);
}
async function migrationProof(db, identity2, account, value) {
  try {
    return await shadowManifest(db, identity2, account, value);
  } catch (error) {
    if (error instanceof SaasError && error.code === "SHADOW_DIVERGED") throw new SaasError(409, "MIGRATION_DIVERGED", "A origem e o destino precisam de reconcilia\xE7\xE3o.");
    throw error;
  }
}
async function validatePersisted(db, identity2, account, ledger, actual) {
  if (ledger.shadow_state === "unverified") {
    if (ledger.manifest !== null || ledger.source_hash !== null || ledger.target_hash !== null) throw new SaasError(409, "MIGRATION_LEDGER_INVALID", "Uma prova invalidada n\xE3o pode conservar um manifesto.");
    return;
  }
  try {
    if (typeof ledger.manifest !== "string" || ledger.manifest.length > 4096) throw Error("manifest");
    const stored = JSON.parse(ledger.manifest);
    if (stored.algorithm === "canonical-shadow-v1") {
      if (canonicalJson(stored) !== canonicalJson(actual) || ledger.source_hash !== actual.legacyHash || ledger.target_hash !== actual.projectedHash) throw Error("proof");
    } else {
      if (stored.algorithm !== "canonical-json-v1" || actual.counts.protocols !== 0) throw Error("algorithm");
      const incompatible = await statement(db, "SELECT 1 FROM account_mutations WHERE account_id=? AND hash_version<>'legacy-user-v1' LIMIT 1", account.accountId).first();
      if (incompatible) throw Error("protocol");
      const legacy = await dataManifest(db, "legacy", identity2.subject), native = await dataManifest(db, "account", account.accountId);
      if (legacy.hash !== native.hash) throw Error("hash");
      persistedManifest(ledger, native);
    }
  } catch (error) {
    if (error instanceof SaasError) throw error;
    throw new SaasError(409, "MIGRATION_LEDGER_INVALID", "O manifesto persistido n\xE3o passou na verifica\xE7\xE3o de integridade.");
  }
}
async function publishProof(db, identity2, account, ledger, manifest, state, nextState, now) {
  const result = await db.batch([statement(
    db,
    `UPDATE migration_ledger SET manifest=?,source_hash=?,target_hash=?,shadow_state='consistent',state=?,updated_at=?
    WHERE migration_name=? AND account_id=? AND legacy_key=? AND run_id=? AND data_generation=? AND state=? AND ${activeAccountGuard()} RETURNING data_generation`,
    canonicalJson(manifest),
    manifest.legacyHash,
    manifest.projectedHash,
    nextState,
    now,
    MIGRATION_NAME,
    account.accountId,
    shadowLegacyKey(identity2),
    String(ledger.run_id),
    generation(ledger),
    state
  )]);
  if (result.some((row) => !row.success) || result[0]?.results?.length !== 1) throw new SaasError(409, "MIGRATION_BUSY", "A gera\xE7\xE3o ou autoridade mudou durante a verifica\xE7\xE3o.");
}
async function migrateLegacy(db, identity2, account, confirmation, options = {}) {
  return observeOperation(options.observability, { event: "migration", stage: "migrate" }, accountIds(account), async () => {
    await boundAccount(db, identity2, account);
    if (!confirmation || confirmation.accountId !== account.accountId || !HASH.test(confirmation.manifestHash) || confirmation.backupVerified !== true) throw new SaasError(409, "MIGRATION_CONFIRMATION_REQUIRED", "Confirme a conta, o manifesto e o backup restaurado antes de copiar.");
    const before = await readMigrationLedger(db, account.accountId);
    if (before?.state === "verified") return verifyMigration(db, identity2, account, options.observability);
    if (before?.state === "rolling_back" || before?.state === "preparing" && !options.resume) throw new SaasError(409, "MIGRATION_BUSY", "A transi\xE7\xE3o exige retomada expl\xEDcita.");
    const now = options.now ?? (/* @__PURE__ */ new Date()).toISOString(), runId = crypto.randomUUID(), key = legacyKey(identity2);
    await db.batch([
      statement(db, `INSERT INTO migration_ledger(migration_name,legacy_key,account_id,state,run_id,updated_at,shadow_state)
        SELECT ?,?,?,'preparing',?,?,'consistent' WHERE EXISTS(SELECT 1 FROM accounts WHERE id=? AND status='active') ON CONFLICT DO NOTHING`, MIGRATION_NAME, key, account.accountId, runId, now, account.accountId),
      ...before ? [statement(db, `UPDATE migration_ledger SET state='preparing',run_id=?,updated_at=? WHERE migration_name=? AND account_id=? AND legacy_key=? AND run_id=? AND state=? AND ${activeAccountGuard()}`, runId, now, MIGRATION_NAME, account.accountId, key, String(before.run_id), String(before.state))] : []
    ]);
    await boundAccount(db, identity2, account);
    const acquired = await readMigrationLedger(db, account.accountId);
    if (!acquired || acquired.run_id !== runId || acquired.state !== "preparing" || acquired.legacy_key !== key) throw new SaasError(409, "MIGRATION_BUSY", "Outra migra\xE7\xE3o controla a conta.");
    await stage(options, "fenced", account);
    await boundAccount(db, identity2, account);
    const source = await dataManifest(db, "legacy", identity2.subject);
    if (source.hash !== confirmation.manifestHash) throw new SaasError(409, "MIGRATION_MANIFEST_CHANGED", "A origem mudou desde a confirma\xE7\xE3o. Execute o preflight novamente.");
    const coverage = await statement(db, `${SHADOW_SCOPE} SELECT CASE WHEN ${receiptCoverageSql(true)} THEN 1 ELSE 0 END AS valid`, account.accountId, identity2.subject, key).first();
    if (coverage?.valid !== 1) throw new SaasError(409, "MIGRATION_DIVERGED", "Os recibos anteriores n\xE3o correspondem \xE0 origem.");
    if (!before) {
      const occupied = await statement(db, "SELECT 1 FROM account_current WHERE account_id=?", account.accountId).first();
      if (occupied) throw new SaasError(409, "MIGRATION_TARGET_OCCUPIED", "O destino j\xE1 possui dados.");
    }
    const condition = transitionGuard(), guards = [MIGRATION_NAME, account.accountId, runId, generation(acquired)];
    const copied = await db.batch([
      ...["current", "history"].map((kind) => statement(db, `DELETE FROM account_${kind} WHERE account_id=? AND ${condition}`, account.accountId, ...guards)),
      statement(db, `INSERT INTO account_mutations(account_id,mutation_id,request_hash,revision,updated_at,hash_version)
        SELECT ?,c.mutation_id,c.request_hash,c.revision,c.updated_at,'legacy-user-v1' FROM cloud_mutations c WHERE c.user_id=? AND ${condition}
        AND NOT EXISTS(SELECT 1 FROM account_mutations m WHERE m.account_id=? AND m.mutation_id=c.mutation_id)`, account.accountId, identity2.subject, ...guards, account.accountId),
      statement(db, `INSERT INTO account_current(account_id,revision,snapshot,updated_at,mutation_id,request_hash)
        SELECT ?,c.revision,c.snapshot,c.updated_at,c.mutation_id,m.request_hash FROM cloud_current c JOIN account_mutations m ON m.account_id=? AND m.mutation_id=c.mutation_id WHERE c.user_id=? AND ${condition}`, account.accountId, account.accountId, identity2.subject, ...guards),
      statement(db, `INSERT INTO account_history(account_id,revision,snapshot,updated_at,reason)
        SELECT ?,revision,snapshot,updated_at,reason FROM cloud_history WHERE user_id=? AND ${condition}`, account.accountId, identity2.subject, ...guards),
      statement(db, `UPDATE migration_ledger SET manifest=NULL,source_hash=NULL,target_hash=NULL,shadow_state='unverified',updated_at=? WHERE migration_name=? AND account_id=? AND run_id=? AND data_generation=? AND state='preparing' AND ${activeAccountGuard()}`, now, ...guards)
    ]);
    if (copied.some((row) => !row.success)) throw new SaasError(503, "MIGRATION_COPY_FAILED", "A c\xF3pia n\xE3o foi confirmada.");
    await stage(options, "copied", account);
    await boundAccount(db, identity2, account);
    const sourceAgain = await dataManifest(db, "legacy", identity2.subject);
    if (sourceAgain.hash !== source.hash) throw new SaasError(409, "MIGRATION_DIVERGED", "A origem mudou durante a c\xF3pia.");
    const proof = await migrationProof(db, identity2, account, generation(acquired));
    await publishProof(db, identity2, account, acquired, proof, "preparing", "verified", now);
    await stage(options, "verified", account);
    return { verified: true, accountId: account.accountId, manifest: proof };
  });
}
async function verifyMigration(db, identity2, account, observability = {}) {
  return observeOperation(observability, { event: "migration", stage: "verify" }, accountIds(account), async () => {
    await boundAccount(db, identity2, account);
    const ledger = await readMigrationLedger(db, account.accountId);
    if (!ledger || ledger.state !== "verified" || ledger.legacy_key !== legacyKey(identity2)) throw new SaasError(409, "MIGRATION_NOT_VERIFIED", "A transi\xE7\xE3o ainda n\xE3o foi conclu\xEDda.");
    const proof = await migrationProof(db, identity2, account, generation(ledger));
    await validatePersisted(db, identity2, account, ledger, proof);
    await publishProof(db, identity2, account, ledger, proof, "verified", "verified", (/* @__PURE__ */ new Date()).toISOString());
    return { verified: true, accountId: account.accountId, manifest: proof };
  });
}
async function rollbackMigration(db, identity2, account, audit, options = {}) {
  return observeOperation(options.observability, { event: "migration", stage: "rollback" }, accountIds(account), async () => {
    await boundAccount(db, identity2, account);
    if (!audit || !/^[a-zA-Z0-9_.:-]{1,80}$/.test(audit.operator) || !/^[A-Z0-9_]{1,80}$/.test(audit.reason) || !UUID.test(audit.correlationId)) throw new SaasError(400, "ROLLBACK_AUDIT_REQUIRED", "Informe operador t\xE9cnico, motivo codificado e correlation ID.");
    const before = await readMigrationLedger(db, account.accountId);
    if (before && before.legacy_key !== legacyKey(identity2)) throw new SaasError(503, "MIGRATION_BINDING_INVALID", "A autoridade da conta n\xE3o p\xF4de ser validada.");
    if (before?.state === "rolled_back") {
      const proof2 = await migrationProof(db, identity2, account, generation(before));
      await validatePersisted(db, identity2, account, before, proof2);
      return { rolledBack: true, accountId: account.accountId };
    }
    if (!before || before.state !== "verified" && !(before.state === "rolling_back" && options.resume)) throw new SaasError(409, "ROLLBACK_BLOCKED", "A conta n\xE3o permite rollback neste estado.");
    const beforeGeneration = generation(before);
    if (before.state === "verified") {
      const preflight = await migrationProof(db, identity2, account, beforeGeneration);
      await validatePersisted(db, identity2, account, before, preflight);
    }
    const runId = crypto.randomUUID(), now = options.now ?? (/* @__PURE__ */ new Date()).toISOString();
    const fenced = await db.batch([statement(
      db,
      `UPDATE migration_ledger SET state='rolling_back',run_id=?,updated_at=?,rollback_audit=?
      WHERE migration_name=? AND account_id=? AND legacy_key=? AND run_id=? AND data_generation=? AND state=? AND ${activeAccountGuard()}
      AND EXISTS(SELECT 1 FROM auth_identities i WHERE i.id=? AND i.account_id=migration_ledger.account_id AND i.provider=? AND i.subject=?) RETURNING run_id`,
      runId,
      now,
      canonicalJson(audit),
      MIGRATION_NAME,
      account.accountId,
      legacyKey(identity2),
      String(before.run_id),
      beforeGeneration,
      String(before.state),
      account.identityId,
      identity2.provider,
      identity2.subject
    )]);
    if (fenced.some((row) => !row.success)) throw new SaasError(503, "STORAGE_UNAVAILABLE", "O armazenamento n\xE3o confirmou a transi\xE7\xE3o.");
    if (fenced[0]?.results?.length !== 1 || fenced[0].results[0].run_id !== runId) throw new SaasError(409, "MIGRATION_BUSY", "Outra transi\xE7\xE3o controla a conta.");
    await boundAccount(db, identity2, account);
    const acquired = await readMigrationLedger(db, account.accountId);
    if (!acquired || acquired.run_id !== runId || acquired.state !== "rolling_back" || acquired.legacy_key !== legacyKey(identity2) || generation(acquired) !== beforeGeneration) throw new SaasError(409, "MIGRATION_BUSY", "Outra transi\xE7\xE3o controla a conta.");
    await stage(options, "rollback-fenced", account);
    await boundAccount(db, identity2, account);
    const proof = await migrationProof(db, identity2, account, generation(acquired));
    await validatePersisted(db, identity2, account, acquired, proof);
    await publishProof(db, identity2, account, acquired, proof, "rolling_back", "rolled_back", now);
    return { rolledBack: true, accountId: account.accountId };
  });
}
async function ensureEmptyAuthority(db, identity2, account) {
  await boundAccount(db, identity2, account);
  const before = await readMigrationLedger(db, account.accountId);
  if (before) {
    if (before.legacy_key !== legacyKey(identity2)) throw new SaasError(503, "MIGRATION_BINDING_INVALID", "A autoridade da conta n\xE3o p\xF4de ser validada.");
    if (before.state === "verified") return;
    if (before.state === "preparing" || before.state === "rolling_back") throw new SaasError(503, "MIGRATION_BUSY", "A transi\xE7\xE3o da conta est\xE1 em andamento. Preserve sua c\xF3pia local.");
    throw new SaasError(409, "MIGRATION_CONFIRMATION_REQUIRED", "Confirme a migra\xE7\xE3o ou a retomada da conta antes de continuar.");
  }
  const manifest = await emptyManifest();
  const runId = crypto.randomUUID(), now = (/* @__PURE__ */ new Date()).toISOString();
  const emptyGuard = `NOT EXISTS (SELECT 1 FROM cloud_current WHERE user_id=?)
    AND NOT EXISTS (SELECT 1 FROM cloud_history WHERE user_id=?)
    AND NOT EXISTS (SELECT 1 FROM cloud_mutations WHERE user_id=?)
    AND NOT EXISTS (SELECT 1 FROM account_current WHERE account_id=?)
    AND NOT EXISTS (SELECT 1 FROM account_history WHERE account_id=?)
    AND NOT EXISTS (SELECT 1 FROM account_mutations WHERE account_id=?)`;
  const guards = [identity2.subject, identity2.subject, identity2.subject, account.accountId, account.accountId, account.accountId];
  await db.batch([
    statement(
      db,
      `INSERT INTO migration_ledger (migration_name,legacy_key,account_id,state,run_id,manifest,source_hash,target_hash,updated_at,shadow_state)
      SELECT ?,?,?,'preparing',?,?,?,?,?,'consistent' WHERE ${emptyGuard} AND EXISTS (SELECT 1 FROM accounts WHERE id=? AND status='active') ON CONFLICT DO NOTHING`,
      MIGRATION_NAME,
      legacyKey(identity2),
      account.accountId,
      runId,
      canonicalJson(manifest),
      manifest.hash,
      manifest.hash,
      now,
      ...guards,
      account.accountId
    ),
    statement(
      db,
      `UPDATE migration_ledger SET state='verified' WHERE migration_name=? AND account_id=? AND run_id=? AND state='preparing' AND ${emptyGuard} AND ${activeAccountGuard()}`,
      MIGRATION_NAME,
      account.accountId,
      runId,
      ...guards
    )
  ]);
  await boundAccount(db, identity2, account);
  const completed = await readMigrationLedger(db, account.accountId);
  if (!completed || completed.state !== "verified" || completed.legacy_key !== legacyKey(identity2)) throw new SaasError(409, "MIGRATION_CONFIRMATION_REQUIRED", "A conta possui dados ou uma transi\xE7\xE3o pendente. Confirme a migra\xE7\xE3o antes de continuar.");
}
var MAX_BYTES2, HASH, REASONS;
var init_migration = __esm({
  "server/saas/migration.ts"() {
    "use strict";
    init_shadow();
    init_observability();
    init_core();
    init_identity();
    init_types();
    init_storage();
    MAX_BYTES2 = 1024 * 1024;
    HASH = /^[a-f\d]{64}$/;
    REASONS = ["save", "migration", "import", "restore"];
  }
});

// tests/helpers/saas-hosted-h6-companion.worker.ts
import { WorkerEntrypoint, RpcTarget } from "cloudflare:workers";
import { createHash as createHash3 } from "node:crypto";

// server/saas/api.ts
init_migration();
init_identity();

// server/saas/flags.ts
init_types();
function readSaasFlags(env = {}) {
  const read = (name) => {
    const value = env[name];
    if (value === void 0 || value === "false" || value === false) return false;
    if (value === "true" || value === true) return true;
    throw new SaasError(503, "FLAGS_INVALID", "A configura\xE7\xE3o da funda\xE7\xE3o est\xE1 indispon\xEDvel. Preserve sua c\xF3pia local.");
  };
  const flags = { readEnabled: read("FOLEGO_SAAS_V2_READ_ENABLED"), writeEnabled: read("FOLEGO_SAAS_V2_WRITE_ENABLED"), shadowWriteEnabled: read("FOLEGO_SAAS_V2_SHADOW_WRITE_ENABLED") };
  if (flags.writeEnabled && !flags.readEnabled || flags.shadowWriteEnabled && !flags.writeEnabled) {
    throw new SaasError(503, "FLAGS_INVALID", "A configura\xE7\xE3o da funda\xE7\xE3o est\xE1 indispon\xEDvel. Preserve sua c\xF3pia local.");
  }
  return flags;
}

// server/saas/finance.ts
init_shadow();
init_observability();
init_core();
init_storage();
init_types();
var SNAPSHOT_MAX_BYTES = 1024 * 1024;
var HISTORY_LIMIT = 50;
var AUTHORITY = `EXISTS (SELECT 1 FROM migration_ledger l JOIN accounts a ON a.id = l.account_id
  WHERE l.migration_name = ? AND l.account_id = ? AND l.state = 'verified' AND a.status = 'active')`;
var unavailable = () => new SaasError(503, "STORAGE_UNAVAILABLE", "A opera\xE7\xE3o est\xE1 indispon\xEDvel. Preserve sua c\xF3pia local.");
function parseRevision(value, positive = false) {
  if (!Number.isSafeInteger(value) || value < (positive ? 1 : 0) || value >= Number.MAX_SAFE_INTEGER) throw new SaasError(400, "INVALID_REVISION", "Informe uma revis\xE3o v\xE1lida.");
  return value;
}
function scopeId(scope) {
  if (!scope.account || scope.account.status !== "active" || !UUID.test(scope.account.accountId)) throw unavailable();
  return scope.account.accountId;
}
function parseStoredSnapshot(value) {
  try {
    if (typeof value !== "string" || new TextEncoder().encode(value).byteLength > SNAPSHOT_MAX_BYTES) throw new Error("size");
    return validateState(JSON.parse(value));
  } catch {
    throw unavailable();
  }
}
function snapshotResult(accountId, row) {
  if (!row || row.revision === null) return { accountId, revision: 0, snapshot: null, updatedAt: null };
  try {
    return { accountId, revision: parseRevision(row.revision, true), snapshot: parseStoredSnapshot(row.snapshot), updatedAt: String(row.updated_at) };
  } catch {
    throw unavailable();
  }
}
async function requireAuthority(scope) {
  const accountId = scopeId(scope);
  if (!await statement(scope.db, `SELECT 1 AS valid WHERE ${AUTHORITY}`, MIGRATION_NAME, accountId).first()) throw unavailable();
}
async function readFinanceSnapshot(scope) {
  const accountId = scopeId(scope);
  const row = await statement(scope.db, `SELECT c.revision, c.snapshot, c.updated_at FROM accounts a
    JOIN migration_ledger l ON l.account_id = a.id AND l.migration_name = ? AND l.state = 'verified'
    LEFT JOIN account_current c ON c.account_id = a.id WHERE a.id = ? AND a.status = 'active'`, MIGRATION_NAME, accountId).first();
  if (!row) throw unavailable();
  return snapshotResult(accountId, row);
}
async function readFinanceHistory(scope) {
  const accountId = scopeId(scope), fields = ["transactions", "debts", "goals", "connections"];
  const arrayTypes = fields.map((field) => `json_type(snapshot, '$.${field}') = 'array'`).join(" AND ");
  const counts = fields.map((field) => `CASE WHEN json_valid(snapshot) THEN json_array_length(snapshot, '$.${field}') END AS ${field}`).join(", ");
  const result = await scope.db.batch([
    statement(scope.db, `SELECT 1 AS valid WHERE ${AUTHORITY}`, MIGRATION_NAME, accountId),
    statement(scope.db, `SELECT revision, updated_at, reason,
      CASE WHEN json_valid(snapshot) THEN (json_extract(snapshot, '$.version') = 1 AND ${arrayTypes}) ELSE 0 END AS valid,
      ${counts} FROM account_history WHERE account_id = ? AND ${AUTHORITY} ORDER BY revision DESC LIMIT ${HISTORY_LIMIT}`, accountId, MIGRATION_NAME, accountId)
  ]);
  if (result.some((item) => !item.success) || !result[0]?.results?.length) throw unavailable();
  return { history: (result[1]?.results ?? []).map((row) => {
    if (row.valid !== 1 || !["save", "migration", "import", "restore"].includes(String(row.reason)) || fields.some((field) => !Number.isSafeInteger(row[field]) || row[field] < 0 || row[field] > 1e5)) throw unavailable();
    return {
      revision: parseRevision(row.revision, true),
      updatedAt: String(row.updated_at),
      reason: String(row.reason),
      counts: { transactions: row.transactions, debts: row.debts, goals: row.goals, connections: row.connections }
    };
  }) };
}
function mutationFields(scope, body, allowed) {
  if (Object.keys(body).some((key) => !allowed.includes(key))) throw new SaasError(400, "INVALID_FIELDS", "A requisi\xE7\xE3o cont\xE9m campos n\xE3o permitidos.");
  if (typeof body.mutationId !== "string" || !UUID.test(body.mutationId) || typeof body.expectedAccountId !== "string" || !UUID.test(body.expectedAccountId)) throw new SaasError(400, "INVALID_UUID", "Informe identificadores UUID v\xE1lidos.");
  if (body.expectedAccountId !== scopeId(scope)) throw new SaasError(409, "ACCOUNT_CHANGED", "A conta autenticada mudou. Preserve sua c\xF3pia local.");
  return { baseRevision: parseRevision(body.baseRevision), mutationId: body.mutationId };
}
async function legacyHash(data) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(data)));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function operationHash(scope, receipt, operation) {
  const version = receipt?.hash_version ?? scope.protocol ?? "account-v1";
  const legacy = () => legacyHash({
    kind: operation.kind,
    expectedUserId: scope.identity.subject,
    baseRevision: operation.baseRevision,
    ...operation.kind === "save" ? { snapshot: operation.snapshot, reason: operation.reason } : { restoreRevision: operation.restoreRevision }
  });
  if (version === "account-v1" && scope.protocol === "legacy-user-v1" && receipt) {
    const sidecar = await statement(scope.db, `SELECT p.* FROM account_mutation_protocols p JOIN account_mutations m
      ON m.account_id=p.account_id AND m.mutation_id=p.mutation_id WHERE p.account_id=? AND p.mutation_id=?
      AND p.mapping_version='account-legacy-v1' AND p.legacy_key=? AND p.account_request_hash=m.request_hash
      AND p.revision=m.revision AND p.updated_at=m.updated_at AND m.hash_version='account-v1'`, scopeId(scope), String(receipt.mutation_id), shadowLegacyKey(scope.identity)).first();
    if (!sidecar) throw new SaasError(409, "IDEMPOTENCY_CONFLICT", "O replay deste protocolo n\xE3o foi comprovado.");
    return { version, hash: await legacy(), expectedHash: String(sidecar.legacy_request_hash), legacyProjection: String(sidecar.legacy_request_hash) };
  }
  if (version === "account-v1") return { version, hash: await canonicalHash({ namespace: "account-v1", expectedAccountId: scopeId(scope), ...operation }), expectedHash: receipt?.request_hash, legacyProjection: scope.shadowWriteEnabled ? await legacy() : "" };
  if (version !== "legacy-user-v1" || scope.identity.provider !== "chatgpt-sites") throw unavailable();
  const hash = await legacy();
  return { version, hash, expectedHash: receipt?.request_hash, legacyProjection: hash };
}
async function findReceipt(scope, mutationId) {
  return statement(scope.db, `SELECT * FROM account_mutations WHERE account_id = ? AND mutation_id = ? AND ${AUTHORITY}`, scopeId(scope), mutationId, MIGRATION_NAME, scopeId(scope)).first();
}
async function acceptedResult(scope, receipt, hash, expectedHash = receipt.request_hash) {
  if (expectedHash !== hash) throw new SaasError(409, "IDEMPOTENCY_CONFLICT", "Este identificador de opera\xE7\xE3o j\xE1 foi usado com outros dados.");
  const accepted = await statement(scope.db, `SELECT * FROM account_history WHERE account_id = ? AND revision = ? AND ${AUTHORITY}`, scopeId(scope), parseRevision(receipt.revision, true), MIGRATION_NAME, scopeId(scope)).first();
  await requireAuthority(scope);
  if (!accepted) throw new SaasError(409, "MUTATION_RESULT_PRUNED", "A opera\xE7\xE3o foi aceita, mas sua vers\xE3o saiu do hist\xF3rico. Atualize os dados da nuvem.");
  return snapshotResult(scopeId(scope), accepted);
}
async function writeSnapshot(scope, baseRevision, mutationId, hash, hashVersion, legacyProjection, state, reason, operation) {
  const accountId = scopeId(scope), now = scope.now ?? (/* @__PURE__ */ new Date()).toISOString(), json = JSON.stringify(state), nextRevision = baseRevision + 1;
  const values = [accountId, scope.identity.subject, shadowLegacyKey(scope.identity), mutationId, hash, nextRevision, now, baseRevision, hashVersion, legacyProjection, scope.account.identityId, scope.identity.provider, json, reason];
  const v = (key) => `(SELECT ${key} FROM v)`;
  const q = (sql) => statement(scope.db, `WITH v AS (SELECT ? AS account_id,? AS user_id,? AS legacy_key,? AS mutation_id,? AS hash,? AS revision,? AS updated_at,? AS base,? AS hash_version,? AS legacy_hash,? AS identity_id,? AS provider,? AS snapshot,? AS reason) ${sql}`, ...values);
  const guard = `EXISTS (SELECT 1 FROM migration_ledger l JOIN accounts a ON a.id=l.account_id AND a.status='active'
    JOIN auth_identities i ON i.account_id=a.id WHERE l.migration_name='${MIGRATION_NAME}' AND l.account_id=${v("account_id")}
    AND l.state='verified' AND l.legacy_key=${v("legacy_key")} AND i.id=${v("identity_id")} AND i.provider=${v("provider")} AND i.subject=${v("user_id")})`;
  const noReceipt = `NOT EXISTS (SELECT 1 FROM account_mutations WHERE account_id=${v("account_id")} AND mutation_id=${v("mutation_id")})`;
  const accepted = `${guard} AND ${noReceipt} AND EXISTS (SELECT 1 FROM account_current c WHERE c.account_id=${v("account_id")} AND c.revision=${v("revision")} AND c.mutation_id=${v("mutation_id")} AND c.request_hash=${v("hash")} AND c.updated_at=${v("updated_at")})`;
  const batch = [];
  if (scope.shadowWriteEnabled) batch.push(shadowAssertion(scope.db, accountId, scope.identity, "NOT EXISTS (SELECT 1 FROM account_mutations WHERE account_id=? AND mutation_id=?)", [accountId, mutationId]));
  batch.push(
    q(`INSERT INTO account_current(account_id,revision,snapshot,updated_at,mutation_id,request_hash)
      SELECT ${v("account_id")},1,${v("snapshot")},${v("updated_at")},${v("mutation_id")},${v("hash")}
      WHERE ${v("base")}=0 AND ${guard} AND ${noReceipt} AND NOT EXISTS(SELECT 1 FROM account_current WHERE account_id=${v("account_id")})`),
    q(`UPDATE account_current SET revision=revision+1,snapshot=${v("snapshot")},updated_at=${v("updated_at")},mutation_id=${v("mutation_id")},request_hash=${v("hash")}
      WHERE account_id=${v("account_id")} AND revision=${v("base")} AND ${guard} AND ${noReceipt}`),
    q(`UPDATE migration_ledger SET data_generation=data_generation+1,shadow_state='unverified',manifest=NULL,source_hash=NULL,target_hash=NULL,updated_at=${v("updated_at")}
      WHERE migration_name='${MIGRATION_NAME}' AND account_id=${v("account_id")} AND ${accepted}`),
    q(`INSERT INTO account_history(account_id,revision,snapshot,updated_at,reason) SELECT account_id,revision,snapshot,updated_at,${v("reason")} FROM account_current WHERE account_id=${v("account_id")} AND ${accepted}`)
  );
  if (scope.shadowWriteEnabled) batch.push(
    q(`INSERT INTO cloud_current(user_id,revision,snapshot,updated_at,mutation_id,request_hash)
      SELECT ${v("user_id")},c.revision,c.snapshot,c.updated_at,c.mutation_id,${v("legacy_hash")} FROM account_current c
      WHERE c.account_id=${v("account_id")} AND ${v("base")}=0 AND ${accepted} AND NOT EXISTS(SELECT 1 FROM cloud_current WHERE user_id=${v("user_id")})`),
    q(`UPDATE cloud_current SET revision=${v("revision")},snapshot=(SELECT snapshot FROM account_current WHERE account_id=${v("account_id")}),updated_at=${v("updated_at")},mutation_id=${v("mutation_id")},request_hash=${v("legacy_hash")}
      WHERE user_id=${v("user_id")} AND revision=${v("base")} AND ${accepted}`),
    q(`INSERT INTO cloud_history(user_id,revision,snapshot,updated_at,reason) SELECT ${v("user_id")},h.revision,h.snapshot,h.updated_at,h.reason FROM account_history h
      JOIN account_current c ON c.account_id=h.account_id AND c.revision=h.revision WHERE c.account_id=${v("account_id")} AND ${accepted}`),
    q(`INSERT INTO cloud_mutations(user_id,mutation_id,request_hash,revision,updated_at) SELECT ${v("user_id")},${v("mutation_id")},${v("legacy_hash")},${v("revision")},${v("updated_at")} WHERE ${accepted}`),
    q(`DELETE FROM cloud_history WHERE user_id=${v("user_id")} AND revision NOT IN(SELECT revision FROM cloud_history WHERE user_id=${v("user_id")} ORDER BY revision DESC LIMIT 50) AND ${accepted}`)
  );
  batch.push(
    q(`DELETE FROM account_history WHERE account_id=${v("account_id")} AND revision NOT IN(SELECT revision FROM account_history WHERE account_id=${v("account_id")} ORDER BY revision DESC LIMIT 50) AND ${accepted}`),
    q(`SELECT CASE WHEN NOT(${accepted}) OR ((SELECT count(*) FROM account_history WHERE account_id=${v("account_id")})<=50 AND ${scope.shadowWriteEnabled ? `(SELECT count(*) FROM cloud_history WHERE user_id=${v("user_id")})<=50` : "1"}) THEN 1 ELSE json('saas-retention-failed') END AS valid`),
    q(`INSERT INTO account_mutations(account_id,mutation_id,request_hash,revision,updated_at,hash_version)
      SELECT ${v("account_id")},${v("mutation_id")},${v("hash")},${v("revision")},${v("updated_at")},${v("hash_version")} WHERE ${accepted}`)
  );
  if (scope.shadowWriteEnabled) batch.push(
    q(`INSERT INTO account_mutation_protocols(account_id,mutation_id,legacy_key,mapping_version,account_request_hash,legacy_request_hash,revision,updated_at)
      SELECT ${v("account_id")},${v("mutation_id")},${v("legacy_key")},'account-legacy-v1',${v("hash")},${v("legacy_hash")},${v("revision")},${v("updated_at")}
      WHERE changes()=1 AND ${v("hash_version")}='account-v1' AND ${guard}
      AND EXISTS(SELECT 1 FROM account_mutations WHERE account_id=${v("account_id")} AND mutation_id=${v("mutation_id")} AND request_hash=${v("hash")} AND revision=${v("revision")})`),
    shadowAssertion(scope.db, accountId, scope.identity)
  );
  batch.push(
    q(`SELECT CASE WHEN ${guard} THEN 1 ELSE json('saas-authority-lost') END AS valid`),
    q(`SELECT * FROM account_mutations WHERE account_id=${v("account_id")} AND mutation_id=${v("mutation_id")} AND ${guard}`),
    q(`SELECT * FROM account_history WHERE account_id=${v("account_id")} AND revision=(SELECT revision FROM account_mutations WHERE account_id=${v("account_id")} AND mutation_id=${v("mutation_id")}) AND ${guard}`),
    q(`SELECT 1 AS valid WHERE ${guard}`)
  );
  const run = async () => {
    let result;
    try {
      result = await scope.db.batch(batch);
    } catch {
      throw new SaasError(503, scope.shadowWriteEnabled ? "SHADOW_WRITE_FAILED" : "STORAGE_UNAVAILABLE", "A grava\xE7\xE3o n\xE3o foi confirmada. Preserve sua c\xF3pia local.");
    }
    if (result.some((row) => !row.success) || !result.at(-1)?.results?.length) throw unavailable();
    const receipt = result.at(-3)?.results?.[0], historical = result.at(-2)?.results?.[0];
    if (!receipt) throw new SaasError(409, "REVISION_CONFLICT", "Existe uma vers\xE3o mais recente.");
    const replay = await operationHash(scope, receipt, operation);
    if (replay.hash !== (replay.expectedHash ?? receipt.request_hash)) throw new SaasError(409, "IDEMPOTENCY_CONFLICT", "Este identificador de opera\xE7\xE3o j\xE1 foi usado com outros dados.");
    if (!historical) throw new SaasError(409, "MUTATION_RESULT_PRUNED", "A opera\xE7\xE3o foi aceita, mas sua vers\xE3o saiu do hist\xF3rico.");
    return snapshotResult(accountId, historical);
  };
  return scope.shadowWriteEnabled ? observeOperation(scope.observability, { event: "shadow", stage: "reconcile" }, { accountId, identityId: scope.account.identityId }, run) : run();
}
function saveFields(scope, body) {
  const { baseRevision, mutationId } = mutationFields(scope, body, ["expectedAccountId", "baseRevision", "mutationId", "snapshot", "reason"]);
  const reason = body.reason ?? "save";
  if (reason !== "save" && reason !== "migration" && reason !== "import") throw new SaasError(400, "INVALID_REASON", "O motivo de salvamento \xE9 inv\xE1lido.");
  let state;
  try {
    if (new TextEncoder().encode(JSON.stringify(body.snapshot)).byteLength > SNAPSHOT_MAX_BYTES) throw new SaasError(413, "PAYLOAD_TOO_LARGE", "O backup excede 1 MiB.");
    state = validateState(body.snapshot);
  } catch (error) {
    if (error instanceof SaasError) throw error;
    throw new SaasError(400, "INVALID_SNAPSHOT", "O backup financeiro \xE9 inv\xE1lido. Nenhum dado foi alterado.");
  }
  return { baseRevision, mutationId, reason, state };
}
function restoreFields(scope, body) {
  const { baseRevision, mutationId } = mutationFields(scope, body, ["expectedAccountId", "baseRevision", "mutationId", "restoreRevision"]);
  return { baseRevision, mutationId, restoreRevision: parseRevision(body.restoreRevision, true) };
}
function validateFinanceMutation(scope, body, kind) {
  if (kind === "restore") restoreFields(scope, body);
  else saveFields(scope, body);
}
async function saveFinanceSnapshot(scope, body) {
  const { baseRevision, mutationId, reason, state } = saveFields(scope, body);
  await requireAuthority(scope);
  const receipt = await findReceipt(scope, mutationId);
  const operation = { kind: "save", baseRevision, snapshot: body.snapshot, reason };
  const { hash, version, expectedHash, legacyProjection } = await operationHash(scope, receipt, operation);
  if (receipt) return acceptedResult(scope, receipt, hash, expectedHash);
  return writeSnapshot(scope, baseRevision, mutationId, hash, version, legacyProjection, state, reason, operation);
}
async function restoreFinanceSnapshot(scope, body) {
  const { baseRevision, mutationId, restoreRevision } = restoreFields(scope, body);
  await requireAuthority(scope);
  const receipt = await findReceipt(scope, mutationId);
  const operation = { kind: "restore", baseRevision, restoreRevision };
  const { hash, version, expectedHash, legacyProjection } = await operationHash(scope, receipt, operation);
  if (receipt) return acceptedResult(scope, receipt, hash, expectedHash);
  const historical = await statement(scope.db, `SELECT * FROM account_history WHERE account_id = ? AND revision = ? AND ${AUTHORITY}`, scopeId(scope), restoreRevision, MIGRATION_NAME, scopeId(scope)).first();
  if (!historical) {
    await requireAuthority(scope);
    throw new SaasError(404, "HISTORY_NOT_FOUND", "Esta vers\xE3o n\xE3o est\xE1 dispon\xEDvel no hist\xF3rico.");
  }
  return writeSnapshot(scope, baseRevision, mutationId, hash, version, legacyProjection, parseStoredSnapshot(historical.snapshot), "restore", operation);
}

// server/saas/rate-limit.ts
init_types();
init_storage();
async function enforceRateLimit(limiter, input) {
  if (!limiter) throw new SaasError(503, "RATE_LIMIT_UNAVAILABLE", "O controle de acesso est\xE1 indispon\xEDvel.");
  let result;
  try {
    result = await limiter.consume(input);
  } catch {
    throw new SaasError(503, "RATE_LIMIT_UNAVAILABLE", "O controle de acesso est\xE1 indispon\xEDvel.");
  }
  if (!result || typeof result.allowed !== "boolean") throw new SaasError(503, "RATE_LIMIT_UNAVAILABLE", "O controle de acesso est\xE1 indispon\xEDvel.");
  if (!result.allowed) {
    if (!Number.isSafeInteger(result.retryAfterSeconds) || result.retryAfterSeconds < 1) throw new SaasError(503, "RATE_LIMIT_UNAVAILABLE", "O controle de acesso est\xE1 indispon\xEDvel.");
    throw new RateLimitError(result.retryAfterSeconds);
  }
}
var RateLimitError = class extends SaasError {
  retryAfterSeconds;
  constructor(retryAfterSeconds) {
    super(429, "RATE_LIMITED", "Aguarde antes de tentar novamente.");
    this.retryAfterSeconds = retryAfterSeconds;
  }
};

// server/saas/api.ts
init_observability();
init_types();
var ROUTES2 = {
  "/api/v1/account": { name: "account", methods: ["GET"], category: "read" },
  "/api/v1/finance/snapshot": { name: "snapshot", methods: ["GET", "PUT"], category: "read" },
  "/api/v1/finance/history": { name: "history", methods: ["GET"], category: "read" },
  "/api/v1/finance/restore": { name: "restore", methods: ["POST"], category: "restore" },
  "/api/v1/health": { name: "health", methods: ["GET"], category: "health" }
};
var OWNERSHIP_HEADER = /^(?:x-)?(?:account[-_]?id|expected[-_]?account[-_]?id|user[-_]?id)$/i;
async function readSaasBody(request) {
  if (request.headers.get("X-Finance-App") !== "1") throw new SaasError(403, "CSRF_INVALID", "A requisi\xE7\xE3o precisa ser enviada pelo F\xF4lego.");
  const origin = request.headers.get("Origin");
  if (origin !== new URL(request.url).origin || request.headers.get("Sec-Fetch-Site") === "cross-site") throw new SaasError(403, "ORIGIN_FORBIDDEN", "A origem da requisi\xE7\xE3o n\xE3o \xE9 autorizada.");
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("Content-Type") ?? "")) throw new SaasError(415, "CONTENT_TYPE_INVALID", "Envie a opera\xE7\xE3o em formato JSON.");
  const length = request.headers.get("Content-Length");
  if (length !== null && (!/^\d+$/.test(length) || !Number.isSafeInteger(Number(length)))) throw new SaasError(400, "INVALID_LENGTH", "O tamanho informado \xE9 inv\xE1lido.");
  if (length !== null && Number(length) > SNAPSHOT_MAX_BYTES) throw new SaasError(413, "PAYLOAD_TOO_LARGE", "O backup excede o limite de 1 MiB.");
  if (!request.body) throw new SaasError(400, "INVALID_BODY", "A opera\xE7\xE3o est\xE1 vazia.");
  const reader = request.body.getReader(), chunks = [];
  let size = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > SNAPSHOT_MAX_BYTES) {
        await reader.cancel();
        throw new SaasError(413, "PAYLOAD_TOO_LARGE", "O backup excede o limite de 1 MiB.");
      }
      chunks.push(part.value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes2 = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes2.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    const body = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes2));
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("body");
    return body;
  } catch {
    throw new SaasError(400, "INVALID_BODY", "Os dados enviados s\xE3o inv\xE1lidos.");
  }
}
async function handleSaasRequest(request, context) {
  const started = context.clock?.() ?? Date.now(), id = correlationId(request), route = ROUTES2[new URL(request.url).pathname];
  let code;
  const observation = { ...context.observability, correlationId: id };
  let ids = {};
  const respond = async (status, data, extra = {}) => {
    emitApiEvent(context.telemetry, {
      correlationId: id,
      route: route?.name ?? "unknown",
      status,
      durationMs: (context.clock?.() ?? Date.now()) - started,
      ...code ? { code } : {},
      version: "saas-01"
    });
    await emitObservation(observation, { event: "http", stage: "http", outcome: status >= 400 ? "failed" : "completed", route: route?.name ?? "unknown", status, durationMs: (context.clock?.() ?? Date.now()) - started, ...code ? { code } : {} }, ids);
    return Response.json(data, { status, headers: {
      "Cache-Control": "private, no-store",
      "Vary": "Cookie",
      "X-Correlation-Id": id,
      "X-Content-Type-Options": "nosniff",
      ...extra
    } });
  };
  try {
    if (!route) throw new SaasError(404, "RESOURCE_NOT_FOUND", "O recurso n\xE3o est\xE1 dispon\xEDvel.");
    if (!route.methods.includes(request.method)) {
      code = "METHOD_NOT_ALLOWED";
      return respond(405, { error: { code, message: "Opera\xE7\xE3o n\xE3o permitida.", correlationId: id } }, { Allow: route.methods.join(", ") });
    }
    if (new URL(request.url).search || [...request.headers.keys()].some((key) => OWNERSHIP_HEADER.test(key))) throw new SaasError(400, "OWNERSHIP_SELECTOR_FORBIDDEN", "A requisi\xE7\xE3o cont\xE9m campos n\xE3o permitidos.");
    const configuration = context.configuration?.();
    const supplied = configuration?.flags ?? context.flags;
    const flags = readSaasFlags(supplied ? { FOLEGO_SAAS_V2_READ_ENABLED: supplied.readEnabled, FOLEGO_SAAS_V2_WRITE_ENABLED: supplied.writeEnabled, FOLEGO_SAAS_V2_SHADOW_WRITE_ENABLED: supplied.shadowWriteEnabled } : {});
    const limiter = configuration?.limiter ?? context.limiter;
    await enforceRateLimit(limiter, { category: route.name === "health" ? "health" : "admission", nowMs: context.clock?.() ?? Date.now() });
    if (route.name !== "health" && context.trustedIp) {
      await enforceRateLimit(limiter, { category: "auth", trustedIp: context.trustedIp, nowMs: context.clock?.() ?? Date.now() });
    }
    if (!flags.readEnabled) throw new SaasError(503, "SAAS_DISABLED", "A funda\xE7\xE3o est\xE1 indispon\xEDvel. Preserve sua c\xF3pia local.");
    if (!context.db) throw new SaasError(503, "STORAGE_UNAVAILABLE", "A nuvem est\xE1 indispon\xEDvel. Preserve sua c\xF3pia local.");
    if (route.name === "health") {
      const found = await context.db.prepare(`SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name IN
        ('accounts','auth_identities','account_current','account_history','account_mutations','migration_ledger','rate_limit_buckets','account_mutation_protocols')`).first();
      if (found?.n !== 8) throw new SaasError(503, "STORAGE_UNAVAILABLE", "A funda\xE7\xE3o est\xE1 indispon\xEDvel.");
      return respond(200, { ready: true });
    }
    if (!context.identityProvider) throw new SaasError(503, "IDENTITY_UNAVAILABLE", "A identidade est\xE1 indispon\xEDvel.");
    let identity2;
    try {
      identity2 = await context.identityProvider.verify(request);
    } catch {
      throw new SaasError(503, "IDENTITY_UNAVAILABLE", "A identidade est\xE1 indispon\xEDvel. Preserve sua c\xF3pia local.");
    }
    const verified = validateIdentity(identity2);
    await enforceRateLimit(limiter, {
      category: "auth",
      provider: verified.provider,
      subject: verified.subject,
      nowMs: context.clock?.() ?? Date.now()
    });
    const account = await resolveAccount(context.db, verified, { allowProvision: context.allowProvision === true, now: context.now?.(), observability: observation });
    ids = { accountId: account.accountId, identityId: account.identityId };
    const category = route.name === "restore" ? "restore" : request.method === "PUT" ? "mutation" : "read";
    await enforceRateLimit(limiter, {
      category,
      trustedIp: context.trustedIp,
      provider: verified.provider,
      subject: verified.subject,
      accountId: account.accountId,
      nowMs: context.clock?.() ?? Date.now()
    });
    if (route.name === "account") return respond(200, {
      accountId: account.accountId,
      status: account.status,
      locale: account.locale,
      currency: account.currency,
      timezone: account.timezone,
      identity: { provider: account.provider, emailVerified: account.emailVerified }
    });
    if (request.method !== "GET" && !flags.writeEnabled) throw new SaasError(503, "SAAS_WRITE_DISABLED", "A escrita est\xE1 indispon\xEDvel. Preserve sua c\xF3pia local.");
    const scope = { db: context.db, identity: verified, account, now: context.now?.(), protocol: context.protocol, shadowWriteEnabled: flags.shadowWriteEnabled, observability: observation };
    const body = request.method === "GET" ? void 0 : await readSaasBody(request);
    if (body) validateFinanceMutation(scope, body, route.name === "restore" ? "restore" : "save");
    await ensureEmptyAuthority(context.db, verified, account);
    if (!body) return respond(200, route.name === "history" ? await readFinanceHistory(scope) : await readFinanceSnapshot(scope));
    return respond(200, route.name === "restore" ? await restoreFinanceSnapshot(scope, body) : await saveFinanceSnapshot(scope, body));
  } catch (error) {
    const known = error instanceof SaasError ? error : new SaasError(503, "STORAGE_UNAVAILABLE", "A nuvem n\xE3o concluiu a opera\xE7\xE3o. Preserve sua c\xF3pia local.");
    code = known.code;
    return respond(known.status, { error: { code, message: known.message, correlationId: id } }, error instanceof RateLimitError ? { "Retry-After": String(error.retryAfterSeconds) } : {});
  }
}
async function handleLegacySaasRequest(request, context, userId) {
  const { findAccount: findAccount2 } = await Promise.resolve().then(() => (init_identity(), identity_exports));
  const { migrationAuthority: migrationAuthority2 } = await Promise.resolve().then(() => (init_migration(), migration_exports));
  const id = correlationId(request);
  const legacyResponse = (status, data, extra = {}) => Response.json(data, { status, headers: {
    "Cache-Control": "no-store",
    "Vary": "Cookie",
    "X-Correlation-Id": id,
    "X-Content-Type-Options": "nosniff",
    ...extra
  } });
  try {
    if (!context.db) return null;
    const account = await findAccount2(context.db, { provider: "chatgpt-sites", subject: userId });
    if (!account) return null;
    const ownRevision = async () => {
      const row = await context.db.prepare("SELECT revision FROM account_current WHERE account_id = ?").bind(account.accountId).first();
      return row && Number.isSafeInteger(row.revision) && row.revision > 0 ? row.revision : 0;
    };
    const authority = await migrationAuthority2(context.db, account.accountId, userId);
    if (authority === "legacy") return null;
    if (authority === "blocked") throw new SaasError(503, "MIGRATION_BUSY", "A transi\xE7\xE3o da conta est\xE1 em andamento. Preserve sua c\xF3pia local.");
    const configuration = context.configuration?.();
    const flags = configuration?.flags ?? context.flags;
    if (!flags?.readEnabled) throw new SaasError(503, "SAAS_DISABLED", "A conta precisa de reconcilia\xE7\xE3o antes de retornar ao legado.");
    const original = new URL(request.url), url = new URL(request.url);
    url.pathname = original.pathname.replace("/api/cloud/", "/api/v1/finance/");
    let body;
    if (request.method === "PUT" || request.method === "POST") {
      body = await readSaasBody(request);
      const allowed = request.method === "PUT" ? ["expectedUserId", "baseRevision", "mutationId", "snapshot", "reason"] : ["expectedUserId", "baseRevision", "mutationId", "restoreRevision"];
      if (Object.keys(body).some((key) => !allowed.includes(key))) throw new SaasError(400, "INVALID_FIELDS", "A requisi\xE7\xE3o cont\xE9m campos n\xE3o permitidos.");
      if (typeof body.expectedUserId !== "string" || !body.expectedUserId.trim() || body.expectedUserId.length > 256) throw new SaasError(400, "INVALID_IDENTITY_PRECONDITION", "Confirme a conta associada \xE0 vers\xE3o carregada.");
      if (body.expectedUserId !== userId) return legacyResponse(409, { message: "A conta autenticada mudou. Preserve sua c\xF3pia local.", revision: await ownRevision() });
      delete body.expectedUserId;
      body = { ...body, expectedAccountId: account.accountId };
    }
    const forwarded = new Request(url, {
      method: request.method,
      headers: request.headers,
      ...body ? { body: JSON.stringify(body) } : {}
    });
    const result = await handleSaasRequest(forwarded, { ...context, configuration: configuration ? () => configuration : void 0, identityProvider: { verify: async () => ({ provider: "chatgpt-sites", subject: userId }) }, protocol: "legacy-user-v1" });
    const data = await result.json();
    if (result.status !== 200) {
      const error = data.error;
      return legacyResponse(result.status, { message: String(error.message), ...result.status === 409 ? { revision: await ownRevision() } : {} }, Object.fromEntries(["Retry-After", "Allow"].flatMap((key) => {
        const value = result.headers.get(key);
        return value ? [[key, value]] : [];
      })));
    }
    if ("accountId" in data) {
      delete data.accountId;
      return legacyResponse(200, { userId, ...data });
    }
    return legacyResponse(200, data);
  } catch (error) {
    return legacyResponse(error instanceof SaasError ? error.status : 503, { message: error instanceof SaasError ? error.message : "A nuvem n\xE3o concluiu a opera\xE7\xE3o. Preserve sua c\xF3pia local." });
  }
}

// server/cloud.ts
init_core();
var CLOUD_MAX_BYTES = 1024 * 1024;
var UUID2 = /^[a-f\d]{8}-[a-f\d]{4}-[1-8][a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i;
var CloudError = class extends Error {
  status;
  revision;
  constructor(status, message, revision3) {
    super(message);
    this.status = status;
    this.revision = revision3;
  }
};
function response(status, data) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Vary": "Cookie" } });
}
function revision2(value, positive = false) {
  if (!Number.isSafeInteger(value) || value < (positive ? 1 : 0) || value >= Number.MAX_SAFE_INTEGER) {
    throw new CloudError(400, "Informe uma revis\xE3o v\xE1lida.");
  }
  return value;
}
function requireUser(context) {
  if (typeof context.userId !== "string" || !context.userId.trim() || context.userId.length > 256) {
    throw new CloudError(401, "Entre com sua conta ChatGPT para acessar a nuvem pessoal.");
  }
  return context.userId;
}
function requireDb(context) {
  if (!context.db) throw new CloudError(503, "A nuvem est\xE1 indispon\xEDvel. Seus dados locais foram preservados.");
  return context.db;
}
function parseStored(value) {
  try {
    if (typeof value !== "string" || new TextEncoder().encode(value).length > CLOUD_MAX_BYTES) throw new Error("Invalid size");
    return validateState(JSON.parse(value));
  } catch {
    throw new CloudError(503, "A vers\xE3o na nuvem n\xE3o p\xF4de ser validada. Preserve sua c\xF3pia local.");
  }
}
function snapshotResult2(userId, row) {
  if (!row) return { userId, revision: 0, snapshot: null, updatedAt: null };
  return { userId, revision: revision2(row.revision, true), snapshot: parseStored(row.snapshot), updatedAt: String(row.updated_at) };
}
function validateMutationBody(body, allowed) {
  if (Object.keys(body).some((key) => !allowed.includes(key))) throw new CloudError(400, "A requisi\xE7\xE3o cont\xE9m campos n\xE3o permitidos.");
  if (typeof body.mutationId !== "string" || !UUID2.test(body.mutationId)) throw new CloudError(400, "Informe um identificador de opera\xE7\xE3o UUID v\xE1lido.");
  return { baseRevision: revision2(body.baseRevision), mutationId: body.mutationId };
}
async function requireExpectedUser(body, userId, db) {
  if (typeof body.expectedUserId !== "string" || !body.expectedUserId.trim() || body.expectedUserId.length > 256) {
    throw new CloudError(400, "Confirme a conta associada \xE0 vers\xE3o carregada antes de salvar.");
  }
  if (body.expectedUserId !== userId) {
    const current = await db.prepare("SELECT revision FROM cloud_current WHERE user_id = ?").bind(userId).first();
    throw new CloudError(409, "A conta autenticada mudou. Preserve os dados locais e recarregue a conta correta.", current ? revision2(current.revision, true) : 0);
  }
}
async function readBody(request) {
  if (request.headers.get("X-Finance-App") !== "1") throw new CloudError(403, "A requisi\xE7\xE3o precisa ser enviada pelo F\xF4lego.");
  const contentType = request.headers.get("Content-Type") ?? "";
  if (!/^application\/json(?:\s*;|$)/i.test(contentType)) throw new CloudError(415, "Envie a opera\xE7\xE3o em formato JSON.");
  const origin = request.headers.get("Origin");
  if (origin !== null && origin !== new URL(request.url).origin || request.headers.get("Sec-Fetch-Site") === "cross-site") {
    throw new CloudError(403, "A origem da requisi\xE7\xE3o n\xE3o \xE9 autorizada.");
  }
  const length = request.headers.get("Content-Length");
  if (length && Number(length) > CLOUD_MAX_BYTES) throw new CloudError(413, "O backup excede o limite de 1 MiB por opera\xE7\xE3o.");
  if (!request.body) throw new CloudError(400, "A opera\xE7\xE3o est\xE1 vazia.");
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > CLOUD_MAX_BYTES) {
        await reader.cancel();
        throw new CloudError(413, "O backup excede o limite de 1 MiB por opera\xE7\xE3o.");
      }
      chunks.push(part.value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes2 = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes2.set(chunk, offset);
    offset += chunk.length;
  }
  try {
    const body = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes2));
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Invalid body");
    return body;
  } catch {
    throw new CloudError(400, "Os dados enviados s\xE3o inv\xE1lidos.");
  }
}
async function sha256(data) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(data)));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function writeSnapshot2(db, userId, baseRevision, mutationId, requestHash, state, reason, updatedAt, guarded = false) {
  const json = JSON.stringify(state);
  const nextRevision = baseRevision + 1;
  const statement2 = (sql, ...values) => {
    if (guarded && /^(INSERT|UPDATE|DELETE)/.test(sql)) {
      const fence = ` AND NOT EXISTS (SELECT 1 FROM migration_ledger l WHERE l.migration_name = ? AND l.legacy_key = ? AND (l.state <> 'rolled_back'
        OR NOT EXISTS (SELECT 1 FROM accounts a WHERE a.id=l.account_id AND a.status='active')
        OR NOT EXISTS (SELECT 1 FROM auth_identities i WHERE i.account_id=l.account_id AND i.provider='chatgpt-sites' AND i.subject=?)))
        AND NOT EXISTS (SELECT 1 FROM auth_identities i JOIN accounts a ON a.id=i.account_id WHERE i.provider='chatgpt-sites' AND i.subject=? AND a.status<>'active')`;
      sql = sql.includes("ON CONFLICT") ? sql.replace(/\s+ON CONFLICT/, `${fence} ON CONFLICT`) : sql + fence;
      values.push("saas-account-identity-v1", JSON.stringify(["chatgpt-sites", userId]), userId, userId);
    }
    return db.prepare(sql).bind(...values);
  };
  const result = await db.batch([
    statement2(`INSERT INTO cloud_current (user_id, revision, snapshot, updated_at, mutation_id, request_hash)
      SELECT ?,1,?,?,?,? WHERE ?=0 AND NOT EXISTS(SELECT 1 FROM cloud_current WHERE user_id=?)
      AND NOT EXISTS(SELECT 1 FROM cloud_mutations WHERE user_id=? AND mutation_id=?)`, userId, json, updatedAt, mutationId, requestHash, baseRevision, userId, userId, mutationId),
    statement2(`UPDATE cloud_current SET revision=revision+1,snapshot=?,updated_at=?,mutation_id=?,request_hash=? WHERE user_id=? AND revision=?
      AND NOT EXISTS(SELECT 1 FROM cloud_mutations WHERE user_id=? AND mutation_id=?)`, json, updatedAt, mutationId, requestHash, userId, baseRevision, userId, mutationId),
    ...guarded ? [statement2(
      `UPDATE migration_ledger SET data_generation=data_generation+1,shadow_state='unverified',manifest=NULL,source_hash=NULL,target_hash=NULL,updated_at=?
      WHERE migration_name='saas-account-identity-v1' AND legacy_key=? AND state='rolled_back'
      AND NOT EXISTS(SELECT 1 FROM cloud_mutations WHERE user_id=? AND mutation_id=?)
      AND EXISTS(SELECT 1 FROM cloud_current WHERE user_id=? AND revision=? AND mutation_id=? AND request_hash=? AND updated_at=?)`,
      updatedAt,
      JSON.stringify(["chatgpt-sites", userId]),
      userId,
      mutationId,
      userId,
      nextRevision,
      mutationId,
      requestHash,
      updatedAt
    )] : [],
    statement2(`INSERT INTO cloud_history(user_id,revision,snapshot,updated_at,reason)
      SELECT user_id,revision,snapshot,updated_at,? FROM cloud_current WHERE user_id=? AND mutation_id=? AND request_hash=? AND revision=? AND updated_at=?
      AND NOT EXISTS(SELECT 1 FROM cloud_mutations WHERE user_id=? AND mutation_id=?)`, reason, userId, mutationId, requestHash, nextRevision, updatedAt, userId, mutationId),
    statement2(`DELETE FROM cloud_history WHERE user_id=? AND revision NOT IN(SELECT revision FROM cloud_history WHERE user_id=? ORDER BY revision DESC LIMIT 50)
      AND NOT EXISTS(SELECT 1 FROM cloud_mutations WHERE user_id=? AND mutation_id=?)
      AND EXISTS(SELECT 1 FROM cloud_current WHERE user_id=? AND mutation_id=? AND request_hash=? AND revision=? AND updated_at=?)`, userId, userId, userId, mutationId, userId, mutationId, requestHash, nextRevision, updatedAt),
    statement2(`INSERT INTO cloud_mutations(user_id,mutation_id,request_hash,revision,updated_at)
      SELECT user_id,mutation_id,request_hash,revision,updated_at FROM cloud_current WHERE user_id=? AND mutation_id=? AND request_hash=? AND revision=? AND updated_at=?
      AND NOT EXISTS(SELECT 1 FROM cloud_mutations WHERE user_id=? AND mutation_id=?)`, userId, mutationId, requestHash, nextRevision, updatedAt, userId, mutationId),
    ...guarded ? [legacyAuthorityStatement(db, userId)] : [],
    statement2("SELECT * FROM cloud_mutations WHERE user_id=? AND mutation_id=?", userId, mutationId),
    statement2("SELECT * FROM cloud_current WHERE user_id=?", userId),
    statement2("SELECT * FROM cloud_history WHERE user_id=? AND revision=(SELECT revision FROM cloud_mutations WHERE user_id=? AND mutation_id=?)", userId, userId, mutationId)
  ]);
  if (result.some((row) => row.success === false)) throw new CloudError(503, "A nuvem n\xE3o confirmou a grava\xE7\xE3o. Preserve sua c\xF3pia local e tente novamente.");
  const offset = guarded ? 7 : 5;
  const receipt = result[offset]?.results?.[0];
  const current = result[offset + 1]?.results?.[0];
  const accepted = result[offset + 2]?.results?.[0];
  const currentRevision = current ? revision2(current.revision, true) : 0;
  if (guarded) await requireLegacyAuthority(db, userId);
  if (!receipt) throw new CloudError(409, "A nuvem mudou em outro dispositivo. Revise as duas vers\xF5es antes de salvar.", currentRevision);
  if (receipt.request_hash !== requestHash) throw new CloudError(409, "Este identificador de opera\xE7\xE3o j\xE1 foi usado com outros dados.", currentRevision);
  if (!accepted) throw new CloudError(409, "A opera\xE7\xE3o j\xE1 foi aceita, mas sua vers\xE3o saiu do hist\xF3rico. Atualize os dados da nuvem.", currentRevision);
  return snapshotResult2(userId, accepted);
}
function legacyAuthorityStatement(db, userId) {
  return db.prepare(`SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM migration_ledger l WHERE l.migration_name='saas-account-identity-v1' AND l.legacy_key=?
      AND (l.state<>'rolled_back' OR NOT EXISTS(SELECT 1 FROM accounts a WHERE a.id=l.account_id AND a.status='active')
      OR NOT EXISTS(SELECT 1 FROM auth_identities i WHERE i.account_id=l.account_id AND i.provider='chatgpt-sites' AND i.subject=?)))
      AND NOT EXISTS(SELECT 1 FROM auth_identities i JOIN accounts a ON a.id=i.account_id WHERE i.provider='chatgpt-sites' AND i.subject=? AND a.status<>'active')
      THEN 1 ELSE json('saas-legacy-authority-lost') END AS valid`).bind(JSON.stringify(["chatgpt-sites", userId]), userId, userId);
}
async function legacyRead(db, userId, query) {
  const result = await db.batch([legacyAuthorityStatement(db, userId), query]);
  if (result.some((row) => !row.success)) throw new CloudError(503, "A leitura n\xE3o foi confirmada.");
  return result[1]?.results ?? [];
}
async function requireLegacyAuthority(db, userId) {
  const blocked = await db.prepare(`SELECT 1 AS blocked WHERE EXISTS(SELECT 1 FROM migration_ledger l
    WHERE l.migration_name='saas-account-identity-v1' AND l.legacy_key=? AND (l.state<>'rolled_back'
      OR NOT EXISTS(SELECT 1 FROM accounts a WHERE a.id=l.account_id AND a.status='active')
      OR NOT EXISTS(SELECT 1 FROM auth_identities i WHERE i.account_id=l.account_id AND i.provider='chatgpt-sites' AND i.subject=?)))
    OR EXISTS(SELECT 1 FROM auth_identities i JOIN accounts a ON a.id=i.account_id WHERE i.provider='chatgpt-sites' AND i.subject=? AND a.status<>'active')`).bind(JSON.stringify(["chatgpt-sites", userId]), userId, userId).first();
  if (blocked) throw new CloudError(503, "A autoridade da conta mudou. Preserve sua c\xF3pia local.");
}
async function handleCloudRequest(request, context) {
  try {
    const path = new URL(request.url).pathname;
    if (path === "/api/cloud/health" && request.method === "GET") {
      const db2 = requireDb(context);
      const found = await db2.prepare("SELECT COUNT(*) AS tables FROM sqlite_master WHERE type = 'table' AND name IN ('cloud_current','cloud_history','cloud_mutations')").first();
      if (found?.tables !== 3) throw new CloudError(503, "O armazenamento da nuvem ainda n\xE3o foi preparado.");
      return response(200, { ready: true, storage: "d1", tables: 3, schemaVersion: 1 });
    }
    const userId = requireUser(context);
    const db = requireDb(context);
    const hasSaas = await db.prepare("SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'migration_ledger'").first();
    if (hasSaas) {
      const adapted = await handleLegacySaasRequest(request, context.saas ?? { db }, userId);
      if (adapted) return adapted;
    }
    if (path === "/api/cloud/snapshot" && request.method === "GET") {
      const query = db.prepare("SELECT * FROM cloud_current WHERE user_id = ?").bind(userId);
      const stored = hasSaas ? (await legacyRead(db, userId, query))[0] ?? null : await query.first();
      return response(200, snapshotResult2(userId, stored));
    }
    if (path === "/api/cloud/history" && request.method === "GET") {
      const fields = ["transactions", "debts", "goals", "connections"];
      const arrayTypes = fields.map((field) => `json_type(snapshot, '$.${field}') = 'array'`).join(" AND ");
      const arrayCounts = fields.map((field) => `CASE WHEN json_valid(snapshot) THEN json_array_length(snapshot, '$.${field}') END AS ${field}`).join(", ");
      const query = db.prepare(`SELECT revision, updated_at, reason,
        CASE WHEN json_valid(snapshot) THEN (json_extract(snapshot, '$.version') = 1 AND ${arrayTypes}) ELSE 0 END AS valid,
        ${arrayCounts} FROM cloud_history WHERE user_id = ? ORDER BY revision DESC LIMIT 50`).bind(userId);
      const rows = hasSaas ? await legacyRead(db, userId, query) : (await query.all()).results;
      return response(200, { history: rows.map((row) => {
        if (row.valid !== 1 || !["save", "migration", "import", "restore"].includes(String(row.reason)) || fields.some((field) => !Number.isSafeInteger(row[field]) || row[field] < 0 || row[field] > 1e5)) {
          throw new CloudError(503, "O hist\xF3rico na nuvem n\xE3o p\xF4de ser validado. Preserve sua c\xF3pia local.");
        }
        return {
          revision: revision2(row.revision, true),
          updatedAt: String(row.updated_at),
          reason: String(row.reason),
          counts: { transactions: row.transactions, debts: row.debts, goals: row.goals, connections: row.connections }
        };
      }) });
    }
    if (path === "/api/cloud/snapshot" && request.method === "PUT") {
      const body = await readBody(request);
      const { baseRevision, mutationId } = validateMutationBody(body, ["baseRevision", "mutationId", "snapshot", "reason", "expectedUserId"]);
      await requireExpectedUser(body, userId, db);
      const reason = body.reason ?? "save";
      if (reason !== "save" && reason !== "migration" && reason !== "import") throw new CloudError(400, "O motivo de salvamento \xE9 inv\xE1lido.");
      let state;
      try {
        state = validateState(body.snapshot);
      } catch {
        throw new CloudError(400, "O backup financeiro \xE9 inv\xE1lido. Nenhum dado foi alterado.");
      }
      const hash = await sha256({ kind: "save", expectedUserId: body.expectedUserId, baseRevision, snapshot: body.snapshot, reason });
      return response(200, await writeSnapshot2(db, userId, baseRevision, mutationId, hash, state, reason, context.now?.() ?? (/* @__PURE__ */ new Date()).toISOString(), Boolean(hasSaas)));
    }
    if (path === "/api/cloud/restore" && request.method === "POST") {
      const body = await readBody(request);
      const { baseRevision, mutationId } = validateMutationBody(body, ["baseRevision", "mutationId", "restoreRevision", "expectedUserId"]);
      await requireExpectedUser(body, userId, db);
      const restoreRevision = revision2(body.restoreRevision, true);
      const hash = await sha256({ kind: "restore", expectedUserId: body.expectedUserId, baseRevision, restoreRevision });
      const receipt = await db.prepare("SELECT * FROM cloud_mutations WHERE user_id = ? AND mutation_id = ?").bind(userId, mutationId).first();
      if (receipt) {
        const current = await db.prepare("SELECT revision FROM cloud_current WHERE user_id = ?").bind(userId).first();
        const currentRevision = current ? revision2(current.revision, true) : 0;
        if (receipt.request_hash !== hash) throw new CloudError(409, "Este identificador de opera\xE7\xE3o j\xE1 foi usado com outros dados.", currentRevision);
        const accepted = await db.prepare("SELECT * FROM cloud_history WHERE user_id = ? AND revision = ?").bind(userId, revision2(receipt.revision, true)).first();
        if (!accepted) throw new CloudError(409, "A opera\xE7\xE3o j\xE1 foi aceita, mas sua vers\xE3o saiu do hist\xF3rico. Atualize os dados da nuvem.", currentRevision);
        if (hasSaas) await requireLegacyAuthority(db, userId);
        return response(200, snapshotResult2(userId, accepted));
      }
      const historical = await db.prepare("SELECT * FROM cloud_history WHERE user_id = ? AND revision = ?").bind(userId, restoreRevision).first();
      if (!historical) throw new CloudError(404, "Esta vers\xE3o n\xE3o est\xE1 dispon\xEDvel no hist\xF3rico de 50 revis\xF5es.");
      return response(200, await writeSnapshot2(db, userId, baseRevision, mutationId, hash, parseStored(historical.snapshot), "restore", context.now?.() ?? (/* @__PURE__ */ new Date()).toISOString(), Boolean(hasSaas)));
    }
    throw new CloudError(405, "Opera\xE7\xE3o n\xE3o permitida.");
  } catch (error) {
    if (error instanceof CloudError) return response(error.status, { message: error.message, ...error.revision !== void 0 ? { revision: error.revision } : {} });
    return response(503, { message: "A nuvem n\xE3o concluiu a opera\xE7\xE3o. Seus dados locais foram preservados." });
  }
}

// tests/helpers/saas-hosted-h6-companion.worker.ts
init_identity();
init_migration();
init_storage();
init_types();
init_core();
var MAX = 1048576;
var MIN = 1038091;
var N = { C0: 1, C0F: 1, C1: 3, C2: 50 };
var identity = (label) => ({ provider: "chatgpt-sites", subject: label === "A" ? "local_seedy" : "local_seedy_b", email: "synthetic@example.invalid" });
var stamp = (label, revision3) => new Date(Date.UTC(2026, 9, 21, label === "A" ? 1 : 0, 0, revision3)).toISOString();
var mutation = (label, revision3) => `00000000-0000-4000-8000-${String((label === "A" ? 1e3 : 2e3) + revision3).padStart(12, "0")}`;
var check = (condition) => {
  if (!condition) throw new Error("COMPANION_ASSERTION");
};
var equal = (a, b) => check(canonicalJson(a) === canonicalJson(b));
var bytes = (value) => new TextEncoder().encode(JSON.stringify(value)).length;
var sha = (value) => createHash3("sha256").update(value).digest("hex");
function recipe(label, revision3, large) {
  const make = (rows2) => validateState({ ...emptyState(), transactions: Array.from({ length: rows2 }, (_, index) => ({ id: `h6c-${label}-${String(index).padStart(6, "0")}`, description: "x".repeat(160), amountCents: 1234 + revision3, type: "income", date: "2026-10-21", category: "Renda", source: "manual" })) });
  const envelope = (snapshot2) => ({ expectedUserId: identity(label).subject, baseRevision: revision3 - 1, mutationId: mutation(label, revision3), snapshot: snapshot2, reason: "save" });
  let rows = 1, steps = 0;
  if (large) {
    let low = 0, high = 1e4;
    while (low <= high) {
      check(++steps <= 16);
      const middle = Math.floor((low + high) / 2), candidate = make(middle);
      if (bytes(envelope(candidate)) <= MAX) {
        rows = middle;
        low = middle + 1;
      } else high = middle - 1;
    }
  }
  const snapshot = make(rows), body = envelope(snapshot), snapshotBytes = bytes(snapshot), wireBytes = bytes(body);
  check(wireBytes <= MAX && (!large || snapshotBytes >= MIN && snapshotBytes <= MAX));
  return { snapshot, body, snapshotBytes, wireBytes, steps };
}
function graph(phase) {
  return [
    "HELLO",
    "SEED_B",
    ...Array(N[phase]).fill("SEED_A_NEXT"),
    "PROVISION_PAIR",
    "PREFLIGHT_A",
    ...phase === "C0" ? ["VERIFY_BEFORE_MIGRATE", "MIGRATE_WITHOUT_BACKUP_CONFIRMATION", "PREFLIGHT_ACCOUNT_MISMATCH"] : [],
    "CONFIRM_A",
    ...phase === "C0F" ? ["MIGRATE_FAULT_AFTER_COPY", "VERIFY_WHILE_PREPARING", "MIGRATE_WITHOUT_RESUME", "RESUME_CONFIRMED_A"] : ["MIGRATE_A"],
    "VERIFY_A",
    "MIGRATE_VERIFIED_A",
    "CLOSE"
  ];
}
function measured(db, cost) {
  const remember = (result) => {
    const size = bytes(result);
    cost.resultBytes += size;
    cost.maxResultBytes = Math.max(cost.maxResultBytes, size);
    return result;
  };
  const originals = /* @__PURE__ */ new WeakMap();
  const wrap = (original) => {
    const value = {
      bind: (...values) => wrap(original.bind(...values)),
      async first() {
        cost.first++;
        return remember(await original.first());
      },
      async all() {
        cost.all++;
        return remember(await original.all());
      }
    };
    originals.set(value, original);
    return value;
  };
  return { prepare(sql) {
    cost.prepare++;
    return wrap(db.prepare(sql));
  }, async batch(statements) {
    cost.batch++;
    return remember(await db.batch(statements.map((item) => {
      const native = originals.get(item);
      check(native);
      return native;
    })));
  } };
}
async function cancelEnvelope(envelope) {
  check(envelope instanceof ReadableStream && !envelope.locked);
  await envelope.cancel();
}
async function consumeEmptyEnvelope(envelope, deadline) {
  check(envelope instanceof ReadableStream && !envelope.locked);
  const reader = envelope.getReader();
  let done = false;
  try {
    check(Date.now() < deadline);
    const result = await reader.read();
    done = result.done === true;
    check(done && result.value === void 0 && Date.now() < deadline);
  } finally {
    try {
      if (!done) await reader.cancel();
    } finally {
      reader.releaseLock();
    }
  }
}
var CompanionSession = class extends RpcTarget {
  #env;
  constructor(env) {
    super();
    this.#env = env;
  }
  #cursor = 0;
  #active = false;
  #closed = false;
  #failed = false;
  #seeded = 0;
  #transportRejects = 0;
  #accounts = {};
  #receipts = [];
  #preflight;
  #confirmation;
  #expectedNative = "";
  #lastLedger;
  #faultLedger;
  async execute(secret, command, envelope) {
    if (!secret || secret !== this.#env.QA_RPC_TOKEN) {
      this.#transportRejects++;
      await cancelEnvelope(envelope);
      return { ok: false, status: 403, code: "RPC_SECRET", dbTouched: false };
    }
    const sequence = graph(this.#env.QA_PHASE);
    if (!sequence.includes(command)) {
      this.#transportRejects++;
      await cancelEnvelope(envelope);
      return { ok: false, status: 400, code: "RPC_COMMAND", dbTouched: false };
    }
    if (this.#closed || this.#failed || this.#active || command !== sequence[this.#cursor] || Date.now() >= this.#env.QA_DEADLINE) {
      await cancelEnvelope(envelope);
      return { ok: false, status: 409, code: "RPC_STATE", dbTouched: false };
    }
    this.#active = true;
    const started = performance.now(), cost = { prepare: 0, first: 0, all: 0, batch: 0, resultBytes: 0, maxResultBytes: 0 };
    const stages = [];
    try {
      await consumeEmptyEnvelope(envelope, this.#env.QA_DEADLINE);
      const db = measured(this.#env.DB, cost), result = await this.#perform(db, command, stages);
      this.#cursor++;
      return { ok: true, status: 200, command, result, stages, cost, durationMs: performance.now() - started, completed: this.#cursor, transportRejects: this.#transportRejects };
    } catch {
      this.#failed = true;
      return { ok: false, status: 500, code: "COMPANION_ASSERTION", command, cost, stages, durationMs: performance.now() - started };
    } finally {
      this.#active = false;
    }
  }
  async #expectedManifest(native = false) {
    const hash = createHash3("sha256");
    hash.update("{");
    for (const kind of ["current", "history", "mutations"]) {
      if (kind !== "current") hash.update(",");
      hash.update(`${JSON.stringify(kind)}:[`);
      const revisions = kind === "current" ? [N[this.#env.QA_PHASE]] : Array.from({ length: N[this.#env.QA_PHASE] }, (_, i) => i + 1);
      for (const [index, revision3] of revisions.entries()) {
        if (index) hash.update(",");
        const receipt = this.#receipts[revision3 - 1];
        check(receipt);
        const row = kind === "mutations" ? { ...receipt, ...native ? { hash_version: "legacy-user-v1" } : {} } : kind === "current" ? { ...receipt, snapshot: recipe("A", revision3, this.#env.QA_PHASE === "C1" || this.#env.QA_PHASE === "C2").snapshot } : { revision: revision3, snapshot: recipe("A", revision3, this.#env.QA_PHASE === "C1" || this.#env.QA_PHASE === "C2").snapshot, updated_at: stamp("A", revision3), reason: "save" };
        hash.update(canonicalJson(row));
      }
      hash.update("]");
    }
    hash.update("}");
    return hash.digest("hex");
  }
  async #proof(db, value) {
    const account = this.#accounts.A, p = value.manifest;
    check(value.verified && value.accountId === account.accountId);
    equal(p.counts, { current: 1, history: N[this.#env.QA_PHASE], mutations: N[this.#env.QA_PHASE], protocols: 0 });
    check(p.algorithm === "canonical-shadow-v1" && p.generation === 0 && p.hash === this.#preflight.hash && p.legacyHash === p.hash && p.projectedHash === p.hash && p.accountHash === this.#expectedNative && p.protocolsHash === sha("[]"));
    const ledger = await readMigrationLedger(db, account.accountId);
    check(ledger);
    check(ledger.migration_name === MIGRATION_NAME && ledger.legacy_key === legacyKey(identity("A")) && ledger.state === "verified" && ledger.shadow_state === "consistent" && ledger.data_generation === 0 && ledger.rollback_audit === null);
    check(UUID.test(String(ledger.run_id)));
    if (this.#env.QA_PHASE === "C0F" && !this.#lastLedger) {
      check(this.#faultLedger && UUID.test(String(this.#faultLedger.run_id)) && ledger.run_id !== this.#faultLedger.run_id);
      for (const key of ["migration_name", "legacy_key", "account_id", "data_generation"]) equal(ledger[key], this.#faultLedger[key]);
    }
    equal(JSON.parse(String(ledger.manifest)), p);
    check(ledger.source_hash === p.legacyHash && ledger.target_hash === p.projectedHash && Number.isFinite(Date.parse(String(ledger.updated_at))));
    if (this.#lastLedger) equal({ ...ledger, updated_at: null }, { ...this.#lastLedger, updated_at: null });
    this.#lastLedger = ledger;
    return { verified: true, manifest: p, persisted: true, runIdValid: true, fenceRotationVerified: this.#env.QA_PHASE === "C0F" };
  }
  async #perform(db, command, stages) {
    const account = this.#accounts.A, who = identity("A");
    if (command === "HELLO") {
      const journal = await db.prepare("SELECT * FROM __drizzle_migrations ORDER BY id").all();
      check(journal.success && journal.results.length === 3);
      const schema = await db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all();
      check((await db.prepare("PRAGMA foreign_key_check").all()).results.length === 0);
      return { protocol: "h6-companion-v1", phase: this.#env.QA_PHASE, run: this.#env.QA_RUN, closure: this.#env.QA_CLOSURE, journalHash: await canonicalHash(journal.results), schemaHash: await canonicalHash(schema.results), migrations: 3, bindings: "same-explicit-native-D1" };
    }
    if (command === "SEED_B" || command === "SEED_A_NEXT") {
      const label = command === "SEED_B" ? "B" : "A", revision3 = label === "B" ? 1 : this.#seeded + 1;
      check(revision3 <= N[this.#env.QA_PHASE]);
      const mass = recipe(label, revision3, label === "A" && (this.#env.QA_PHASE === "C1" || this.#env.QA_PHASE === "C2"));
      const requestHash = sha(JSON.stringify({ kind: "save", expectedUserId: identity(label).subject, baseRevision: revision3 - 1, snapshot: mass.body.snapshot, reason: "save" }));
      const response2 = await handleCloudRequest(new Request("https://folego-h6-companion.invalid/api/cloud/snapshot", { method: "PUT", headers: { "Content-Type": "application/json", "X-Finance-App": "1" }, body: JSON.stringify(mass.body) }), { db, userId: identity(label).subject, now: () => stamp(label, revision3) });
      check(response2.status === 200);
      const accepted = await response2.json();
      check(accepted.userId === identity(label).subject && accepted.revision === revision3 && accepted.updatedAt === stamp(label, revision3));
      equal(accepted.snapshot, mass.snapshot);
      const receipt = await db.prepare("SELECT mutation_id,request_hash,revision,updated_at FROM cloud_mutations WHERE user_id=? AND mutation_id=?").bind(identity(label).subject, mutation(label, revision3)).first();
      equal(receipt, { mutation_id: mutation(label, revision3), request_hash: requestHash, revision: revision3, updated_at: stamp(label, revision3) });
      if (label === "A") {
        this.#seeded = revision3;
        this.#receipts.push(receipt);
      }
      return { label, revision: revision3, status: 200, snapshotBytes: mass.snapshotBytes, wireBytes: mass.wireBytes, steps: mass.steps, snapshotHash: await canonicalHash(mass.snapshot), projectionHash: await canonicalHash({ revision: revision3, snapshot: mass.snapshot, updatedAt: stamp(label, revision3) }), receiptValid: true };
    }
    if (command === "PROVISION_PAIR") {
      for (const label of ["A", "B"]) this.#accounts[label] = await resolveAccount(db, identity(label), { allowProvision: true, now: stamp(label, 0) });
      check(this.#accounts.A.accountId !== this.#accounts.B.accountId && this.#accounts.A.identityId !== this.#accounts.B.identityId);
      return { distinct: true, count: 2 };
    }
    if (command === "PREFLIGHT_A") {
      this.#preflight = await migrationPreflight(db, who, account);
      const expected = await this.#expectedManifest();
      this.#expectedNative = await this.#expectedManifest(true);
      equal(this.#preflight, { algorithm: "canonical-json-v1", counts: { current: 1, history: this.#seeded, mutations: this.#seeded }, hash: expected });
      return { manifest: this.#preflight, independentRecipeMatched: true };
    }
    if (command === "CONFIRM_A") {
      check(this.#preflight && this.#preflight.hash === await this.#expectedManifest());
      this.#confirmation = { accountId: account.accountId, manifestHash: this.#preflight.hash, backupVerified: true };
      return { confirmed: true, syntheticRestorableRecipe: true, manifestHash: this.#preflight.hash };
    }
    const expectedErrors = { VERIFY_BEFORE_MIGRATE: [409, "MIGRATION_NOT_VERIFIED"], MIGRATE_WITHOUT_BACKUP_CONFIRMATION: [409, "MIGRATION_CONFIRMATION_REQUIRED"], PREFLIGHT_ACCOUNT_MISMATCH: [403, "MIGRATION_ACCOUNT_INVALID"], VERIFY_WHILE_PREPARING: [409, "MIGRATION_NOT_VERIFIED"], MIGRATE_WITHOUT_RESUME: [409, "MIGRATION_BUSY"] };
    if (Object.hasOwn(expectedErrors, command)) {
      try {
        if (command.startsWith("VERIFY_")) await verifyMigration(db, who, account);
        else if (command === "PREFLIGHT_ACCOUNT_MISMATCH") await migrationPreflight(db, who, this.#accounts.B);
        else await migrateLegacy(db, who, account, command === "MIGRATE_WITHOUT_BACKUP_CONFIRMATION" ? { accountId: account.accountId, manifestHash: this.#preflight.hash, backupVerified: false } : this.#confirmation);
      } catch (error) {
        const expected = expectedErrors[command];
        check(error instanceof SaasError && error.status === expected[0] && error.code === expected[1]);
        const fenceNegative = command === "VERIFY_WHILE_PREPARING" || command === "MIGRATE_WITHOUT_RESUME";
        if (fenceNegative) {
          check(this.#faultLedger && UUID.test(String(this.#faultLedger.run_id)));
          equal(await readMigrationLedger(db, account.accountId), this.#faultLedger);
        }
        return { expectedError: expected[1], expectedStatus: expected[0], fenceStable: fenceNegative };
      }
      throw new Error("COMPANION_EXPECTED_ERROR_MISSING");
    }
    if (command === "MIGRATE_FAULT_AFTER_COPY") {
      const fault = new Error("QA_COPIED_FAULT");
      try {
        await migrateLegacy(db, who, account, this.#confirmation, { onStage: (stage2) => {
          stages.push(stage2);
          if (stage2 === "copied") throw fault;
        } });
      } catch (error) {
        check(error === fault);
        equal(stages, ["fenced", "copied"]);
        const ledger = await readMigrationLedger(db, account.accountId);
        check(ledger?.state === "preparing" && ledger.shadow_state === "unverified" && ledger.manifest === null && ledger.source_hash === null && ledger.target_hash === null);
        check(ledger && UUID.test(String(ledger.run_id)));
        this.#faultLedger = structuredClone(ledger);
        return { fault: "QA_COPIED_FAULT", fence: true, proofNull: true, runIdValid: true };
      }
      throw new Error("COMPANION_FAULT_MISSING");
    }
    if (command === "MIGRATE_A" || command === "RESUME_CONFIRMED_A" || command === "MIGRATE_VERIFIED_A") {
      const result = await migrateLegacy(db, who, account, this.#confirmation, { resume: command === "RESUME_CONFIRMED_A", onStage: (stage2) => {
        stages.push(stage2);
      } });
      equal(stages, command === "MIGRATE_VERIFIED_A" ? [] : ["fenced", "copied", "verified"]);
      return await this.#proof(db, result);
    }
    if (command === "VERIFY_A") return await this.#proof(db, await verifyMigration(db, who, account));
    check(command === "CLOSE");
    this.#closed = true;
    this.#receipts = [];
    this.#accounts = {};
    this.#confirmation = void 0;
    this.#faultLedger = void 0;
    this.#lastLedger = void 0;
    return { closed: true, commands: this.#cursor + 1, seeds: this.#seeded + 1 };
  }
};
var sessionIssued = false;
var Companion = class extends WorkerEntrypoint {
  fetch() {
    return new Response("Private QA runtime", { status: 403 });
  }
  async openSession(secret, run, phase, closure, envelope) {
    if (!secret || secret !== this.env.QA_RPC_TOKEN || sessionIssued || run !== this.env.QA_RUN || !UUID.test(run) || phase !== this.env.QA_PHASE || !Object.hasOwn(N, phase) || closure !== this.env.QA_CLOSURE || !/^[a-f0-9]{64}$/.test(closure) || Date.now() >= this.env.QA_DEADLINE) {
      await cancelEnvelope(envelope);
      throw new Error("RPC_SESSION_REFUSED");
    }
    sessionIssued = true;
    await consumeEmptyEnvelope(envelope, this.env.QA_DEADLINE);
    return new CompanionSession(this.env);
  }
};
export {
  Companion as default
};
