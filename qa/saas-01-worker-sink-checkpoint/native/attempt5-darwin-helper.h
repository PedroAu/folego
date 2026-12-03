#ifndef ATTEMPT5_DARWIN_HELPER_H
#define ATTEMPT5_DARWIN_HELPER_H
/* C11 internal library SOURCE ONLY. POD is private memory, never wire bytes.
 * No main, loader, launcher, signer, installer, transport or public ABI claim. */
#include <stdint.h>
#include <stddef.h>

#define A5_VERSION 1u
#define A5_MAX_BODY 16384u
#define A5_MAX_FRAMES 64u
#define A5_MAX_DIRECTION_BYTES 1048576u
#define A5_MAX_HANDLES 64u
#define A5_MAX_ENTRIES 256u
#define A5_MAX_FDS 4096u
#define A5_TOKEN_BYTES 32u
#define A5_COMPONENT_BYTES 255u
#define A5_REQUEST_FIXED 52u
#define A5_RESPONSE_FIXED 7u
#define A5_TOTAL_BUDGET_NS UINT64_C(20000000000)

/* Unknown enum values seal the session. No generic syscall or path opcode. */
typedef enum {
    A5_OPEN_ROOT = 1, A5_OPEN_DIRECTORY_COMPONENT_AT = 2,
    A5_OPEN_REGULAR_AT = 3, A5_FSTAT_IDENTITY = 4,
    A5_FSTATAT_IDENTITY_NOFOLLOW = 5, A5_REVALIDATE_HANDLE = 6,
    A5_MKDIR_OWNED_AT = 7, A5_CREATE_RECEIPT_EXCLUSIVE_AT = 8,
    A5_WRITE_ALL_BOUNDED = 9, A5_FSYNC_OWNED_FILE = 10,
    A5_FSYNC_PARENT_DIRECTORY = 11, A5_CLOSE_OBSERVED = 12,
    A5_ENUMERATE_OWNED_EXACT = 13, A5_UNLINK_OWNED_LEAF_AT = 14,
    A5_REMOVE_OWNED_DIRECTORY_AT = 15, A5_INVENTORY_TARGET_FDS = 16,
    A5_INSPECT_TARGET_FD = 17, A5_OBSERVE_TARGET_IDENTITY = 18
} a5_opcode;
typedef enum {
    A5_OK = 0, A5_BLOCKED = 1, A5_UNAVAILABLE = 2,
    A5_INCONCLUSIVE = 3, A5_REPLAY = 4, A5_DURABILITY_UNKNOWN = 5
} a5_status;
typedef enum {
    A5_ROLE_EMPTY = 0, A5_ROLE_ROOT = 1, A5_ROLE_TRUST_DIRECTORY = 2,
    A5_ROLE_TRUST_FILE = 3, A5_ROLE_OWNED_DIRECTORY = 4,
    A5_ROLE_OWNED_LEAF = 5, A5_ROLE_RECEIPT = 6
} a5_role;

typedef struct {
    uint64_t device, inode, size;
    uint64_t mtime_seconds, ctime_seconds;
    uint32_t mtime_nanoseconds, ctime_nanoseconds;
    uint32_t type, uid, gid, mode, nlink;
} a5_identity;
/* Registry/session layouts are private to the implementation source. */
typedef struct a5_session a5_session;

/* Owner would supply a privately established session and monotonic epoch.
 * This source has no ceremony or transport to establish them operationally. */
a5_status a5_session_init(a5_session *state, const uint8_t token[A5_TOKEN_BYTES],
                          uint64_t generation, uint64_t started_ns);
/* Complete frame only: BE32 length + fixed byte fields + bounded body.
 * No partial-frame recovery. out_used zero on failure; never raw errno. */
a5_status a5_dispatch_frame(a5_session *state, const uint8_t *input,
                             size_t input_length, uint8_t *output,
                             size_t output_capacity, size_t *out_used,
                             uint64_t observed_monotonic_ns);
void a5_session_seal(a5_session *state);
#endif
