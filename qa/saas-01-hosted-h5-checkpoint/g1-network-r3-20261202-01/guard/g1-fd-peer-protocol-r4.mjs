import { createHash } from 'node:crypto';

export const FD_PROTOCOL = 'folego-h5-r4-fd-peer-v1';
export const FRAME_LIMIT = 512;
export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
export const canonical = value => JSON.stringify(Object.fromEntries(Object.entries(value)
  .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)));
export const frameBytes = value => Buffer.from(canonical(value) + '\n');

export function expectedAttestation(pid, parentPid, wrapperSha256) {
  return { fd3PeerPid: parentPid, fd3Type: 'AF_UNIX_SOCK_STREAM', fd4PeerPid: parentPid,
    fd4Type: 'AF_UNIX_SOCK_STREAM', kind: 'FD_PEER_ATTESTED', pid, ppid: parentPid,
    protocol: FD_PROTOCOL, wrapperSha256 };
}

export function validateAttestation(raw, pid, parentPid, wrapperSha256) {
  if (!Buffer.isBuffer(raw) || raw.length > FRAME_LIMIT) throw new Error('FD_FRAME_INVALID');
  const expected = frameBytes(expectedAttestation(pid, parentPid, wrapperSha256));
  if (!raw.equals(expected)) throw new Error('FD_FRAME_INVALID');
  return { digest: sha256(raw), pid, parentPid, wrapperSha256, fd3PeerPid: parentPid, fd4PeerPid: parentPid };
}

export function frameReader(stream, maxFrames, maxFrameBytes = FRAME_LIMIT) {
  const frames = [];
  const waiting = [];
  let pending = Buffer.alloc(0), count = 0, failure = null;
  const fail = reason => {
    failure ??= new Error(reason);
    while (waiting.length) waiting.shift().reject(failure);
  };
  stream.on('data', chunk => {
    if (failure) return;
    pending = Buffer.concat([pending, chunk]);
    if (pending.length > maxFrameBytes * maxFrames) { fail('FD_FRAME_TOO_LARGE'); return; }
    let end;
    while ((end = pending.indexOf(10)) !== -1) {
      const frame = pending.subarray(0, end + 1);
      pending = pending.subarray(end + 1);
      count += 1;
      if (frame.length > maxFrameBytes || count > maxFrames) { fail('FD_FRAME_EXTRA_OR_INVALID'); return; }
      if (waiting.length) waiting.shift().resolve(frame);
      else frames.push(frame);
    }
  });
  stream.once('error', () => fail('FD_FRAME_STREAM_ERROR'));
  stream.once('end', () => { if (pending.length) fail('FD_FRAME_TRUNCATED'); else if (waiting.length) fail('FD_FRAME_STREAM_ENDED'); });
  return {
    next(deadline) {
      if (failure) return Promise.reject(failure);
      if (frames.length) return Promise.resolve(frames.shift());
      return new Promise((resolve, reject) => {
        const waiter = { resolve: value => { clearTimeout(timer); resolve(value); },
          reject: error => { clearTimeout(timer); reject(error); } };
        const timer = setTimeout(() => { const index = waiting.indexOf(waiter); if (index !== -1) waiting.splice(index, 1); reject(new Error('FD_FRAME_DEADLINE')); },
          Math.max(0, deadline - Date.now()));
        waiting.push(waiter);
      });
    },
    status() { return { count, pendingBytes: pending.length, queued: frames.length, failed: failure?.message ?? null }; },
  };
}
