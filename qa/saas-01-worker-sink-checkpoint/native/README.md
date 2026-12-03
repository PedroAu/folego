# Attempt 5 Darwin helper — disconnected source only

Story SAAS-01. This C11 library source has no main, loader, transport, npm hook,
installer, signer, key ceremony, shell, network, generic path or generic syscall
RPC. No native compiler, linker, helper, signing or installation was run.
Static review does not prove ABI, compilability or native correctness.

`a5_session`/identity/registry are private bounded POD, never serialized raw.
The future owner must establish a private session token, nonzero generation,
monotonic epoch and immutable 20-second deadline through a reviewed boundary.
There is no operational implementation of that boundary in this increment.
Reinitialization is only valid on fresh storage after prior session retirement;
this source cannot establish globally monotonic generation across restarts.

Wire v1: BE32 length (body <=16384), version byte, opcode byte, BE32 sequence,
32-byte session, BE32 opaque registry slot, BE64 generation, BE16 payload length,
then exact opcode payload. No pointer, raw descriptor, native endian, padding,
PID, path, errno, key or signer is sent. Response: BE32 body length, version,
opcode, BE32 matching sequence, status byte, optional BE32 slot + BE64 generation.
There is one terminal response per request, one outstanding request, no replay,
no frame recovery after partial EOF, extras, unknown opcode or invalid length.
64 requests/session, 1 MiB per direction, 64 handles (no slot reuse), 256 ledger
entries and 4096 FDs per observation are hard upper bounds. Reaching an inventory
bound without completeness gives INCONCLUSIVE. No deadline renewal is allowed.
Transport/EOF accumulation, response identity/duplicate detection on the parent,
and externally established antirollback generation remain future gated work.

OS call surface present in source: open of literal `/`, openat of the closed
trust ancestry/files or fixed owned components; fstat; fstatat with
AT_SYMLINK_NOFOLLOW; fcntl F_GETFD for this helper's descriptors; mkdirat 0700;
exclusive receipt create 0600; bounded write; fsync; observed close; unlinkat
behind the presently closed writer-exclusion gate; proc_pidinfo for an explicitly
bound target. All descriptors require NOFOLLOW/CLOEXEC. Receipt is retained on
all failures; no unlink/retry/rename/overwrite path targets receipt.

This source is deliberately incomplete as an operational capability. It does
not establish ACL/mount/admin trust facts, read installed trust bytes, create an
approved owned root, expose an operational ledger, grant writer exclusion or
quiescence, bind a target process epoch or prove complete FD identity inspection.
No function grants exclusive/quiescent ownership; therefore native deletion and
receipt creation remain unavailable in this source. compare-and-delete is not atomic:
fstatat followed by unlinkat cannot defeat a concurrent writer of the same UID.
A separately reviewed exclusion mechanism is required before that gate can open.
Inventory returns UNAVAILABLE/INCONCLUSIVE; helper self-inventory cannot prove
Node probe descriptors, and equal snapshots do not prove absence of transient FDs.
The dispatcher currently models status/handle responses, not identity payloads.
No response is evidence of authorization, installation, durable consumption or
cleanup completeness in a real process. All JS wrappers remain unavailable.

Future work needs separately authorized, pinned SDK/Clang/target/build flags,
source and artifact manifests, native tests, memory/overflow/lifetime review and
sanitizers; ABI checks; immutable admin installation/antirollback; signing identity,
designated requirements, entitlements, distribution/notarization review; target
rendezvous/FD feasibility; and independent QA before any smoke or wiring.
There are intentionally no runnable build or installation commands here.
