# Q1 container guard — synthetic containment checkpoint

Date: 2026-12-02. Status: **synthetic containment observed; Q1 product gate not executed**.

The one-shot `synthetic_q1_guard.py` ran only a disposable fixture in the
locally pinned Linux arm64 image `sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb`.
No product source, `node_modules`, Gate B/auth path, secrets, host home, or
Docker socket was mounted. The script and evidence SHA-256 are respectively
`970a181e2413f42ae9e63e21b5ba90a40d8a64d285974d0cc17c5784c59abaf9`
and `c3ce924e1318745d534194c7bfeb631173505990b17233f9c286a431ab86602b`.

## Observed

- Docker's live inspect reported `NetworkMode=none`, read-only root filesystem,
  all capabilities dropped, `no-new-privileges`, user `65534:65534`, PID and
  memory limits, exactly one read-only `/input` fixture bind and one writable
  `/output` fixture bind. `/tmp` and `/home/nobody` were separate 16 MiB tmpfs
  mounts with `noexec,nosuid`; `HOME`, `TMPDIR`, and npm cache pointed there.
- Parent, child, and grandchild read the allowed fixture, could not see the
  unmounted forbidden sibling, could not write to `/input`, and wrote only
  their three expected `/output` files plus temporary files in `/tmp`.
- Each depth saw only `lo` and no non-loopback route; its outbound connection
  to documentation address `198.51.100.1` failed with `ENETUNREACH`. Loopback
  bind worked. **Wildcard bind to `0.0.0.0` also worked**; the policy prevents
  external routing, not the wildcard bind syscall.
- The container exited 0, `docker container inspect` after exit failed as
  expected for `--rm`, and the synthetic fixture was removed. Full stdout,
  stderr, Docker argv, live applied-policy summary, write-set, and lifecycle
  observations are in `synthetic-q1-guard-evidence.json`.

## Boundary before operational Q1

1. Freeze a Q0-produced source tree with source-before/copy/source-after hashes,
   exact file manifest, Gate B enumeration, and independent QA. Bind only that
   read-only source tree and the QA-approved Linux dependency tree. Match their
   package and lockfile hashes, image ID, and mount targets before the first
   npm command. The current synthetic run did not test those bytes or their
   dynamic read closure.
2. Decide the literal network policy. If the acceptance criterion requires
   rejecting `bind(0.0.0.0)`, this Docker profile is insufficient. If it
   requires preventing external egress, `--network none` plus the observed
   namespace and failed external connection is a candidate, subject to QA of
   the actual process tree. A seccomp rule cannot inspect the pointed-to
   `sockaddr` value by ordinary argument filtering; no such rule is claimed.
3. For the real suite, give each of lint, typecheck, and test a fresh output
   directory, 16 MiB or an explicitly reviewed larger private HOME/TMP/npm
   cache, one serial invocation, no retry, fixed deadline, complete logs, live
   Docker inspect, and exact output/write-set inventory. Check npm lifecycle
   needs because the Linux install used `--ignore-scripts`. Verify all
   descendants and container removal after each terminal result. Do not
   reuse this synthetic fixture as a Q1 PASS.

This checkpoint removes one uncertainty about applied container controls and
child/grandchild behavior. It does not approve `GO_QUALITY_SCOPE`, Q0, Q1,
G0, H5/WebKit, AC11/T10, or the SAAS-01 story.
