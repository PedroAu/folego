/* SOURCE ONLY. No compilation/linking/execution performed in this phase.
 * Allowed OS calls: open/openat, fstat/fstatat, fcntl(F_GETFD), mkdirat,
 * write, fsync, close, unlinkat (guard remains closed), proc_pidinfo.
 * No generic path RPC. Only fixed trust ancestry and owned component roles.
 * Source review does not validate SDK declarations, ABI, memory or races. */
#include "attempt5-darwin-helper.h"
#include <sys/stat.h>
#include <sys/types.h>
#include <fcntl.h>
#include <unistd.h>
#include <errno.h>
#include <string.h>
#include <limits.h>
#include <libproc.h>
#include <sys/proc_info.h>

typedef struct {
    int descriptor; /* private; never sent through IPC */
    uint64_t generation;
    uint32_t parent_slot;
    uint8_t live, role, exclusive, quiescent;
    uint8_t component_length;
    uint8_t component[A5_COMPONENT_BYTES];
    a5_identity identity;
} a5_handle;
struct a5_session {
    uint8_t session[A5_TOKEN_BYTES];
    uint64_t generation, deadline_ns;
    uint32_t next_sequence, frame_count;
    uint32_t incoming_bytes, outgoing_bytes;
    uint8_t sealed, busy, receipt_attempted;
    int target_pid; /* private, unbound in this disconnected source */
    uint64_t target_epoch;
    a5_handle handles[A5_MAX_HANDLES];
};

