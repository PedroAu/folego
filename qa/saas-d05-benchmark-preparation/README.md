# D-05 benchmark preparation (B0+B1)

Status: `SOURCE_PREPARED_NOT_EXECUTED`.

This subtree contains disconnected, import-inert source material for a future
comparison between the current D1 baseline and a generic PostgreSQL target.
It does not select Supabase, Neon, Hyperdrive, a plan, region or provider.

## Authority boundary

- B0+B1 authorise source preparation and static review only.
- Nothing here may connect to a database, network, provider, environment,
  credential store or production module.
- No file is an executable CLI. Importing a module must not open resources,
  evaluate SQL, create timers/listeners or read environment variables.
- `run-authorization.template.json` starts ungranted and cannot grant itself.
- Tests are source material only. They have not been imported or executed.
- B2 (resources), B3 (commands/runs) and B4 (ADR/migration/rollout) require
  independent, explicit authorisation.

## Source map

| Area | Purpose |
| --- | --- |
| `src/contracts.ts` | Closed types and injected ports |
| `src/harness.ts` | Pure plan validation and scenario dispatch |
| `src/adapters/*` | D1/PostgreSQL adapters with injected transports |
| `src/sql/*` | Parameterised statement catalogues |
| `sql/*` | Synthetic DDL text, never applied in B0+B1 |
| `src/fixtures.ts` | Deterministic synthetic A/B fixtures |
| `src/scenarios.ts` | Finite semantic schedules |
| `src/oracles.ts` | Independent expected/observed comparisons |
| `tests/*` | Future B3 test sources, not executed here |
| `result.schema.json` | Closed future evidence envelope |
| `protocol.md` | Method, hard failures and comparability rules |

## Import-inert rule

Factories accept transports and clocks explicitly. There is no driver import,
binding discovery, connection string, `process.env`, dynamic import, `main`,
shebang, listener, watcher, cron, subprocess, socket, fetch or auto-run.

## Honest handoff

Static source review can show that forbidden capabilities are absent from these
bytes. `src/` contains no filesystem port; `tests/redaction.test.ts` contains a
local, subtree-delimited JSON read that may occur only in a separately authorised
B3 test run. It cannot prove engine transactions, network isolation, rollback,
performance, cost, availability, backup, restore or DR. Unsupported capability
stays `UNSUPPORTED` or `NOT_MEASURED`; it is never converted to PASS.

Shadow ON is a distinct atomic source path: it prepares v2 current/history/
receipt, immutable sidecar and legacy `cloud_current/cloud_history/
cloud_mutations` in the same adapter unit. Shadow OFF asserts that neither
sidecar nor legacy receipt was emitted for the new mutation.
