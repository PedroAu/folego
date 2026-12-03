# SAAS-01 T15 — isolated review candidate

This directory is a disposable local candidate, not the active application. Patch revision: **folego-braces-depth-v2**, upstream identity **braces@3.0.3**. The upstream advisory **GHSA-vfj7-8cjw-p6xm remains open**. No dependency was renamed and no audit result is suppressed. The original v1 vendor artifact remains byte-identical under `patches/braces-depth-v1/`.

Upstream source, full MIT license, attributed diff, locked tarball integrity, original/final SHA-256 sets and fixed limit rationale for the effective revision live in `patches/braces-depth-v2/`. That integrity is copied from the lock; initial candidate preparation used the verified locally installed source, without a tarball download. The application lock remains byte-identical to the initial snapshot.

Operate from this directory:

```sh
npm run patch:apply
npm run patch:verify
npm run test:braces
npm run lint
npm run typecheck
npm test
npm run build
```

`dev`, `dev:local`, `build`, `build:hosted`, `build:local`, `start`, `lint`, `typecheck` and `test` delegate their preserved original commands through `scripts/braces-entry.mjs`. It verifies the full distribution hashes of every discovered braces copy and the micromatch used by the actual dynamic-import fast-glob, then holds an exclusive patch lock until the command exits. Patch absence, corruption, mixed/partial state, unknown identity or lock drift fails before spawning the tool. The wrapper uses an environment allowlist, isolated XDG config/cache paths, empty npm user/global configs, and VITE_HOSTED_BUILD=1; HOME and CODEX_HOME are not reassigned. Direct arbitrary binaries or scripts outside these guarded npm entrypoints are outside this guarantee. The wrapper's timeout is finite and failure propagates.

Reinstallation is explicit and offline:

```sh
FOLEGO_OFFLINE_NPM_CACHE=/absolute/path/to/already-available/npm-cache npm run install:ci
```

The installer runs `npm ci --offline --ignore-scripts` against the unchanged lock, then applies and verifies under the same exclusive lock. No automatic network fallback occurs. If someone instead runs `npm ci --ignore-scripts` directly, they must run `npm run patch:apply` and `npm run patch:verify` before the guarded entrypoints can work. First installation failures must be retained in QA evidence. Lifecycle scripts are intentionally skipped; native/prebuilt dependency availability is independently demonstrated by the gates/build.

The patch stages all replacements and checks hashes before any swap. Normal failures restore original directories. A killed process can retain `.braces-depth-v2.lock`, intentionally blocking protected tools. Inspect processes and recorded stage directories before manual recovery; do not remove an active lock. Removing this candidate restores nothing in the active package because that package was never modified.

Mandatory limits are 64 parser containers (brace or paren), 65 AST child edges including leaves, 32768 AST visits, 65 queue child edges, 32768 entries shared by the distinct queue roots in one validation, 65 parent steps per chain in expand, and 65536 combined visits across the AST, parent chains and queues. Thus a flat queue with 32768 primitive entries is accepted and 32769 is rejected; queue containers themselves do not consume the entry budget. Shared subarrays are permitted when acyclic, and each traversed occurrence consumes the budget. Unsupported structures reject with the constant BRACES_COMPLEXITY_LIMIT message, without raw input or partial output. AST value, type and flags accept primitive data only. Children and queues use plain arrays with the standard iteration and concatenation behavior; queues accept primitive leaves. Inherited semantic properties, accessors, executable/coercible objects and cycles fail during preflight before the walker can mutate the AST. Existing maxLength=10000 and upstream rangeLimit behavior are retained. This addresses the known deep-recursion defect; it does not claim to bound every combinatorial expansion, proxy traps, memory consumption or other denial-of-service class.

`npm run test:braces` executes `tests/braces-patch.test.mjs` and `tests/braces-value-queue.test.mjs` serially. The first suite runs deterministic differential compatibility, boundaries, direct lib AST checks, patched-only known-regression subprocesses, effective micromatch/fast-glob paths and guard failure tests. The second suite blocks on queue depth/width boundaries, inherited/accessor rejection without getter execution, constant errors, no-mutation failures and large queues generated after preflight. The frozen vulnerable baseline is used only on shallow accepted inputs; it is never rerun on the preserved security regression. `tests/braces-vinext-fixture.mjs` adds actual Vinext configuration/dynamic-require checks and failure propagation. The existing 9999-char/4999-depth baseline failure is preserved at `outputs/financas-pessoais/qa/saas-01-braces-candidate/` in the repository.

Evidence and pending gates: `outputs/financas-pessoais/qa/saas-01-braces-patch-checkpoint/`. Full gates, Node22 coverage, raw audits, independent QA and release acceptance are separate fields; focused tests do not establish them. No production, external provider, user data, publication or runtime routing action is authorized by this candidate.
