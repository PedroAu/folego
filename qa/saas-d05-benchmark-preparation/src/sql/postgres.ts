export const POSTGRES_SQL = Object.freeze({
  begin: 'BEGIN',
  commit: 'COMMIT',
  rollback: 'ROLLBACK',
  resolveIdentity: `SELECT a.id AS account_ref, a.status, COALESCE(l.data_generation, 0) AS generation
    FROM auth_identities i
    JOIN accounts a ON a.id = i.account_id
    LEFT JOIN migration_ledger l ON l.account_id = a.id AND l.migration_name = $1
    WHERE i.provider = $2 AND i.subject = $3`,
  readCurrent: `SELECT account_id AS account_ref, revision, updated_at, mutation_id, request_hash, snapshot
    FROM account_current WHERE account_id = $1`,
  listHistory: `SELECT account_id AS account_ref, revision, updated_at, reason, snapshot
    FROM account_history WHERE account_id = $1 AND revision < $2
    ORDER BY revision DESC LIMIT $3`,
  lookupReceipt: `SELECT account_id AS account_ref, mutation_id, request_hash, hash_version,
    revision, updated_at FROM account_mutations WHERE account_id = $1 AND mutation_id = $2`,
  lookupSidecar: `SELECT account_id AS account_ref, mutation_id AS mutation_id,
    legacy_key AS legacy_key, mapping_version AS mapping_version,
    account_request_hash AS account_request_hash, legacy_request_hash AS legacy_request_hash,
    revision, updated_at AS updated_at
    FROM account_mutation_protocols WHERE account_id = $1 AND mutation_id = $2`,
  lockAuthority: `SELECT a.id AS account_ref, a.status, l.state,
      l.data_generation AS generation, i.id AS identity_ref, i.provider,
      i.subject AS legacy_user_ref, l.legacy_key AS legacy_key
    FROM accounts a JOIN migration_ledger l ON l.account_id = a.id
    JOIN auth_identities i ON i.account_id = a.id
      AND json_array_length(l.legacy_key::json) = 2
      AND l.legacy_key::json ->> 0 = i.provider AND l.legacy_key::json ->> 1 = i.subject
    WHERE a.id = $1 AND l.migration_name = $2 FOR UPDATE OF a, l, i`,
  insertHistory: `INSERT INTO account_history(account_id, revision, snapshot, updated_at, reason)
    VALUES ($1, $2, $3, $4, $5)`,
  updateCurrent: `UPDATE account_current SET revision = $1, snapshot = $2, updated_at = $3,
    mutation_id = $4, request_hash = $5
    WHERE account_id = $6 AND revision = $7 RETURNING revision`,
  insertReceipt: `INSERT INTO account_mutations(
    account_id, mutation_id, request_hash, revision, updated_at, hash_version
  ) VALUES ($1, $2, $3, $4, $5, $6)
    ON CONFLICT (account_id, mutation_id) DO NOTHING RETURNING revision`,
  insertSidecar: `INSERT INTO account_mutation_protocols(
    account_id, mutation_id, legacy_key, mapping_version, account_request_hash,
    legacy_request_hash, revision, updated_at
  ) VALUES ($1, $2, $3, 'account-legacy-v1', $4, $5, $6, $7)
    ON CONFLICT (account_id, mutation_id) DO NOTHING
    RETURNING account_id AS account_ref, mutation_id AS mutation_id,
      legacy_key AS legacy_key, mapping_version AS mapping_version,
      account_request_hash AS account_request_hash, legacy_request_hash AS legacy_request_hash,
      revision, updated_at AS updated_at`,
  insertLegacyHistory: `INSERT INTO cloud_history(user_id, revision, snapshot, updated_at, reason)
    SELECT $1, $2, $3, $4, $5 WHERE EXISTS (
      SELECT 1 FROM cloud_current c WHERE c.user_id = $1 AND c.revision = $6
    )`,
  updateLegacyCurrent: `UPDATE cloud_current SET revision = $1, snapshot = $2, updated_at = $3,
    mutation_id = $4, request_hash = $5 WHERE user_id = $6 AND revision = $7 RETURNING revision`,
  insertLegacyReceipt: `INSERT INTO cloud_mutations(
    user_id, mutation_id, request_hash, revision, updated_at
  ) VALUES ($1, $2, $3, $4, $5)
    ON CONFLICT (user_id, mutation_id) DO NOTHING RETURNING revision`,
  verifyShadowWrite: `SELECT
    EXISTS (SELECT 1 FROM account_current c WHERE c.account_id = $1 AND c.revision = $2
      AND c.snapshot = $3 AND c.mutation_id = $4 AND c.request_hash = $5) AS v2_current,
    (($10 = 'account-v1' AND EXISTS (SELECT 1 FROM account_mutation_protocols p WHERE p.account_id = $1 AND p.mutation_id = $4
      AND p.legacy_key = $11 AND p.mapping_version = 'account-legacy-v1' AND p.account_request_hash = $5 AND p.legacy_request_hash = $7
      AND p.revision = $2 AND p.updated_at = $8)) OR ($10 = 'legacy-user-v1' AND NOT EXISTS (
      SELECT 1 FROM account_mutation_protocols p WHERE p.account_id = $1 AND p.mutation_id = $4))) AS sidecar,
    EXISTS (SELECT 1 FROM cloud_current c WHERE c.user_id = $6 AND c.revision = $2
      AND c.snapshot = $3 AND c.mutation_id = $4 AND c.request_hash = $7) AS legacy_current,
    EXISTS (SELECT 1 FROM cloud_history h WHERE h.user_id = $6 AND h.revision = $2
      AND h.snapshot = $3 AND h.reason = $9) AS legacy_history,
    EXISTS (SELECT 1 FROM cloud_mutations m WHERE m.user_id = $6 AND m.mutation_id = $4
      AND m.request_hash = $7 AND m.revision = $2) AS legacy_receipt`,
  verifyExclusiveWrite: `SELECT
    NOT EXISTS (SELECT 1 FROM account_mutation_protocols p WHERE p.account_id = $1 AND p.mutation_id = $2) AS no_sidecar,
    NOT EXISTS (SELECT 1 FROM cloud_mutations m WHERE m.user_id = $3 AND m.mutation_id = $2) AS no_legacy_receipt`,
  pruneLegacyHistory: `DELETE FROM cloud_history WHERE user_id = $1 AND revision NOT IN (
    SELECT revision FROM cloud_history WHERE user_id = $1 ORDER BY revision DESC LIMIT 50
  )`,
  pruneHistory: `DELETE FROM account_history WHERE account_id = $1 AND revision NOT IN (
    SELECT revision FROM account_history WHERE account_id = $1 ORDER BY revision DESC LIMIT 50
  )`,
  readAcceptedResult: `SELECT h.account_id AS account_ref, h.revision, h.updated_at,
    m.mutation_id, m.request_hash, h.snapshot
    FROM account_mutations m
    LEFT JOIN account_history h ON h.account_id = m.account_id AND h.revision = m.revision
    WHERE m.account_id = $1 AND m.mutation_id = $2`,
  fenceGeneration: `UPDATE migration_ledger SET data_generation = data_generation + 1,
    updated_at = $1 WHERE account_id = $2 AND migration_name = $3 AND data_generation = $4 AND state = 'verified'
    RETURNING data_generation`,
} as const);

export type PostgresStatementName = keyof typeof POSTGRES_SQL;