static uint32_t a5_be32(const uint8_t *p) {
    return ((uint32_t)p[0] << 24) | ((uint32_t)p[1] << 16)
        | ((uint32_t)p[2] << 8) | (uint32_t)p[3];
}
static uint64_t a5_be64(const uint8_t *p) {
    return ((uint64_t)a5_be32(p) << 32) | (uint64_t)a5_be32(p + 4);
}
static void a5_put32(uint8_t *p, uint32_t v) {
    p[0] = (uint8_t)(v >> 24); p[1] = (uint8_t)(v >> 16);
    p[2] = (uint8_t)(v >> 8); p[3] = (uint8_t)v;
}
static void a5_put64(uint8_t *p, uint64_t v) {
    a5_put32(p, (uint32_t)(v >> 32)); a5_put32(p + 4, (uint32_t)v);
}
static int a5_equal_token(const uint8_t *a, const uint8_t *b) {
    uint8_t different = 0;
    for (size_t i = 0; i < A5_TOKEN_BYTES; ++i) different |= a[i] ^ b[i];
    return different == 0;
}
static int a5_identity_from_stat(const struct stat *st, a5_identity *id) {
    if (st->st_dev < 0 || st->st_size < 0 || st->st_mtimespec.tv_sec < 0 || st->st_ctimespec.tv_sec < 0
        || st->st_mtimespec.tv_nsec < 0 || st->st_mtimespec.tv_nsec >= 1000000000
        || st->st_ctimespec.tv_nsec < 0 || st->st_ctimespec.tv_nsec >= 1000000000
        || (!S_ISREG(st->st_mode) && !S_ISDIR(st->st_mode))) return 0;
    memset(id, 0, sizeof(*id));
    id->device = (uint64_t)st->st_dev; id->inode = (uint64_t)st->st_ino;
    id->size = (uint64_t)st->st_size;
    id->mtime_seconds = (uint64_t)st->st_mtimespec.tv_sec;
    id->ctime_seconds = (uint64_t)st->st_ctimespec.tv_sec;
    id->mtime_nanoseconds = (uint32_t)st->st_mtimespec.tv_nsec;
    id->ctime_nanoseconds = (uint32_t)st->st_ctimespec.tv_nsec;
    id->type = (uint32_t)(st->st_mode & S_IFMT);
    id->uid = (uint32_t)st->st_uid; id->gid = (uint32_t)st->st_gid;
    id->mode = (uint32_t)(st->st_mode & 07777); id->nlink = (uint32_t)st->st_nlink;
    return 1;
}
static int a5_same_identity(const a5_identity *a, const a5_identity *b) {
    /* Explicit fields, not struct memcmp/padding and never atime. */
    return a->device == b->device && a->inode == b->inode && a->size == b->size
        && a->mtime_seconds == b->mtime_seconds && a->ctime_seconds == b->ctime_seconds
        && a->mtime_nanoseconds == b->mtime_nanoseconds && a->ctime_nanoseconds == b->ctime_nanoseconds
        && a->type == b->type && a->uid == b->uid && a->gid == b->gid
        && a->mode == b->mode && a->nlink == b->nlink;
}
static int a5_cloexec(int descriptor) {
    int flags = fcntl(descriptor, F_GETFD);
    return flags >= 0 && (flags & FD_CLOEXEC) != 0;
}
static a5_handle *a5_lookup(a5_session *s, uint32_t slot, uint64_t generation) {
    if (slot >= A5_MAX_HANDLES || generation != s->generation) return NULL;
    a5_handle *h = &s->handles[slot];
    if (!h->live || h->generation != generation || h->descriptor < 0) return NULL;
    return h;
}
static int a5_revalidate(a5_handle *h) {
    struct stat st; a5_identity current;
    return a5_cloexec(h->descriptor) && fstat(h->descriptor, &st) == 0
        && a5_identity_from_stat(&st, &current) && a5_same_identity(&h->identity, &current);
}
static a5_status a5_register(a5_session *s, int fd, a5_role role, uint32_t parent,
                             const uint8_t *component, size_t length, uint32_t *slot) {
    struct stat st; a5_identity id;
    if (fd < 0 || !a5_cloexec(fd) || fstat(fd, &st) != 0 || !a5_identity_from_stat(&st, &id)
        || length > A5_COMPONENT_BYTES) {
        if (fd >= 0) (void)close(fd);
        return A5_BLOCKED;
    }
    for (uint32_t i = 0; i < A5_MAX_HANDLES; ++i) {
        a5_handle *h = &s->handles[i];
        /* A closed slot retains generation, preventing reuse within session. */
        if (!h->live && h->generation == 0) {
            h->descriptor = fd; h->role = (uint8_t)role; h->parent_slot = parent;
            h->generation = s->generation; h->live = 1; h->identity = id;
            h->exclusive = 0; h->quiescent = 0;
            h->component_length = (uint8_t)length;
            if (length) memcpy(h->component, component, length);
            *slot = i; return A5_OK;
        }
    }
    (void)close(fd); return A5_INCONCLUSIVE;
}
static int a5_component(const uint8_t *p, size_t n, char out[A5_COMPONENT_BYTES + 1u]) {
    if (!n || n > A5_COMPONENT_BYTES || (n == 1 && p[0] == '.')
        || (n == 2 && p[0] == '.' && p[1] == '.')) return 0;
    for (size_t i = 0; i < n; ++i) {
        uint8_t c = p[i];
        if (!((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z')
            || (c >= '0' && c <= '9') || c == '_' || c == '-' || c == '.' || c == ' ')) return 0;
        out[i] = (char)c;
    }
    out[n] = '\0'; return 1;
}
static const char *a5_expected_trust_child(const a5_handle *parent) {
    static const char *const ancestry[] = { "Library", "Application Support", "Folego", "SAAS-01", "attempt5" };
    if (parent->role == A5_ROLE_ROOT) return ancestry[0];
    for (size_t i = 0; i + 1u < sizeof(ancestry) / sizeof(ancestry[0]); ++i) {
        size_t len = strlen(ancestry[i]);
        if (parent->component_length == len && memcmp(parent->component, ancestry[i], len) == 0) return ancestry[i + 1u];
    }
    return NULL;
}
static a5_status a5_open_directory(a5_session *s, a5_handle *parent, uint32_t parent_slot,
                                   const uint8_t *component, size_t length, uint32_t *slot) {
    char name[A5_COMPONENT_BYTES + 1u];
    const char *expected = a5_expected_trust_child(parent);
    if (!expected || !a5_component(component, length, name) || strcmp(expected, name) != 0
        || !a5_revalidate(parent)) return A5_BLOCKED;
    int fd = openat(parent->descriptor, name, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
    return a5_register(s, fd, A5_ROLE_TRUST_DIRECTORY, parent_slot, component, length, slot);
}
static a5_status a5_open_regular(a5_session *s, a5_handle *parent, uint32_t parent_slot,
                                 const uint8_t *component, size_t length, uint32_t *slot) {
    char name[A5_COMPONENT_BYTES + 1u];
    if (parent->role != A5_ROLE_TRUST_DIRECTORY || parent->component_length != 8u
        || memcmp(parent->component, "attempt5", 8u) != 0
        || !a5_component(component, length, name) || !a5_revalidate(parent)
        || (strcmp(name, "trust-root-v1.json") != 0 && strcmp(name, "installation-manifest-v1.json") != 0)) return A5_BLOCKED;
    int fd = openat(parent->descriptor, name, O_RDONLY | O_NOFOLLOW | O_CLOEXEC);
    return a5_register(s, fd, A5_ROLE_TRUST_FILE, parent_slot, component, length, slot);
}
static a5_status a5_entry_identity(a5_session *s, a5_handle *h) {
    if (h->parent_slot >= A5_MAX_HANDLES || !h->component_length) return A5_BLOCKED;
    a5_handle *p = a5_lookup(s, h->parent_slot, s->generation);
    char name[A5_COMPONENT_BYTES + 1u]; struct stat st; a5_identity current;
    if (!p || !a5_component(h->component, h->component_length, name) || !a5_revalidate(p)
        || fstatat(p->descriptor, name, &st, AT_SYMLINK_NOFOLLOW) != 0
        || !a5_identity_from_stat(&st, &current) || !a5_same_identity(&h->identity, &current)) return A5_BLOCKED;
    return A5_OK;
}
static a5_status a5_create_receipt(a5_session *s, a5_handle *parent, uint32_t parent_slot, uint32_t *slot) {
    static const uint8_t name[] = "preflight-consumed-v1.receipt";
    if (s->receipt_attempted) return A5_REPLAY;
    s->receipt_attempted = 1; /* before syscall; retained even on EEXIST/error */
    if (parent->role != A5_ROLE_OWNED_DIRECTORY || !parent->exclusive || !a5_revalidate(parent)) return A5_UNAVAILABLE;
    int fd = openat(parent->descriptor, (const char *)name,
                    O_CREAT | O_EXCL | O_WRONLY | O_NOFOLLOW | O_CLOEXEC, 0600);
    if (fd < 0) return errno == EEXIST ? A5_REPLAY : A5_DURABILITY_UNKNOWN;
    return a5_register(s, fd, A5_ROLE_RECEIPT, parent_slot, name, sizeof(name) - 1u, slot);
}
static a5_status a5_mkdir_owned(a5_handle *parent) {
    if (parent->role != A5_ROLE_OWNED_DIRECTORY || !parent->exclusive || !a5_revalidate(parent)) return A5_UNAVAILABLE;
    /* Literal component only; creation never implies ownership approval. */
    return mkdirat(parent->descriptor, "canary", 0700) == 0 ? A5_UNAVAILABLE : A5_BLOCKED;
}
static a5_status a5_write_receipt(a5_handle *h, const uint8_t *data, size_t count) {
    if (h->role != A5_ROLE_RECEIPT || !count || count > 2048u) return A5_BLOCKED;
    size_t offset = 0;
    while (offset < count) {
        ssize_t written = write(h->descriptor, data + offset, count - offset);
        /* No restart after EINTR/zero/unknown; never deletes the receipt. */
        if (written <= 0 || (size_t)written > count - offset) return A5_DURABILITY_UNKNOWN;
        offset += (size_t)written;
    }
    return A5_OK;
}
static a5_status a5_remove_owned(a5_session *s, a5_handle *h, int directory) {
    if ((h->role != A5_ROLE_OWNED_LEAF && h->role != A5_ROLE_OWNED_DIRECTORY)
        || !h->exclusive || !h->quiescent) return A5_UNAVAILABLE;
    a5_handle *parent = a5_lookup(s, h->parent_slot, s->generation);
    char name[A5_COMPONENT_BYTES + 1u];
    if (!parent || !parent->exclusive || !parent->quiescent || !a5_revalidate(h)
        || a5_entry_identity(s, h) != A5_OK || !a5_component(h->component, h->component_length, name)) return A5_BLOCKED;
    /* No function in this source grants exclusive/quiescent: always unavailable
     * until a separately reviewed writer-exclusion mechanism exists. A check
     * followed by unlinkat is NOT an atomic identity compare-and-delete. */
    return unlinkat(parent->descriptor, name, directory ? AT_REMOVEDIR : 0) == 0 ? A5_OK : A5_BLOCKED;
}
static a5_status a5_inventory_target(a5_session *s) {
    struct proc_fdinfo entries[A5_MAX_FDS];
    if (s->target_pid <= 0 || !s->target_epoch) return A5_UNAVAILABLE;
    int wanted = proc_pidinfo(s->target_pid, PROC_PIDLISTFDS, 0, NULL, 0);
    if (wanted <= 0 || wanted >= (int)sizeof(entries)) return A5_INCONCLUSIVE;
    int observed = proc_pidinfo(s->target_pid, PROC_PIDLISTFDS, 0, entries, (int)sizeof(entries));
    if (observed != wanted || observed <= 0 || observed >= (int)sizeof(entries)
        || ((size_t)observed % sizeof(entries[0])) != 0) return A5_INCONCLUSIVE;
    /* Even equal snapshots cannot prove continuous FD absence, correct epoch,
     * rendezvous or Node fd0..fd3 viability. Never substitute helper self-FDs. */
    return A5_INCONCLUSIVE;
}
void a5_session_seal(a5_session *s) {
    if (!s) return;
    s->sealed = 1; s->busy = 0;
    for (size_t i = 0; i < A5_MAX_HANDLES; ++i) {
        if (s->handles[i].live) {
            int descriptor = s->handles[i].descriptor;
            s->handles[i].live = 0; s->handles[i].descriptor = -1;
            (void)close(descriptor); /* one attempt; unknown close never retried */
        }
    }
}
a5_status a5_session_init(a5_session *s, const uint8_t token[A5_TOKEN_BYTES], uint64_t generation, uint64_t started_ns) {
    if (!s || !token || !generation || !started_ns || started_ns > UINT64_MAX - A5_TOTAL_BUDGET_NS) return A5_BLOCKED;
    memset(s, 0, sizeof(*s)); memcpy(s->session, token, A5_TOKEN_BYTES);
    s->generation = generation; s->next_sequence = 1u;
    s->deadline_ns = started_ns + A5_TOTAL_BUDGET_NS;
    for (size_t i = 0; i < A5_MAX_HANDLES; ++i) s->handles[i].descriptor = -1;
    return A5_OK;
}
a5_status a5_dispatch_frame(a5_session *s, const uint8_t *input, size_t input_length,
                             uint8_t *output, size_t output_capacity, size_t *out_used,
                             uint64_t observed_monotonic_ns) {
    if (!out_used) return A5_BLOCKED;
    *out_used = 0;
    if (!s || !input || !output) return A5_BLOCKED;
    if (s->sealed || s->busy || input_length < 4u || input_length > A5_MAX_BODY + 4u
        || s->frame_count >= A5_MAX_FRAMES || !observed_monotonic_ns || observed_monotonic_ns >= s->deadline_ns
        || input_length > A5_MAX_DIRECTION_BYTES - s->incoming_bytes) {
        a5_session_seal(s); return A5_BLOCKED;
    }
    uint32_t length = a5_be32(input);
    if (length < A5_REQUEST_FIXED || length > A5_MAX_BODY || (size_t)length != input_length - 4u
        || output_capacity < A5_RESPONSE_FIXED + 4u) { a5_session_seal(s); return A5_BLOCKED; }
    const uint8_t *body = input + 4u;
    uint8_t opcode = body[1]; uint32_t sequence = a5_be32(body + 2u);
    uint32_t slot = a5_be32(body + 38u); uint64_t generation = a5_be64(body + 42u);
    size_t payload_length = ((size_t)body[50u] << 8) | body[51u];
    if (body[0] != A5_VERSION || opcode < A5_OPEN_ROOT || opcode > A5_OBSERVE_TARGET_IDENTITY
        || sequence != s->next_sequence || !a5_equal_token(body + 6u, s->session)
        || generation != s->generation || payload_length != length - A5_REQUEST_FIXED
        || ((opcode == A5_OPEN_DIRECTORY_COMPONENT_AT || opcode == A5_OPEN_REGULAR_AT) && payload_length > A5_COMPONENT_BYTES)
        || (opcode == A5_WRITE_ALL_BOUNDED && payload_length > 2048u)
        || ((opcode != A5_OPEN_DIRECTORY_COMPONENT_AT && opcode != A5_OPEN_REGULAR_AT && opcode != A5_WRITE_ALL_BOUNDED) && payload_length != 0u)) {
        a5_session_seal(s); return A5_BLOCKED;
    }
    const uint8_t *payload = body + A5_REQUEST_FIXED;
    s->busy = 1; s->frame_count++; s->next_sequence++; s->incoming_bytes += (uint32_t)input_length;
    a5_status status = A5_UNAVAILABLE; uint32_t new_slot = UINT32_MAX;
    a5_handle *h = a5_lookup(s, slot, generation);
    if (opcode == A5_OPEN_ROOT && slot == UINT32_MAX) {
        int fd = open("/", O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
        status = a5_register(s, fd, A5_ROLE_ROOT, UINT32_MAX, NULL, 0u, &new_slot);
    } else if (opcode == A5_INVENTORY_TARGET_FDS) {
        status = a5_inventory_target(s);
    } else if (h) {
        switch ((a5_opcode)opcode) {
            case A5_OPEN_DIRECTORY_COMPONENT_AT: status = a5_open_directory(s, h, slot, payload, payload_length, &new_slot); break;
            case A5_OPEN_REGULAR_AT: status = a5_open_regular(s, h, slot, payload, payload_length, &new_slot); break;
            case A5_FSTAT_IDENTITY: case A5_REVALIDATE_HANDLE: status = a5_revalidate(h) ? A5_OK : A5_BLOCKED; break;
            case A5_FSTATAT_IDENTITY_NOFOLLOW: status = a5_entry_identity(s, h); break;
            case A5_MKDIR_OWNED_AT: status = a5_mkdir_owned(h); break;
            case A5_CREATE_RECEIPT_EXCLUSIVE_AT: status = a5_create_receipt(s, h, slot, &new_slot); break;
            case A5_WRITE_ALL_BOUNDED: status = a5_write_receipt(h, payload, payload_length); break;
            case A5_FSYNC_OWNED_FILE: status = h->role == A5_ROLE_RECEIPT && fsync(h->descriptor) == 0 ? A5_OK : A5_DURABILITY_UNKNOWN; break;
            case A5_FSYNC_PARENT_DIRECTORY: status = h->role == A5_ROLE_OWNED_DIRECTORY && fsync(h->descriptor) == 0 ? A5_OK : A5_DURABILITY_UNKNOWN; break;
            case A5_CLOSE_OBSERVED: {
                int fd = h->descriptor; h->live = 0; h->descriptor = -1;
                status = close(fd) == 0 ? A5_OK : A5_DURABILITY_UNKNOWN; break;
            }
            case A5_UNLINK_OWNED_LEAF_AT: status = a5_remove_owned(s, h, 0); break;
            case A5_REMOVE_OWNED_DIRECTORY_AT: status = a5_remove_owned(s, h, 1); break;
            /* ACL/mount, approved ledger, process epoch and complete inspection
             * are NOT implemented by invented caller booleans or JSON facts. */
            default: status = A5_UNAVAILABLE; break;
        }
    }
    /* One bounded terminal response per request. Slots are opaque IDs. */
    size_t response_body = A5_RESPONSE_FIXED + (new_slot != UINT32_MAX ? 12u : 0u);
    if (output_capacity < response_body + 4u || response_body + 4u > A5_MAX_DIRECTION_BYTES - s->outgoing_bytes) {
        a5_session_seal(s); return A5_BLOCKED;
    }
    a5_put32(output, (uint32_t)response_body); output[4] = A5_VERSION; output[5] = opcode;
    a5_put32(output + 6u, sequence); output[10] = (uint8_t)status;
    if (new_slot != UINT32_MAX) { a5_put32(output + 11u, new_slot); a5_put64(output + 15u, s->generation); }
    *out_used = response_body + 4u; s->outgoing_bytes += (uint32_t)*out_used; s->busy = 0;
    if (status != A5_OK) a5_session_seal(s);
    return status;
}
