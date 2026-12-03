# Q1 Linux arm64 dependency preparation

Status: **dependency ready only**. This artifact does not assert Q1 PASS and does not run product lint, typecheck, tests, build, or deployment.

## Provenance

- Source manifests: only `package.json` and `package-lock.json` from the Fôlego app were copied into `input/`; their SHA-256 values are fixed in `prepare.py` and recorded in `install-result.json`.
- Image: `node:22.23.5-bookworm-slim`, Linux arm64, immutable image ID in `install-result.json`. Verified toolchain: Node v22.23.5, npm 10.9.9.
- Installation: `npm ci --ignore-scripts --no-audit --no-fund`; exact Docker argument vector, exit code, timestamps, image ID, and hashes are in `install-result.json`; complete output is in `npm-ci.log`.
- The container had no app source, secrets, host home, or Docker socket mount. It used private `input/` and `cache/` mounts, a read-only root filesystem, dropped capabilities, `no-new-privileges`, a non-root user, and memory, CPU, and PID limits.
- The lockfile's resolved URLs all use `registry.npmjs.org`. Network was enabled only for `npm ci`; scripts were disabled, so package lifecycle scripts did not run. Docker bridge networking did not enforce a host-level domain allowlist.
- `input/node_modules/` is the installed Linux arm64 dependency tree. `cache/` is the private npm download cache and is not needed for offline product gates.

## Verification

`verification.json` records hashes, installed native package versions and AArch64 ELF binary hashes, and exact Docker commands and results for network-disabled checks. The checks passed for Node/npm versions, `npm ls --depth=0`, `esbuild` and `workerd` binaries, and loading `sharp`, `lightningcss`, `@tailwindcss/oxide`, `rolldown`, and Next SWC. No Darwin package from the lockfile was installed.

Use `input/node_modules/` with the matching manifest hashes and the recorded image ID for later Q1 gates. Run those gates with Docker `--network none`. The lifecycle scripts skipped during installation could matter to other packages; the checks above establish only dependency readiness for the packages exercised.
