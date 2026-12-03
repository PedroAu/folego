# Synthetic SQL catalogues

Status: `SOURCE_PREPARED_NOT_EXECUTED`.

SELECT/RETURNING domain projections consistently expose snake_case. Adapters
consume unknown rows through shared closed mappers rather than treating generic
TypeScript query annotations as runtime conversion. PostgreSQL bigint decimal
text is accepted only within the safe-integer range; D1 requires safe numeric
integers. Singleton cardinality, rowCount, nulls and exact keys are checked before
domain values are used. Accepted-result LEFT JOIN pruning requires exactly one
row with matching receipt provenance and an entirely null history side; zero,
duplicate or partial-null rows fail as integrity/storage issues. D1 fence uses
RETURNING data_generation and requires one safe expected generation; explicit
zero rows is stale, while absent row evidence or duplicate/wrong values fail.
Both identity queries explicitly coalesce an absent ledger
generation to zero; write authority still requires a unique verified ledger join.

These files are review inputs for isolated future benchmark databases. They are
not product migrations and must never be passed to Drizzle, Wrangler, a provider
CLI or an operational database under B0+B1.

The D1 and PostgreSQL variants model the same 11 logical tables:

`cloud_current`, `cloud_history`, `cloud_mutations`, `accounts`,
`auth_identities`, `account_current`, `account_history`, `account_mutations`,
`migration_ledger`, `rate_limit_buckets`, `account_mutation_protocols`.

Review requirements before any B3 run:

- verify all constraints against the current production journal hash;
- inject a schema namespace/database unique to the approved run;
- use a least-privilege role and an independently approved cleanup plan;
- confirm UTF-8 byte preservation for snapshots and request-hash preimages;
- prove FK, collation, safe-integer, keyset and date semantics;
- keep Hyperdrive cache disabled for the base authority/financial cell;
- never copy pilot or real data into this synthetic schema.

The PostgreSQL source intentionally does not create extensions, roles, users,
databases or network configuration. A future approved environment must decide
how hashing/inspection is provided without mutating stored snapshot bytes.

`d1-synthetic.sql` mirrors the current logical D1 journal domains and does not
silently add date/hash normalization checks. `postgres-synthetic.sql` is a
candidate mapping, but IDs, timestamps, hashes, JSON-shaped legacy keys and
snapshots stay textual so historic bytes can round-trip without UUID,
`timestamptz`, `char` padding or `jsonb` reserialization. Extra normalized
variants require distinct future cells and may not replace this baseline.

The adapter SQL catalogues include legacy shadow statements for current,
history and immutable receipt. These are source templates only: D1 places them
in the same ordered batch as v2/sidecar, while PostgreSQL places them on the same
leased transaction client. Exact bidirectional assertions and the
`AFTER_SHADOW` fault boundary are part of the source contract, not runtime proof.
