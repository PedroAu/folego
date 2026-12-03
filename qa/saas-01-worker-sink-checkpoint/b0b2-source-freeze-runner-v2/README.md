# B0b-2 source freeze runner v2 — experimental, operationally locked

This version fixes the v1 receipt and spawn ordering problems with a separate supervisor. It does **not** authorize or run the source freeze. `--operational` exits 2 before opening the source; the supervisor independently rejects non-synthetic ARMED receipts before forking any payload. Only the fixed 22-command synthetic fixture is runnable. `SOURCE_EVIDENCE_FOR_QA` in a synthetic terminal is a test result, never a Gate B pass or commit input.

## Protocol

1. Check the SHA-256 of the five pinned plan/design/QA documents and compare all 22 literal command arrays with the plan block. The operational command digest is included in ARMED. The per-line budget vector has 15 seconds for all but the two 30-second hashes; total budget is 420 seconds and cleanup allowance is 30 seconds.
2. Create an exclusive attempt directory through directory FDs, publish canonical `armed.json` via fsynced temporary file and atomic no-overwrite hard link, fsync the directory, and retain its FD and `(dev,ino,uid,mode)` identity. Receipt reads use the held FD and compare size, SHA-256, owner, mode and inode.
3. Start a separate supervisor bound to the ARMED receipt and runner PID. The supervisor forks a child held at a pipe gate, waits for its new session, publishes `active-NN.json` with PID/PGID and argv hash, then releases the child. Every released invocation has a complete `command-NN.json` with bounded stdout/stderr bytes, hashes, exit/signal, duration and group cleanup result, including a failing invocation. The terminal distinguishes `attempted`, `validatedCount` and only truly uninvoked `omitted` indexes.
4. The supervisor owns the terminal and checks a bounded watched-root snapshot. The runner validates receipt identity/schema/process chain and supervisor exit. Missing, inconsistent or truncated receipts produce an exception and are **indeterminate/no-go**, never success.

## Remaining operational block

Finite watched-root snapshots cannot establish a global write set: writes outside those roots, or writes restored between snapshots, remain invisible. A reviewed macOS Seatbelt policy (or equivalent isolated VM with write-denial and independent audit) must enforce and attest writes for the **same pinned executable/profile/command bytes**, including child and descendant processes. The BSD `stat -f` path and source oracle also require independent host-specific QA; the 22 pathname reads cannot by themselves exclude swap/ABA between calls. An independent QA review must pin the v2 source hashes and approve the complete authority and terminal schema before any real source/header command is considered. There is no unlock flag in this version.

Run focused synthetic checks with `python3 -B test_source_freeze_synthetic.py`. They create only disposable fixtures and do not call Clang, hash the real source/header, or touch the real alias paths.
