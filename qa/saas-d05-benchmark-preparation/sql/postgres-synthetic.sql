-- SOURCE_PREPARED_NOT_EXECUTED. Synthetic isolated PostgreSQL candidate only.
-- A future B3 authorisation must supply an isolated schema and search_path.

-- Historic values remain byte-for-byte text. Candidate DDL must not normalize
-- identifiers, dates, hashes or JSON-shaped legacy keys on copy.
CREATE TABLE cloud_current (user_id text PRIMARY KEY, revision bigint NOT NULL CHECK(revision > 0 AND revision <= 9007199254740991), snapshot text NOT NULL, updated_at text NOT NULL, mutation_id text NOT NULL, request_hash text NOT NULL);
CREATE TABLE cloud_history (user_id text NOT NULL, revision bigint NOT NULL CHECK(revision > 0 AND revision <= 9007199254740991), snapshot text NOT NULL, updated_at text NOT NULL, reason text NOT NULL CHECK(reason IN ('save','migration','import','restore')), PRIMARY KEY(user_id, revision));
CREATE TABLE cloud_mutations (user_id text NOT NULL, mutation_id text NOT NULL, request_hash text NOT NULL, revision bigint NOT NULL CHECK(revision > 0 AND revision <= 9007199254740991), updated_at text NOT NULL, PRIMARY KEY(user_id, mutation_id));

CREATE TABLE accounts (id text PRIMARY KEY, status text NOT NULL CHECK(status IN ('active','suspended','deletion_pending')), locale text NOT NULL, currency text NOT NULL, timezone text NOT NULL, created_at text NOT NULL, updated_at text NOT NULL);
CREATE TABLE auth_identities (id text PRIMARY KEY, account_id text NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT, provider text NOT NULL, subject text NOT NULL, email_verified bigint NOT NULL CHECK(email_verified IN (0,1)), created_at text NOT NULL, updated_at text NOT NULL, UNIQUE(provider, subject));
CREATE INDEX auth_identities_account ON auth_identities(account_id);

CREATE TABLE account_current (account_id text PRIMARY KEY REFERENCES accounts(id) ON DELETE RESTRICT, revision bigint NOT NULL CHECK(revision > 0 AND revision <= 9007199254740991), snapshot text NOT NULL, updated_at text NOT NULL, mutation_id text NOT NULL, request_hash text NOT NULL);
CREATE TABLE account_history (account_id text NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT, revision bigint NOT NULL CHECK(revision > 0 AND revision <= 9007199254740991), snapshot text NOT NULL, updated_at text NOT NULL, reason text NOT NULL CHECK(reason IN ('save','migration','import','restore')), PRIMARY KEY(account_id, revision));
CREATE TABLE account_mutations (account_id text NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT, mutation_id text NOT NULL, request_hash text NOT NULL, revision bigint NOT NULL CHECK(revision > 0 AND revision <= 9007199254740991), updated_at text NOT NULL, hash_version text NOT NULL DEFAULT 'account-v1' CHECK(hash_version IN ('legacy-user-v1','account-v1')), PRIMARY KEY(account_id, mutation_id));

CREATE TABLE migration_ledger (migration_name text NOT NULL, legacy_key text NOT NULL, account_id text NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT, state text NOT NULL CHECK(state IN ('preparing','verified','rolling_back','rolled_back')), run_id text NOT NULL, manifest text, source_hash text, target_hash text, updated_at text NOT NULL, data_generation bigint NOT NULL DEFAULT 0 CHECK(data_generation BETWEEN 0 AND 9007199254740991), rollback_audit text, shadow_state text NOT NULL DEFAULT 'consistent' CHECK(shadow_state IN ('consistent','unverified')), PRIMARY KEY(migration_name, legacy_key), UNIQUE(account_id, migration_name));
CREATE TABLE rate_limit_buckets (bucket_key text PRIMARY KEY, hits bigint NOT NULL CHECK(hits > 0 AND hits <= 9007199254740991), expires_at bigint NOT NULL CHECK(expires_at > 0 AND expires_at <= 9007199254740991));
CREATE INDEX rate_limit_buckets_expiry ON rate_limit_buckets(expires_at);

CREATE TABLE account_mutation_protocols (account_id text NOT NULL, mutation_id text NOT NULL, legacy_key text NOT NULL CHECK(length(legacy_key) > 0 AND legacy_key::jsonb IS NOT NULL), mapping_version text NOT NULL CHECK(mapping_version = 'account-legacy-v1'), account_request_hash text NOT NULL CHECK(account_request_hash ~ '^[0-9a-f]{64}$'), legacy_request_hash text NOT NULL CHECK(legacy_request_hash ~ '^[0-9a-f]{64}$'), revision bigint NOT NULL CHECK(revision > 0 AND revision <= 9007199254740991), updated_at text NOT NULL, PRIMARY KEY(account_id, mutation_id), FOREIGN KEY(account_id, mutation_id) REFERENCES account_mutations(account_id, mutation_id) ON DELETE RESTRICT);
