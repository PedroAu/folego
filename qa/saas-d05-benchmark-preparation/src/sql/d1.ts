export const D1_SQL = Object.freeze({
  resolveIdentity: `SELECT a.id AS account_ref, a.status, COALESCE(l.data_generation, 0) AS generation
    FROM auth_identities i
    JOIN accounts a ON a.id = i.account_id
    LEFT JOIN migration_ledger l ON l.account_id = a.id AND l.migration_name = ?
    WHERE i.provider = ? AND i.subject = ?`,
  readCurrent: `SELECT account_id AS account_ref, revision, updated_at, mutation_id, request_hash, snapshot
    FROM account_current WHERE account_id = ?`,
  listHistory: `SELECT account_id AS account_ref, revision, updated_at, reason, snapshot
    FROM account_history WHERE account_id = ? AND revision < ?
    ORDER BY revision DESC LIMIT ?`,
  lookupReceipt: `SELECT account_id AS account_ref, mutation_id, request_hash, hash_version,
    revision, updated_at FROM account_mutations WHERE account_id = ? AND mutation_id = ?`,
  lookupSidecar: `SELECT account_id AS account_ref, mutation_id AS mutation_id,
    legacy_key AS legacy_key, mapping_version AS mapping_version,
    account_request_hash AS account_request_hash, legacy_request_hash AS legacy_request_hash,
    revision, updated_at AS updated_at
    FROM account_mutation_protocols WHERE account_id = ? AND mutation_id = ?`,
  readWriteAuthority: `SELECT a.id AS account_ref, a.status, l.state,
      l.data_generation AS generation, i.id AS identity_ref, i.provider,
      i.subject AS legacy_user_ref, l.legacy_key AS legacy_key
    FROM accounts a JOIN migration_ledger l ON l.account_id = a.id
    JOIN auth_identities i ON i.account_id = a.id AND l.legacy_key = json_array(i.provider, i.subject)
    WHERE a.id = ? AND l.migration_name = ?`,
  assertAuthority: `SELECT CASE WHEN (SELECT count(*)
    FROM accounts a JOIN migration_ledger l ON l.account_id = a.id
    JOIN auth_identities i ON i.account_id = a.id AND l.legacy_key = json_array(i.provider, i.subject)
    WHERE a.id = ? AND l.migration_name = ? AND l.data_generation = ?
      AND a.status = 'active' AND l.state = 'verified'
      AND i.id = ? AND i.provider = ? AND i.subject = ? AND l.legacy_key = ?
    ) = 1 THEN 1 ELSE json('saas-authority-lost') END AS valid`,
  insertHistory: `INSERT INTO account_history(account_id, revision, snapshot, updated_at, reason)
    SELECT ?, ?, ?, ?, ? WHERE EXISTS (
      SELECT 1 FROM account_current c WHERE c.account_id = ? AND c.revision = ?
    )`,
  updateCurrent: `UPDATE account_current SET revision = ?, snapshot = ?, updated_at = ?,
    mutation_id = ?, request_hash = ? WHERE account_id = ? AND revision = ?`,
  insertReceipt: `INSERT OR IGNORE INTO account_mutations(
    account_id, mutation_id, request_hash, revision, updated_at, hash_version
  ) VALUES (?, ?, ?, ?, ?, ?)`,
  insertSidecar: `INSERT OR IGNORE INTO account_mutation_protocols(
    account_id, mutation_id, legacy_key, mapping_version, account_request_hash,
    legacy_request_hash, revision, updated_at
  ) SELECT ?, ?, ?, 'account-legacy-v1', ?, ?, ?, ? WHERE changes() = 1`,
  insertLegacyHistory: `INSERT INTO cloud_history(user_id, revision, snapshot, updated_at, reason)
    SELECT ?, ?, ?, ?, ? WHERE EXISTS (
      SELECT 1 FROM cloud_current c WHERE c.user_id = ? AND c.revision = ?
    )`,
  updateLegacyCurrent: `UPDATE cloud_current SET revision = ?, snapshot = ?, updated_at = ?,
    mutation_id = ?, request_hash = ? WHERE user_id = ? AND revision = ?`,
  insertLegacyReceipt: `INSERT OR IGNORE INTO cloud_mutations(
    user_id, mutation_id, request_hash, revision, updated_at
  ) VALUES (?, ?, ?, ?, ?)`,
  assertLegacyReceiptInserted: `SELECT CASE WHEN changes() = 1
    THEN 1 ELSE json('saas-legacy-receipt-conflict') END AS valid`,
  pruneLegacyHistory: `DELETE FROM cloud_history WHERE user_id = ? AND revision NOT IN (
    SELECT revision FROM cloud_history WHERE user_id = ? ORDER BY revision DESC LIMIT 50
  )`,
  pruneHistory: `DELETE FROM account_history WHERE account_id = ? AND revision NOT IN (
    SELECT revision FROM account_history WHERE account_id = ? ORDER BY revision DESC LIMIT 50
  )`,
  assertWriteShadowOff: `SELECT CASE WHEN EXISTS (
      SELECT 1 FROM account_current c WHERE c.account_id = ? AND c.revision = ?
      AND c.mutation_id = ? AND c.request_hash = ?
    ) AND EXISTS (
      SELECT 1 FROM account_history h WHERE h.account_id = ? AND h.revision = ?
    ) AND EXISTS (
      SELECT 1 FROM account_mutations m WHERE m.account_id = ? AND m.mutation_id = ?
      AND m.request_hash = ? AND m.revision = ?
    ) AND NOT EXISTS (
      SELECT 1 FROM account_mutation_protocols p WHERE p.account_id = ? AND p.mutation_id = ?
    ) AND NOT EXISTS (
      SELECT 1 FROM cloud_mutations lm WHERE lm.user_id = ? AND lm.mutation_id = ?
    ) THEN 1 ELSE json('saas-write-incomplete') END AS valid`,
  assertWriteShadowOn: `SELECT CASE WHEN EXISTS (
      SELECT 1 FROM account_current c WHERE c.account_id = ? AND c.revision = ?
      AND c.mutation_id = ? AND c.request_hash = ?
    ) AND EXISTS (
      SELECT 1 FROM account_history h WHERE h.account_id = ? AND h.revision = ?
    ) AND EXISTS (
      SELECT 1 FROM account_mutations m WHERE m.account_id = ? AND m.mutation_id = ?
      AND m.request_hash = ? AND m.revision = ? AND m.hash_version = ?
    ) AND ((? = 'account-v1' AND EXISTS (
      SELECT 1 FROM account_mutation_protocols p WHERE p.account_id = ? AND p.mutation_id = ?
      AND p.legacy_key = ? AND p.mapping_version = 'account-legacy-v1'
      AND p.account_request_hash = ? AND p.legacy_request_hash = ?
      AND p.revision = ? AND p.updated_at = ?
    )) OR (? = 'legacy-user-v1' AND NOT EXISTS (
      SELECT 1 FROM account_mutation_protocols p WHERE p.account_id = ? AND p.mutation_id = ?
    ))) AND EXISTS (
      SELECT 1 FROM cloud_current lc WHERE lc.user_id = ? AND lc.revision = ?
      AND lc.snapshot = ? AND lc.mutation_id = ? AND lc.request_hash = ?
    ) AND EXISTS (
      SELECT 1 FROM cloud_history lh WHERE lh.user_id = ? AND lh.revision = ?
      AND lh.snapshot = ? AND lh.reason = ?
    ) AND EXISTS (
      SELECT 1 FROM cloud_mutations lm WHERE lm.user_id = ? AND lm.mutation_id = ?
      AND lm.request_hash = ? AND lm.revision = ?
    ) THEN 1 ELSE json('saas-shadow-incomplete') END AS valid`,
  readAcceptedResult: `SELECT h.account_id AS account_ref, h.revision, h.updated_at,
    m.mutation_id, m.request_hash, h.snapshot
    FROM account_mutations m
    LEFT JOIN account_history h ON h.account_id = m.account_id AND h.revision = m.revision
    WHERE m.account_id = ? AND m.mutation_id = ?`,
  fenceGeneration: `UPDATE migration_ledger SET data_generation = data_generation + 1,
    updated_at = ? WHERE account_id = ? AND migration_name = ? AND data_generation = ? AND state = 'verified'
    RETURNING data_generation`,
  failInjected: `SELECT json('saas-injected-failure') AS fault`,
} as const);

export type D1StatementName = keyof typeof D1_SQL;
