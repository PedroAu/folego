import { sql } from 'drizzle-orm';
import { check, foreignKey, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const cloudCurrent = sqliteTable('cloud_current', {
  userId: text('user_id').primaryKey().notNull(),
  revision: integer('revision').notNull(),
  snapshot: text('snapshot').notNull(),
  updatedAt: text('updated_at').notNull(),
  mutationId: text('mutation_id').notNull(),
  requestHash: text('request_hash').notNull(),
}, table => [check('cloud_current_revision_positive', sql`${table.revision} > 0`)]);

export const cloudHistory = sqliteTable('cloud_history', {
  userId: text('user_id').notNull(),
  revision: integer('revision').notNull(),
  snapshot: text('snapshot').notNull(),
  updatedAt: text('updated_at').notNull(),
  reason: text('reason', { enum: ['save', 'migration', 'import', 'restore'] }).notNull(),
}, table => [primaryKey({ columns: [table.userId, table.revision] }), check('cloud_history_revision_positive', sql`${table.revision} > 0`)]);

// Small immutable receipts contain no financial snapshot. Retention of history
// must never allow an old mutation UUID to create a second effect.
export const cloudMutations = sqliteTable('cloud_mutations', {
  userId: text('user_id').notNull(),
  mutationId: text('mutation_id').notNull(),
  requestHash: text('request_hash').notNull(),
  revision: integer('revision').notNull(),
  updatedAt: text('updated_at').notNull(),
}, table => [primaryKey({ columns: [table.userId, table.mutationId] }), check('cloud_mutations_revision_positive', sql`${table.revision} > 0`)]);


// SAAS-01: additive internal ownership. The legacy tables remain untouched.
export const accounts = sqliteTable('accounts', {
  id: text('id').primaryKey().notNull(),
  status: text('status').notNull(), locale: text('locale').notNull(), currency: text('currency').notNull(), timezone: text('timezone').notNull(),
  createdAt: text('created_at').notNull(), updatedAt: text('updated_at').notNull(),
}, table => [check('accounts_status', sql`${table.status} IN ('active', 'suspended', 'deletion_pending')`)]);

export const authIdentities = sqliteTable('auth_identities', {
  id: text('id').primaryKey().notNull(),
  accountId: text('account_id').notNull().references(() => accounts.id, { onDelete: 'restrict' }),
  provider: text('provider').notNull(), subject: text('subject').notNull(),
  emailVerified: integer('email_verified').notNull(), createdAt: text('created_at').notNull(), updatedAt: text('updated_at').notNull(),
}, table => [uniqueIndex('auth_identities_provider_subject').on(table.provider, table.subject), index('auth_identities_account').on(table.accountId),
  check('auth_identities_verified', sql`${table.emailVerified} IN (0, 1)`)]);

export const accountCurrent = sqliteTable('account_current', {
  accountId: text('account_id').primaryKey().notNull().references(() => accounts.id, { onDelete: 'restrict' }),
  revision: integer('revision').notNull(), snapshot: text('snapshot').notNull(), updatedAt: text('updated_at').notNull(),
  mutationId: text('mutation_id').notNull(), requestHash: text('request_hash').notNull(),
}, table => [check('account_current_revision_positive', sql`${table.revision} > 0`)]);

export const accountHistory = sqliteTable('account_history', {
  accountId: text('account_id').notNull().references(() => accounts.id, { onDelete: 'restrict' }),
  revision: integer('revision').notNull(), snapshot: text('snapshot').notNull(), updatedAt: text('updated_at').notNull(), reason: text('reason').notNull(),
}, table => [primaryKey({ columns: [table.accountId, table.revision] }), check('account_history_revision_positive', sql`${table.revision} > 0`),
  check('account_history_reason', sql`${table.reason} IN ('save', 'migration', 'import', 'restore')`)]);

export const accountMutations = sqliteTable('account_mutations', {
  accountId: text('account_id').notNull().references(() => accounts.id, { onDelete: 'restrict' }),
  mutationId: text('mutation_id').notNull(), requestHash: text('request_hash').notNull(), revision: integer('revision').notNull(), updatedAt: text('updated_at').notNull(),
  hashVersion: text('hash_version').notNull().default('account-v1'),
}, table => [primaryKey({ columns: [table.accountId, table.mutationId] }), check('account_mutations_revision_positive', sql`${table.revision} > 0`),
  check('account_mutations_hash_version', sql`${table.hashVersion} IN ('legacy-user-v1', 'account-v1')`)]);

export const migrationLedger = sqliteTable('migration_ledger', {
  migrationName: text('migration_name').notNull(), legacyKey: text('legacy_key').notNull(),
  accountId: text('account_id').notNull().references(() => accounts.id, { onDelete: 'restrict' }),
  state: text('state').notNull(), runId: text('run_id').notNull(), manifest: text('manifest'),
  sourceHash: text('source_hash'), targetHash: text('target_hash'), updatedAt: text('updated_at').notNull(),
  dataGeneration: integer('data_generation').notNull().default(0),
  rollbackAudit: text('rollback_audit'), shadowState: text('shadow_state').notNull().default('consistent'),
}, table => [primaryKey({ columns: [table.migrationName, table.legacyKey] }), uniqueIndex('migration_ledger_account').on(table.accountId, table.migrationName),
  check('migration_ledger_generation', sql`${table.dataGeneration} >= 0 AND ${table.dataGeneration} <= 9007199254740991`),
  check('migration_ledger_shadow', sql`${table.shadowState} IN ('consistent', 'unverified')`),
  check('migration_ledger_state', sql`${table.state} IN ('preparing', 'verified', 'rolling_back', 'rolled_back')`)]);


// Technical atomic abuse buckets; keys contain only pseudonymous digests.
export const rateLimitBuckets = sqliteTable('rate_limit_buckets', {
  bucketKey: text('bucket_key').primaryKey().notNull(), hits: integer('hits').notNull(), expiresAt: integer('expires_at').notNull(),
}, table => [index('rate_limit_buckets_expiry').on(table.expiresAt), check('rate_limit_buckets_hits', sql`${table.hits} > 0`), check('rate_limit_buckets_expiry_positive', sql`${table.expiresAt} > 0`)]);

// Immutable protocol correspondence; no financial payload and no FK to retained history.
export const accountMutationProtocols = sqliteTable('account_mutation_protocols', {
  accountId: text('account_id').notNull(), mutationId: text('mutation_id').notNull(),
  legacyKey: text('legacy_key').notNull(), mappingVersion: text('mapping_version').notNull(),
  accountRequestHash: text('account_request_hash').notNull(), legacyRequestHash: text('legacy_request_hash').notNull(),
  revision: integer('revision').notNull(), updatedAt: text('updated_at').notNull(),
}, table => [primaryKey({ columns: [table.accountId, table.mutationId] }),
  foreignKey({ columns: [table.accountId, table.mutationId], foreignColumns: [accountMutations.accountId, accountMutations.mutationId] }).onDelete('restrict'),
  check('account_mutation_protocols_mapping', sql`${table.mappingVersion} = 'account-legacy-v1'`),
  check('account_mutation_protocols_revision', sql`${table.revision} > 0`),
  check('account_mutation_protocols_account_hash', sql`length(${table.accountRequestHash}) = 64 AND ${table.accountRequestHash} NOT GLOB '*[^0-9a-f]*'`),
  check('account_mutation_protocols_legacy_hash', sql`length(${table.legacyRequestHash}) = 64 AND ${table.legacyRequestHash} NOT GLOB '*[^0-9a-f]*'`),
  check('account_mutation_protocols_date', sql`julianday(${table.updatedAt}) IS NOT NULL`),
  check('account_mutation_protocols_key', sql`json_valid(${table.legacyKey}) AND length(${table.legacyKey}) > 0`),
]);
