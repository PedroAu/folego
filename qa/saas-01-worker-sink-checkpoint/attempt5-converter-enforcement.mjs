// Static-only, import-inert contract. This module performs no I/O and imports no
// runtime capability. Every host observation must be supplied as a closed fact.

export const ATTEMPT5_AUTHORIZATION_STAGES = Object.freeze({
  staticImplementationAuthorized: true,
  converterPreflightAuthorized: false,
  converterGateAuthorized: false,
  executionAuthorized: false,
});

export const ATTEMPT5_CONVERTER_LIMITS = Object.freeze({
  totalMs: 20_000,
  childMs: 17_000,
  finalizationMs: 3_000,
  handshakeMs: 5_000,
  termGraceMs: 500,
  outputBytesPerChannel: 1024,
  outputChunksPerChannel: 8,
});

const HOST_KEYS = Object.freeze(['recordType', 'schemaVersion', 'platform', 'arch', 'build', 'uid',
  'homeRealpath', 'workspaceRealpath', 'checkpointRealpath', 'evidenceRealpath', 'sandboxExec', 'node']);
const BINARY_KEYS = Object.freeze(['path', 'realpath', 'sha256', 'ownerUid', 'mode', 'regularFile',
  'executable', 'symlink', 'dev', 'ino', 'bytes']);
const ROOT_KEYS = Object.freeze(['recordType', 'schemaVersion', 'trustedTempAncestor', 'canonicalTempRoot',
  'ancestorInitial', 'ancestorCurrent', 'initial', 'current', 'runtimeTmp', 'profile', 'profileCurrent']);
const DIRECTORY_KEYS = Object.freeze(['realpath', 'ownerUid', 'mode', 'directory', 'symlink', 'dev', 'ino']);
const FILE_KEYS = Object.freeze(['realpath', 'ownerUid', 'mode', 'regularFile', 'symlink', 'dev', 'ino',
  'contents', 'bytes', 'sha256']);
const INPUT_KEYS = Object.freeze(['recordType', 'schemaVersion', 'adapterRealpath', 'adapterSha256',
  'adapterBytes', 'checkerRealpath', 'checkerSha256', 'checkerBytes', 'helperRealpath', 'helperSha256',
  'helperBytes', 'inputSetSha256',
  'sourceAllowlistSha256', 'exactReadFiles', 'traversalPaths']);
const READ_FILE_KEYS = Object.freeze(['kind', 'role', 'path', 'realpath', 'fileType', 'symlink', 'dev', 'ino',
  'mode', 'ownerUid', 'bytes', 'sha256', 'packageName', 'packageVersion', 'closureId', 'provenanceSha256']);
const INVENTORY_AUTHORITY_KEYS = Object.freeze(['recordType', 'schemaVersion', 'command',
  'authorityValidated', 'authorizationReference', 'sourceSetSha256', 'count', 'closures',
  'expectedPathsSha256', 'adapterSha256', 'checkerSha256', 'helperSha256', 'profileSha256',
  'nodeSha256', 'sandboxExecSha256']);
const PACKAGE_CLOSURE_KEYS = Object.freeze(['kind', 'packageName', 'packageVersion', 'closureId', 'count',
  'digest']);
const PLAN_KEYS = Object.freeze(['recordType', 'schemaVersion', 'attemptId', 'executable', 'args', 'env',
  'cwd', 'stdio', 'shell', 'detached', 'expectedPgid', 'profile', 'profileSha256', 'inputSetSha256',
  'sourceAllowlistSha256', 'inventoryAuthoritySha256', 'hostBuild', 'sandboxExecSha256', 'nodeSha256',
  'adapterSha256', 'checkerSha256', 'helperSha256', 'status', 'result', 'reason', 'staticMatch',
  'executionEligible', 'runnable', 'verified']);
const ENV_KEYS = Object.freeze(['TMPDIR', 'TMP', 'TEMP', 'WRANGLER_SEND_METRICS',
  'CLOUDFLARE_CF_FETCH_ENABLED']);
const AUTHORIZATION_KEYS = Object.freeze(['recordType', 'schemaVersion', 'staticImplementation',
  'converterPreflight', 'converterGate', 'attemptExecution']);
const AUTHORIZATION_STAGE_KEYS = Object.freeze(['authorized', 'reference']);
const PROOF_KEYS = Object.freeze(['recordType', 'schemaVersion', 'attemptId', 'status', 'identities', 'probes']);
const PROOF_IDENTITY_KEYS = Object.freeze(['hostBuild', 'sandboxExecSha256', 'nodeSha256', 'adapterSha256',
  'checkerSha256', 'helperSha256', 'profileSha256', 'inputSetSha256', 'sourceAllowlistSha256',
  'inventoryAuthoritySha256']);
const PROBE_KEYS = Object.freeze(['id', 'observation', 'enforcement', 'profileSha256',
  'sandboxExecSha256', 'completed', 'timedOut', 'classified']);
const PROBE_OBSERVATIONS = Object.freeze({
  readAllowed: 'ALLOWED',
  writeInsideAllowed: 'ALLOWED',
  fd3RoundTrip: 'ALLOWED',
  readOutsideDenied: 'DENIED',
  writeOutsideDenied: 'DENIED',
  networkDenied: 'DENIED',
  listenerDenied: 'DENIED',
  dnsDenied: 'DENIED',
  subprocessDenied: 'DENIED',
  shellDenied: 'DENIED',
  secondNodeDenied: 'DENIED',
});
const RECEIPT_KEYS = Object.freeze(['recordType', 'schemaVersion', 'process', 'descriptors', 'output',
  'deadline', 'cleanup']);
const PROCESS_KEYS = Object.freeze(['spawnCount', 'pid', 'pgid', 'expectedPgid', 'sameOwnedPgid',
  'naturalStopped', 'quiescent', 'exitCode', 'signal', 'termRequested', 'termSent', 'killRequested',
  'killSent', 'groupStoppedObserved']);
const DESCRIPTOR_KEYS = Object.freeze(['stdin', 'stdout', 'stderr', 'fd3', 'fd4PlusClosed',
  'handshakeConfirmed']);
const OUTPUT_KEYS = Object.freeze(['stdoutBytes', 'stdoutChunks', 'stderrBytes', 'stderrChunks',
  'exactSingleJsonLine', 'overflow', 'stdoutEnded', 'stdoutClosed', 'stderrEnded', 'stderrClosed']);
const DEADLINE_KEYS = Object.freeze(['monotonic', 'totalBudgetMs', 'childBudgetMs',
  'finalizationReserveMs', 'handshakeMaximumMs', 'termGraceMs', 'childElapsedMs', 'totalElapsedMs',
  'handshakeElapsedMs', 'handshakeCutoffRemainingMs', 'stopElapsedMs', 'cleanupElapsedMs',
  'finalizationElapsedMs', 'childDeadlineExceeded', 'stopDeadlineExceeded', 'cleanupDeadlineExceeded',
  'deadlineExceeded']);
const CLEANUP_KEYS = Object.freeze(['status', 'identityRevalidated', 'ancestryRevalidated',
  'deviceAndInodeRevalidated', 'groupStoppedBeforeRemoval', 'streamsClosedBeforeRemoval', 'forceUsed',
  'tempRootRemoved', 'enoentConfirmed', 'parentFsync', 'failure']);
const REPORT_KEYS = Object.freeze(['v', 'attemptId', 'status', 'workerName', 'mainModule', 'provenance',
  'variants', 'hash']);
const VARIANT_KEYS = Object.freeze(['id', 'input', 'manifest', 'count', 'checks']);
const VARIANT_MATERIAL_KEYS = Object.freeze(['id', 'inputBytes', 'manifestBytes', 'count', 'checks']);
const VARIANT_IDS = Object.freeze(['normal', 'rate-limited', 'storage-disabled']);
const REPORT_PROVENANCE_KEYS = Object.freeze(['bindingSha256']);
const EXPECTED_REPORT_KEYS = Object.freeze(['recordType', 'schemaVersion', 'sourceFreezeSha256',
  'materials', 'provenance', 'variants', 'aggregateSha256']);
const BUNDLE_KEYS = Object.freeze(['authorization', 'facts', 'plan', 'capabilityProof', 'lifecycle',
  'expectedReport', 'converterReport']);
const REQUIRED_INVENTORY_ROLES = Object.freeze(['ADAPTER', 'CHECKER', 'HELPER', 'NODE', 'PROFILE',
  'SANDBOX_EXEC']);
const INVENTORY_ROLES_BY_KIND = Object.freeze({
  REQUIRED: REQUIRED_INVENTORY_ROLES,
  INPUT: Object.freeze(['LOCAL_MODULE', 'FIXTURE', 'PACKAGE_METADATA', 'DIST_SERVER', 'DIST_CLIENT', 'ASSET']),
  DEPENDENCY: Object.freeze(['PACKAGE_FILE', 'SYSTEM_RUNTIME']),
});
const BROAD_READ_PATHS = Object.freeze(['/System', '/System/Library', '/private', '/tmp', '/usr',
  '/usr/lib', '/var']);
const BROAD_LEAF_NAMES = Object.freeze(['assets', 'dist', 'lib', 'node_modules', 'src']);

function exactRecord(value, keys) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) return false;
  const descriptors = Object.getOwnPropertyDescriptors(value);
  const names = Reflect.ownKeys(descriptors);
  return names.length === keys.length && names.every(name => typeof name === 'string'
    && keys.includes(name) && Object.hasOwn(descriptors[name], 'value') && descriptors[name].enumerable);
}

function dataArray(value) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return false;
  const descriptors = Object.getOwnPropertyDescriptors(value);
  return Reflect.ownKeys(descriptors).length === value.length + 1
    && Array.from({ length: value.length }, (_, index) => descriptors[index])
      .every(descriptor => descriptor && descriptor.enumerable && Object.hasOwn(descriptor, 'value'));
}

const integer = value => Number.isSafeInteger(value) && value >= 0;
const positiveInteger = value => Number.isSafeInteger(value) && value > 0;
const hex = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const closedString = value => typeof value === 'string' && /^[A-Za-z0-9._-]{1,128}$/.test(value);
const guarded = callback => { try { return Boolean(callback()); } catch { return false; } };

function canonicalAbsolute(value, allowRoot = false) {
  if (typeof value !== 'string' || !value.startsWith('/') || value.includes('\\')
    || /[\0\r\n"()]/.test(value) || value.includes('//') || value.endsWith('/')) return false;
  if (!allowRoot && value === '/') return false;
  return value.split('/').every((part, index) => index === 0 || (part !== '' && part !== '.' && part !== '..'));
}

const strictDescendant = (parent, child) => child.startsWith(`${parent}/`) && child !== parent;
const relatedPath = (left, right) => left === right || strictDescendant(left, right) || strictDescendant(right, left);
const sensitiveReadPath = value => /\/(?:\.git|\.ssh)(?:\/|$)/.test(value)
  || /\/(?:\.env[^/]*)$/.test(value) || value.includes('/attempt-4/') || value.includes('/attempt-5/')
  || /(?:execution-seal|\.attempt-[0-9]+\.lock)/.test(value);
const sameIdentity = (left, right) => exactRecord(left, DIRECTORY_KEYS) && exactRecord(right, DIRECTORY_KEYS)
  && DIRECTORY_KEYS.every(key => left[key] === right[key]);
const sameFileIdentity = (left, right) => exactRecord(left, FILE_KEYS) && exactRecord(right, FILE_KEYS)
  && FILE_KEYS.every(key => left[key] === right[key]);

function uniqueStrings(values) {
  return dataArray(values) && values.every(value => canonicalAbsolute(value))
    && new Set(values).size === values.length;
}

function binaryValid(value, { expectedPath, ownerUid, exactMode }) {
  return exactRecord(value, BINARY_KEYS) && value.path === expectedPath && value.realpath === expectedPath
    && canonicalAbsolute(value.path) && hex(value.sha256) && value.ownerUid === ownerUid
    && value.mode === exactMode && value.regularFile === true && value.executable === true
    && value.symlink === false && positiveInteger(value.dev) && positiveInteger(value.ino)
    && positiveInteger(value.bytes);
}

function validateHostFacts(value) {
  return guarded(() => exactRecord(value, HOST_KEYS)
    && value.recordType === 'ATTEMPT_5_CLOSED_HOST_FACTS' && value.schemaVersion === 1
    && value.platform === 'darwin' && value.arch === 'arm64' && closedString(value.build)
    && integer(value.uid) && canonicalAbsolute(value.homeRealpath) && canonicalAbsolute(value.workspaceRealpath)
    && strictDescendant(value.homeRealpath, value.workspaceRealpath)
    && canonicalAbsolute(value.checkpointRealpath) && strictDescendant(value.workspaceRealpath, value.checkpointRealpath)
    && canonicalAbsolute(value.evidenceRealpath) && strictDescendant(value.checkpointRealpath, value.evidenceRealpath)
    && binaryValid(value.sandboxExec, { expectedPath: '/usr/bin/sandbox-exec', ownerUid: 0, exactMode: 0o755 })
    && binaryValid(value.node, { expectedPath: value.node.path, ownerUid: value.uid, exactMode: 0o755 })
    && value.node.realpath !== value.sandboxExec.realpath
    && `${value.node.dev}:${value.node.ino}` !== `${value.sandboxExec.dev}:${value.sandboxExec.ino}`);
}

function directoryValid(value, expectedPath, ownerUid, mode, dev) {
  return exactRecord(value, DIRECTORY_KEYS) && value.realpath === expectedPath && value.ownerUid === ownerUid
    && value.mode === mode && value.directory === true && value.symlink === false
    && positiveInteger(value.dev) && (dev === undefined || value.dev === dev) && positiveInteger(value.ino);
}

function fileValid(value, expectedPath, ownerUid, mode, dev, sha256) {
  return exactRecord(value, FILE_KEYS) && value.realpath === expectedPath && value.ownerUid === ownerUid
    && value.mode === mode && value.regularFile === true && value.symlink === false
    && positiveInteger(value.dev) && value.dev === dev && positiveInteger(value.ino)
    && typeof value.contents === 'string' && integer(value.bytes)
    && value.bytes === new TextEncoder().encode(value.contents).byteLength
    && hex(value.sha256) && value.sha256 === sha256(value.contents);
}

function validateRootFacts(value, host, sha256) {
  return guarded(() => exactRecord(value, ROOT_KEYS)
    && value.recordType === 'ATTEMPT_5_OWNED_ROOT_FACTS' && value.schemaVersion === 1
    && canonicalAbsolute(value.trustedTempAncestor) && canonicalAbsolute(value.canonicalTempRoot)
    && strictDescendant(value.trustedTempAncestor, value.canonicalTempRoot)
    && value.canonicalTempRoot.slice(value.trustedTempAncestor.length + 1).indexOf('/') === -1
    && value.canonicalTempRoot.slice(value.trustedTempAncestor.length + 1).startsWith('folego-attempt5-manifest-')
    && !relatedPath(value.trustedTempAncestor, host.homeRealpath)
    && !relatedPath(value.trustedTempAncestor, host.workspaceRealpath)
    && !relatedPath(value.trustedTempAncestor, host.checkpointRealpath)
    && !relatedPath(value.trustedTempAncestor, host.evidenceRealpath)
    && !relatedPath(value.canonicalTempRoot, host.homeRealpath)
    && !relatedPath(value.canonicalTempRoot, host.workspaceRealpath)
    && !relatedPath(value.canonicalTempRoot, host.checkpointRealpath)
    && !relatedPath(value.canonicalTempRoot, host.evidenceRealpath)
    && directoryValid(value.ancestorInitial, value.trustedTempAncestor, 0, 0o1777)
    && sameIdentity(value.ancestorInitial, value.ancestorCurrent)
    && directoryValid(value.initial, value.canonicalTempRoot, host.uid, 0o700)
    && sameIdentity(value.initial, value.current)
    && value.initial.dev === value.ancestorInitial.dev
    && directoryValid(value.runtimeTmp, `${value.canonicalTempRoot}/runtime-tmp`, host.uid, 0o700, value.initial.dev)
    && fileValid(value.profile, `${value.canonicalTempRoot}/seatbelt.sb`, host.uid, 0o600, value.initial.dev, sha256)
    && sameFileIdentity(value.profile, value.profileCurrent)
    && new Set([value.ancestorInitial.ino, value.initial.ino, value.runtimeTmp.ino, value.profile.ino]).size === 4);
}

const packageString = value => typeof value === 'string' && /^[A-Za-z0-9@/._-]{1,128}$/.test(value);

function bytewiseCompare(left, right) {
  const a = new TextEncoder().encode(left), b = new TextEncoder().encode(right);
  for (let index = 0; index < Math.min(a.length, b.length); index++) {
    if (a[index] !== b[index]) return a[index] - b[index];
  }
  return a.length - b.length;
}

function inventoryProjection(item) {
  return { kind: item.kind, role: item.role, path: item.path, realpath: item.realpath,
    fileType: item.fileType, symlink: item.symlink, dev: item.dev, ino: item.ino, mode: item.mode,
    ownerUid: item.ownerUid, bytes: item.bytes, sha256: item.sha256, packageName: item.packageName,
    packageVersion: item.packageVersion, closureId: item.closureId };
}

function committedInventoryProjection(item) {
  return { ...inventoryProjection(item), provenanceSha256: item.provenanceSha256 };
}

function canonicalLeafPath(value, host) {
  if (!canonicalAbsolute(value) || /[*?[\]{}]/.test(value) || value === '/Users'
    || /^\/Users\/[^/]+$/.test(value) || BROAD_READ_PATHS.includes(value)
    || [host.homeRealpath, host.workspaceRealpath, host.checkpointRealpath,
      host.evidenceRealpath].includes(value)) return false;
  const leaf = value.slice(value.lastIndexOf('/') + 1);
  return leaf.length > 0 && !BROAD_LEAF_NAMES.includes(leaf);
}

function inventoryProvenanceValid(entries, sha256) {
  const groups = new Map();
  for (const item of entries) {
    const key = `${item.kind}|${item.packageName}|${item.packageVersion}|${item.closureId}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return [...groups.values()].every(group => {
    const expected = sha256(JSON.stringify(group.map(inventoryProjection)));
    return group.every(item => item.provenanceSha256 === expected);
  });
}

function inventoryRowsValid(entries, host, sha256) {
  return dataArray(entries) && entries.length >= REQUIRED_INVENTORY_ROLES.length
    && entries.every(item => exactRecord(item, READ_FILE_KEYS) && closedString(item.kind)
      && closedString(item.role) && Object.hasOwn(INVENTORY_ROLES_BY_KIND, item.kind)
      && INVENTORY_ROLES_BY_KIND[item.kind].includes(item.role)
      && canonicalLeafPath(item.path, host) && item.realpath === item.path
      && item.fileType === 'regular' && item.symlink === false && positiveInteger(item.dev)
      && positiveInteger(item.ino) && integer(item.mode) && item.mode <= 0o7777
      && integer(item.ownerUid) && positiveInteger(item.bytes) && hex(item.sha256)
      && packageString(item.packageName) && packageString(item.packageVersion)
      && packageString(item.closureId) && hex(item.provenanceSha256) && !sensitiveReadPath(item.path))
    && REQUIRED_INVENTORY_ROLES.every(role => entries
      .filter(item => item.kind === 'REQUIRED' && item.role === role).length === 1)
    && entries.every((item, index) => index === 0
      || bytewiseCompare(entries[index - 1].path, item.path) < 0)
    && new Set(entries.map(item => item.path)).size === entries.length
    && new Set(entries.map(item => item.realpath)).size === entries.length
    && new Set(entries.map(item => `${item.dev}:${item.ino}`)).size === entries.length
    && inventoryProvenanceValid(entries, sha256);
}

function packageClosuresFor(rows, sha256) {
  const groups = new Map();
  for (const row of rows) {
    const key = `${row.kind}|${row.packageName}|${row.packageVersion}|${row.closureId}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return [...groups.entries()].sort(([left], [right]) => bytewiseCompare(left, right))
    .map(([, group]) => ({ kind: group[0].kind, packageName: group[0].packageName,
      packageVersion: group[0].packageVersion, closureId: group[0].closureId, count: group.length,
      digest: sha256(JSON.stringify(group.map(committedInventoryProjection))) }));
}

function samePackageClosures(left, right) {
  return left.length === right.length && left.every((closure, index) =>
    PACKAGE_CLOSURE_KEYS.every(key => closure[key] === right[index][key]));
}

const opaqueReference = value => typeof value === 'string' && value.length >= 16 && value.length <= 256
  && !/[\0\r\n]/.test(value);

function observedAuthorityMaterial(inputs, sha256) {
  const rows = inputs.exactReadFiles.map(committedInventoryProjection);
  return { sourceSetSha256: sha256(JSON.stringify(rows)), count: rows.length,
    closures: packageClosuresFor(rows, sha256),
    expectedPathsSha256: sha256(JSON.stringify(rows.map(row => row.path))) };
}

function validateTrustedInventoryAuthority(value, host, root, inputs, sha256) {
  return guarded(() => Object.isFrozen(value) && exactRecord(value, INVENTORY_AUTHORITY_KEYS)
    && value.recordType === 'ATTEMPT_5_TRUSTED_INVENTORY_AUTHORITY' && value.schemaVersion === 1
    && value.command === 'VERIFY_FROZEN_SOURCE_SET' && value.authorityValidated === true
    && opaqueReference(value.authorizationReference) && hex(value.sourceSetSha256)
    && positiveInteger(value.count) && hex(value.expectedPathsSha256)
    && dataArray(value.closures) && Object.isFrozen(value.closures)
    && value.closures.every(closure => Object.isFrozen(closure)
      && exactRecord(closure, PACKAGE_CLOSURE_KEYS))
    && hex(value.adapterSha256) && hex(value.checkerSha256) && hex(value.helperSha256)
    && hex(value.profileSha256) && hex(value.nodeSha256) && hex(value.sandboxExecSha256)
    && value.adapterSha256 === inputs.adapterSha256 && value.checkerSha256 === inputs.checkerSha256
    && value.helperSha256 === inputs.helperSha256 && value.profileSha256 === root.profileCurrent.sha256
    && value.nodeSha256 === host.node.sha256 && value.sandboxExecSha256 === host.sandboxExec.sha256
    && (() => { const observed = observedAuthorityMaterial(inputs, sha256);
      return value.count === observed.count && value.sourceSetSha256 === observed.sourceSetSha256
        && value.expectedPathsSha256 === observed.expectedPathsSha256
        && samePackageClosures(value.closures, observed.closures); })());
}

function inputShapeValid(value, host, sha256) {
  return exactRecord(value, INPUT_KEYS) && value.recordType === 'ATTEMPT_5_CLOSED_INPUT_FACTS'
    && value.schemaVersion === 1 && canonicalAbsolute(value.adapterRealpath) && hex(value.adapterSha256)
    && positiveInteger(value.adapterBytes) && canonicalAbsolute(value.checkerRealpath)
    && hex(value.checkerSha256) && positiveInteger(value.checkerBytes)
    && canonicalAbsolute(value.helperRealpath) && hex(value.helperSha256) && positiveInteger(value.helperBytes)
    && hex(value.inputSetSha256) && hex(value.sourceAllowlistSha256)
    && inventoryRowsValid(value.exactReadFiles, host, sha256)
    && uniqueStrings(value.traversalPaths) && value.traversalPaths.length > 0
    && value.traversalPaths.every((path, index) => index === 0
      || bytewiseCompare(value.traversalPaths[index - 1], path) < 0);
}

function expectedInventory(inputs, host, root) {
  return [
    { role: 'ADAPTER', path: inputs.adapterRealpath, realpath: inputs.adapterRealpath,
      bytes: inputs.adapterBytes, sha256: inputs.adapterSha256 },
    { role: 'CHECKER', path: inputs.checkerRealpath, realpath: inputs.checkerRealpath,
      bytes: inputs.checkerBytes, sha256: inputs.checkerSha256 },
    { role: 'HELPER', path: inputs.helperRealpath, realpath: inputs.helperRealpath,
      bytes: inputs.helperBytes, sha256: inputs.helperSha256 },
    { role: 'NODE', path: host.node.realpath, realpath: host.node.realpath,
      fileType: 'regular', symlink: host.node.symlink, dev: host.node.dev, ino: host.node.ino,
      mode: host.node.mode, ownerUid: host.node.ownerUid, bytes: host.node.bytes, sha256: host.node.sha256 },
    { role: 'PROFILE', path: root.profileCurrent.realpath, realpath: root.profileCurrent.realpath,
      fileType: 'regular', symlink: root.profileCurrent.symlink, dev: root.profileCurrent.dev,
      ino: root.profileCurrent.ino, mode: root.profileCurrent.mode, ownerUid: root.profileCurrent.ownerUid,
      bytes: root.profileCurrent.bytes, sha256: root.profileCurrent.sha256 },
    { role: 'SANDBOX_EXEC', path: host.sandboxExec.realpath, realpath: host.sandboxExec.realpath,
      fileType: 'regular', symlink: host.sandboxExec.symlink, dev: host.sandboxExec.dev,
      ino: host.sandboxExec.ino, mode: host.sandboxExec.mode, ownerUid: host.sandboxExec.ownerUid,
      bytes: host.sandboxExec.bytes, sha256: host.sandboxExec.sha256 },
  ];
}

function inputBaseValid(value, trustedInventoryAuthority, host, root, sha256) {
  return inputShapeValid(value, host, sha256)
    && validateTrustedInventoryAuthority(trustedInventoryAuthority, host, root, value, sha256)
    && expectedInventory(value, host, root).every(expected => {
      const item = value.exactReadFiles.find(candidate => candidate.kind === 'REQUIRED'
        && candidate.role === expected.role);
      return item && Object.entries(expected).every(([key, expectedValue]) => item[key] === expectedValue);
    })
    && value.exactReadFiles.every(item => ![host.homeRealpath, host.workspaceRealpath,
      host.checkpointRealpath, host.evidenceRealpath, root.trustedTempAncestor,
      root.canonicalTempRoot].includes(item.path))
    && value.traversalPaths.every(path => value.exactReadFiles
      .some(item => path === item.path || strictDescendant(path, item.path)));
}

function authorityProjection(value) {
  return { recordType: value.recordType, schemaVersion: value.schemaVersion, command: value.command,
    authorityValidated: value.authorityValidated, authorizationReference: value.authorizationReference,
    sourceSetSha256: value.sourceSetSha256, count: value.count,
    closures: value.closures.map(closure => ({ ...closure })), expectedPathsSha256: value.expectedPathsSha256,
    adapterSha256: value.adapterSha256, checkerSha256: value.checkerSha256,
    helperSha256: value.helperSha256, profileSha256: value.profileSha256,
    nodeSha256: value.nodeSha256, sandboxExecSha256: value.sandboxExecSha256 };
}

function deriveDigests(facts, sha256) {
  const inventory = facts.inputs.exactReadFiles.map(committedInventoryProjection);
  const allowlist = { inventory, traversalPaths: [...facts.inputs.traversalPaths] };
  const sourceAllowlistSha256 = sha256(JSON.stringify(allowlist));
  const inputSet = { host: { build: facts.host.build, sandboxExecSha256: facts.host.sandboxExec.sha256,
    nodeSha256: facts.host.node.sha256 }, profileSha256: facts.root.profileCurrent.sha256,
    inventoryAuthoritySha256: sha256(JSON.stringify(authorityProjection(facts.trustedInventoryAuthority))),
    sourceAllowlistSha256, inventory };
  return deepFreeze({ sourceAllowlistSha256, inputSetSha256: sha256(JSON.stringify(inputSet)) });
}

function validateInputFacts(value, trustedInventoryAuthority, host, root, sha256) {
  return guarded(() => exactRecord(value, INPUT_KEYS)
    && inputBaseValid(value, trustedInventoryAuthority, host, root, sha256)
    && (() => { const derived = deriveDigests({ host, root, inputs: value,
      trustedInventoryAuthority }, sha256);
      return value.inputSetSha256 === derived.inputSetSha256
        && value.sourceAllowlistSha256 === derived.sourceAllowlistSha256; })());
}

function quote(value) {
  return `"${value}"`;
}

function buildProfile(facts) {
  const { host, root, inputs } = facts;
  const lines = ['(version 1)', '(deny default)', '(deny network*)', '(deny process-fork)',
    '(deny process-exec)', `(allow process-exec (literal ${quote(host.node.realpath)}))`];
  for (const path of [...inputs.traversalPaths].sort(bytewiseCompare)) {
    lines.push(`(allow file-read-metadata (literal ${quote(path)}))`);
  }
  for (const item of [...inputs.exactReadFiles].sort((left, right) => bytewiseCompare(left.path, right.path))) {
    lines.push(`(allow file-read* (literal ${quote(item.path)}))`);
  }
  lines.push(`(allow file-write* (subpath ${quote(root.canonicalTempRoot)}))`);
  return `${lines.join('\n')}\n`;
}

function validateFacts(facts, sha256) {
  return guarded(() => exactRecord(facts, ['host', 'root', 'inputs', 'trustedInventoryAuthority'])
    && validateHostFacts(facts.host)
    && validateRootFacts(facts.root, facts.host, sha256)
    && inputBaseValid(facts.inputs, facts.trustedInventoryAuthority, facts.host, facts.root, sha256)
    && facts.root.profileCurrent.contents === buildProfile(facts)
    && validateInputFacts(facts.inputs, facts.trustedInventoryAuthority, facts.host, facts.root, sha256));
}

function buildEnvironment(root) {
  const runtimeTmp = `${root.canonicalTempRoot}/runtime-tmp`;
  return {
    TMPDIR: runtimeTmp,
    TMP: runtimeTmp,
    TEMP: runtimeTmp,
    WRANGLER_SEND_METRICS: 'false',
    CLOUDFLARE_CF_FETCH_ENABLED: 'false',
  };
}

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const item of Object.values(value)) deepFreeze(item);
    Object.freeze(value);
  }
  return value;
}

function blockedPlan(reason) {
  return deepFreeze({ recordType: 'ATTEMPT_5_STATIC_PLAN_ASSESSMENT', schemaVersion: 1,
    attemptId: 'attempt-5', status: 'PREPARATION_ONLY', result: 'BLOCKED', reason,
    staticMatch: false, executionEligible: false, runnable: false, verified: false });
}

function buildPlan(facts, sha256) {
  if (exactRecord(facts, ['host', 'root', 'inputs'])) {
    return blockedPlan('TRUSTED_INVENTORY_AUTHORITY_REQUIRED');
  }
  if (exactRecord(facts, ['host', 'root', 'inputs', 'trustedInventoryAuthority'])) {
    const authority = facts.trustedInventoryAuthority;
    if (!exactRecord(authority, INVENTORY_AUTHORITY_KEYS) || authority.authorityValidated !== true
      || authority.command !== 'VERIFY_FROZEN_SOURCE_SET') {
      return blockedPlan('TRUSTED_INVENTORY_AUTHORITY_UNVALIDATED');
    }
  }
  if (!validateFacts(facts, sha256)) throw Error('ATTEMPT5_CONFINEMENT_FACTS_INVALID');
  const profile = facts.root.profileCurrent.contents;
  const profileSha256 = facts.root.profileCurrent.sha256;
  return deepFreeze({
    recordType: 'ATTEMPT_5_CLOSED_STATIC_PLAN',
    schemaVersion: 1,
    attemptId: 'attempt-5',
    executable: facts.host.sandboxExec.realpath,
    args: ['-f', facts.root.profileCurrent.realpath, facts.host.node.realpath, facts.inputs.checkerRealpath,
      '--owned-conversion-child', facts.root.canonicalTempRoot],
    env: buildEnvironment(facts.root),
    cwd: facts.root.canonicalTempRoot,
    stdio: ['ignore', 'pipe', 'pipe', 'pipe'],
    shell: false,
    detached: true,
    expectedPgid: 'SPAWNED_CHILD_PID',
    profile,
    profileSha256,
    inputSetSha256: facts.inputs.inputSetSha256,
    sourceAllowlistSha256: facts.inputs.sourceAllowlistSha256,
    inventoryAuthoritySha256: sha256(JSON.stringify(authorityProjection(facts.trustedInventoryAuthority))),
    hostBuild: facts.host.build,
    sandboxExecSha256: facts.host.sandboxExec.sha256,
    nodeSha256: facts.host.node.sha256,
    adapterSha256: facts.inputs.adapterSha256,
    checkerSha256: facts.inputs.checkerSha256,
    helperSha256: facts.inputs.helperSha256,
    status: 'PREPARATION_ONLY',
    result: 'BLOCKED',
    reason: 'EXTERNAL_EXECUTION_AUTHORIZATION_SEAM_ABSENT',
    staticMatch: true,
    executionEligible: false,
    runnable: false,
    verified: false,
  });
}

function validatePlan(value, facts, sha256) {
  return guarded(() => exactRecord(value, PLAN_KEYS)
    && exactRecord(value.env, ENV_KEYS) && ENV_KEYS.every(key => typeof value.env[key] === 'string')
    && dataArray(value.args) && value.args.every(item => typeof item === 'string')
    && dataArray(value.stdio) && value.stdio.every(item => typeof item === 'string')
    && validateFacts(facts, sha256)
    && (() => { const expected = buildPlan(facts, sha256);
      return PLAN_KEYS.filter(key => !['env', 'args', 'stdio'].includes(key)).every(key => value[key] === expected[key])
        && ENV_KEYS.every(key => value.env[key] === expected.env[key])
        && value.args.length === expected.args.length && value.args.every((item, index) => item === expected.args[index])
        && value.stdio.length === expected.stdio.length
        && value.stdio.every((item, index) => item === expected.stdio[index]); })());
}

function validateProfile(value, facts, sha256) {
  return guarded(() => validateFacts(facts, sha256) && typeof value === 'string' && value === buildProfile(facts)
    && !value.includes('(allow default)') && !value.includes('(allow network')
    && !value.includes(`(allow file-write* (subpath ${quote(facts.host.homeRealpath)})`)
    && !value.includes(`(allow file-read* (subpath ${quote(facts.host.workspaceRealpath)})`));
}

function validateCapabilityProof(value, plan) {
  return guarded(() => exactRecord(value, PROOF_KEYS)
    && planShapeValid(plan)
    && value.recordType === 'ATTEMPT_5_HOST_CAPABILITY_PROOF' && value.schemaVersion === 1
    && value.attemptId === 'attempt-5' && value.status === 'PASS'
    && exactRecord(value.identities, PROOF_IDENTITY_KEYS)
    && closedString(value.identities.hostBuild) && hex(value.identities.sandboxExecSha256)
    && hex(value.identities.nodeSha256) && hex(value.identities.adapterSha256)
    && hex(value.identities.checkerSha256) && hex(value.identities.helperSha256)
    && hex(value.identities.profileSha256) && hex(value.identities.inputSetSha256)
    && hex(value.identities.sourceAllowlistSha256) && hex(value.identities.inventoryAuthoritySha256)
    && value.identities.profileSha256 === plan.profileSha256
    && value.identities.sourceAllowlistSha256 === plan.sourceAllowlistSha256
    && value.identities.inventoryAuthoritySha256 === plan.inventoryAuthoritySha256
    && value.identities.hostBuild === plan.hostBuild
    && value.identities.sandboxExecSha256 === plan.sandboxExecSha256
    && value.identities.nodeSha256 === plan.nodeSha256
    && value.identities.adapterSha256 === plan.adapterSha256
    && value.identities.checkerSha256 === plan.checkerSha256
    && value.identities.helperSha256 === plan.helperSha256
    && value.identities.inputSetSha256 === plan.inputSetSha256
    && exactRecord(value.probes, Object.keys(PROBE_OBSERVATIONS))
    && Object.entries(PROBE_OBSERVATIONS).every(([id, observation]) => {
      const probe = value.probes[id];
      return exactRecord(probe, PROBE_KEYS) && probe.id === id && probe.observation === observation
        && probe.enforcement === 'HOST_OBSERVED' && probe.profileSha256 === plan.profileSha256
        && probe.sandboxExecSha256 === value.identities.sandboxExecSha256
        && probe.completed === true && probe.timedOut === false && probe.classified === true;
    }));
}

function validateLifecycleReceipt(value) {
  return guarded(() => exactRecord(value, RECEIPT_KEYS)
    && value.recordType === 'ATTEMPT_5_CONVERTER_LIFECYCLE_RECEIPT' && value.schemaVersion === 1
    && exactRecord(value.process, PROCESS_KEYS) && value.process.spawnCount === 1
    && positiveInteger(value.process.pid) && value.process.pgid === value.process.pid
    && value.process.expectedPgid === value.process.pid && value.process.sameOwnedPgid === true
    && value.process.naturalStopped === true && value.process.quiescent === true
    && value.process.exitCode === 0 && value.process.signal === null
    && value.process.termRequested === false && value.process.termSent === false
    && value.process.killRequested === false && value.process.killSent === false
    && value.process.groupStoppedObserved === true
    && exactRecord(value.descriptors, DESCRIPTOR_KEYS) && value.descriptors.stdin === 'IGNORE'
    && value.descriptors.stdout === 'PIPE_CLOSED' && value.descriptors.stderr === 'PIPE_CLOSED'
    && value.descriptors.fd3 === 'PIPE_CLOSED' && value.descriptors.fd4PlusClosed === true
    && value.descriptors.handshakeConfirmed === true
    && exactRecord(value.output, OUTPUT_KEYS) && integer(value.output.stdoutBytes)
    && value.output.stdoutBytes <= ATTEMPT5_CONVERTER_LIMITS.outputBytesPerChannel
    && positiveInteger(value.output.stdoutChunks)
    && value.output.stdoutChunks <= ATTEMPT5_CONVERTER_LIMITS.outputChunksPerChannel
    && value.output.stderrBytes === 0 && value.output.stderrChunks === 0
    && value.output.exactSingleJsonLine === true && value.output.overflow === false
    && value.output.stdoutEnded === true && value.output.stdoutClosed === true
    && value.output.stderrEnded === true && value.output.stderrClosed === true
    && exactRecord(value.deadline, DEADLINE_KEYS) && value.deadline.monotonic === true
    && value.deadline.totalBudgetMs === ATTEMPT5_CONVERTER_LIMITS.totalMs
    && value.deadline.childBudgetMs === ATTEMPT5_CONVERTER_LIMITS.childMs
    && value.deadline.finalizationReserveMs === ATTEMPT5_CONVERTER_LIMITS.finalizationMs
    && value.deadline.handshakeMaximumMs === ATTEMPT5_CONVERTER_LIMITS.handshakeMs
    && value.deadline.termGraceMs === ATTEMPT5_CONVERTER_LIMITS.termGraceMs
    && integer(value.deadline.handshakeElapsedMs)
    && value.deadline.handshakeElapsedMs <= ATTEMPT5_CONVERTER_LIMITS.handshakeMs
    && integer(value.deadline.handshakeCutoffRemainingMs)
    && value.deadline.handshakeCutoffRemainingMs <= ATTEMPT5_CONVERTER_LIMITS.childMs
    && value.deadline.handshakeElapsedMs <= value.deadline.handshakeCutoffRemainingMs
    && integer(value.deadline.childElapsedMs) && value.deadline.childElapsedMs <= ATTEMPT5_CONVERTER_LIMITS.childMs
    && integer(value.deadline.totalElapsedMs) && value.deadline.totalElapsedMs <= ATTEMPT5_CONVERTER_LIMITS.totalMs
    && value.deadline.handshakeElapsedMs <= value.deadline.childElapsedMs
    && value.deadline.totalElapsedMs >= value.deadline.childElapsedMs
    && integer(value.deadline.stopElapsedMs) && integer(value.deadline.cleanupElapsedMs)
    && integer(value.deadline.finalizationElapsedMs)
    && value.deadline.stopElapsedMs === 0
    && value.deadline.finalizationElapsedMs === value.deadline.totalElapsedMs - value.deadline.childElapsedMs
    && value.deadline.stopElapsedMs + value.deadline.cleanupElapsedMs <= value.deadline.finalizationElapsedMs
    && value.deadline.finalizationElapsedMs <= ATTEMPT5_CONVERTER_LIMITS.finalizationMs
    && value.deadline.childDeadlineExceeded === false && value.deadline.stopDeadlineExceeded === false
    && value.deadline.cleanupDeadlineExceeded === false
    && value.deadline.deadlineExceeded === false
    && exactRecord(value.cleanup, CLEANUP_KEYS) && value.cleanup.status === 'REMOVED_CONFIRMED'
    && value.cleanup.identityRevalidated === true && value.cleanup.ancestryRevalidated === true
    && value.cleanup.deviceAndInodeRevalidated === true && value.cleanup.groupStoppedBeforeRemoval === true
    && value.cleanup.streamsClosedBeforeRemoval === true && value.cleanup.forceUsed === false
    && value.cleanup.tempRootRemoved === true && value.cleanup.enoentConfirmed === true
    && ['SUPPORTED_AND_DONE', 'UNSUPPORTED'].includes(value.cleanup.parentFsync)
    && value.cleanup.failure === null);
}

function planShapeValid(value) {
  return exactRecord(value, PLAN_KEYS) && exactRecord(value.env, ENV_KEYS)
    && ENV_KEYS.every(key => typeof value.env[key] === 'string')
    && dataArray(value.args) && value.args.every(item => typeof item === 'string')
    && dataArray(value.stdio) && value.stdio.every(item => typeof item === 'string')
    && value.recordType === 'ATTEMPT_5_CLOSED_STATIC_PLAN' && value.schemaVersion === 1
    && value.attemptId === 'attempt-5' && hex(value.profileSha256) && hex(value.inputSetSha256)
    && hex(value.sourceAllowlistSha256) && hex(value.inventoryAuthoritySha256)
    && hex(value.sandboxExecSha256) && hex(value.nodeSha256)
    && hex(value.adapterSha256) && hex(value.checkerSha256) && hex(value.helperSha256)
    && value.status === 'PREPARATION_ONLY' && value.result === 'BLOCKED'
    && value.reason === 'EXTERNAL_EXECUTION_AUTHORIZATION_SEAM_ABSENT'
    && value.staticMatch === true && value.executionEligible === false
    && value.runnable === false && value.verified === false;
}

function variantMaterialsValid(value) {
  return dataArray(value) && value.length === VARIANT_IDS.length && value.every((variant, index) =>
    exactRecord(variant, VARIANT_MATERIAL_KEYS) && variant.id === VARIANT_IDS[index]
    && typeof variant.inputBytes === 'string' && variant.inputBytes.length > 0
    && typeof variant.manifestBytes === 'string' && variant.manifestBytes.length > 0
    && Number.isSafeInteger(variant.count) && variant.count >= 3
    && dataArray(variant.checks) && variant.checks.length === 9 && variant.checks.every(item => item === true))
    && new Set(value.map(item => item.inputBytes)).size === VARIANT_IDS.length
    && new Set(value.map(item => item.manifestBytes)).size === VARIANT_IDS.length;
}

function buildReportExpectation({ plan, sourceFreezeSha256, variants }, sha256) {
  if (!planShapeValid(plan) || !hex(sourceFreezeSha256) || !variantMaterialsValid(variants)) {
    throw Error('ATTEMPT5_CONVERTER_EXPECTATION_INVALID');
  }
  const provenanceMaterial = { sourceFreezeSha256, inputSetSha256: plan.inputSetSha256,
    sourceAllowlistSha256: plan.sourceAllowlistSha256, profileSha256: plan.profileSha256,
    inventoryAuthoritySha256: plan.inventoryAuthoritySha256,
    adapterSha256: plan.adapterSha256, checkerSha256: plan.checkerSha256, helperSha256: plan.helperSha256,
    nodeSha256: plan.nodeSha256, sandboxExecSha256: plan.sandboxExecSha256 };
  const bindingSha256 = sha256(JSON.stringify(provenanceMaterial));
  const projected = variants.map(variant => ({ id: variant.id,
    input: sha256(JSON.stringify({ bindingSha256, id: variant.id, bytes: variant.inputBytes })),
    manifest: sha256(JSON.stringify({ bindingSha256, id: variant.id, bytes: variant.manifestBytes })),
    count: variant.count, checks: [...variant.checks] }));
  if (new Set(projected.map(item => item.input)).size !== VARIANT_IDS.length
    || new Set(projected.map(item => item.manifest)).size !== VARIANT_IDS.length) {
    throw Error('ATTEMPT5_CONVERTER_EXPECTATION_INVALID');
  }
  const provenance = { bindingSha256 };
  return deepFreeze({ recordType: 'ATTEMPT_5_EXPECTED_CONVERTER_REPORT', schemaVersion: 1,
    sourceFreezeSha256, materials: variants.map(variant => ({ ...variant, checks: [...variant.checks] })),
    provenance, variants: projected,
    aggregateSha256: sha256(JSON.stringify({ provenance, variants: projected })) });
}

function sameVariants(left, right) {
  return left.length === right.length && left.every((item, index) => VARIANT_KEYS.every(key =>
    key === 'checks' ? item.checks.length === right[index].checks.length
      && item.checks.every((check, checkIndex) => check === right[index].checks[checkIndex])
      : item[key] === right[index][key]));
}

function validateExpectedReport(value, plan, sha256) {
  return guarded(() => exactRecord(value, EXPECTED_REPORT_KEYS)
    && value.recordType === 'ATTEMPT_5_EXPECTED_CONVERTER_REPORT' && value.schemaVersion === 1
    && hex(value.sourceFreezeSha256) && variantMaterialsValid(value.materials)
    && exactRecord(value.provenance, REPORT_PROVENANCE_KEYS) && hex(value.provenance.bindingSha256)
    && dataArray(value.variants) && value.variants.length === VARIANT_IDS.length
    && value.variants.every((variant, index) => exactRecord(variant, VARIANT_KEYS)
      && variant.id === VARIANT_IDS[index] && hex(variant.input) && hex(variant.manifest)
      && Number.isSafeInteger(variant.count) && variant.count >= 3 && dataArray(variant.checks)
      && variant.checks.length === 9 && variant.checks.every(item => item === true))
    && hex(value.aggregateSha256)
    && (() => { const derived = buildReportExpectation({ plan, sourceFreezeSha256: value.sourceFreezeSha256,
      variants: value.materials }, sha256);
      return value.provenance.bindingSha256 === derived.provenance.bindingSha256
        && sameVariants(value.variants, derived.variants)
        && value.aggregateSha256 === derived.aggregateSha256; })());
}

function validateConverterReport(value, expected, plan, sha256) {
  return guarded(() => validateExpectedReport(expected, plan, sha256)
    && exactRecord(value, REPORT_KEYS) && value.v === 5 && value.attemptId === 'attempt-5'
    && value.status === 'CONVERTED' && value.workerName === 'qa-worker-sink'
    && value.mainModule === 'qa-sink-entry.mjs'
    && exactRecord(value.provenance, REPORT_PROVENANCE_KEYS) && hex(value.provenance.bindingSha256)
    && value.provenance.bindingSha256 === expected.provenance.bindingSha256
    && dataArray(value.variants) && value.variants.length === VARIANT_IDS.length
    && value.variants.every((variant, index) => exactRecord(variant, VARIANT_KEYS)
      && variant.id === VARIANT_IDS[index] && hex(variant.input) && hex(variant.manifest)
      && Number.isSafeInteger(variant.count) && variant.count >= 3
      && dataArray(variant.checks) && variant.checks.length === 9 && variant.checks.every(item => item === true))
    && new Set(value.variants.map(item => item.input)).size === VARIANT_IDS.length
    && new Set(value.variants.map(item => item.manifest)).size === VARIANT_IDS.length
    && sameVariants(value.variants, expected.variants)
    && hex(value.hash) && value.hash === expected.aggregateSha256
    && value.hash === sha256(JSON.stringify({ provenance: value.provenance, variants: value.variants })));
}

function validateAuthorization(value) {
  return guarded(() => exactRecord(value, AUTHORIZATION_KEYS)
    && value.recordType === 'ATTEMPT_5_AUTHORIZATION_STAGES' && value.schemaVersion === 1
    && exactRecord(value.staticImplementation, AUTHORIZATION_STAGE_KEYS)
    && exactRecord(value.converterPreflight, AUTHORIZATION_STAGE_KEYS)
    && exactRecord(value.converterGate, AUTHORIZATION_STAGE_KEYS)
    && exactRecord(value.attemptExecution, AUTHORIZATION_STAGE_KEYS)
    && value.staticImplementation.authorized === true
    && value.staticImplementation.reference === 'APPROVED_FOR_TEST_FIRST_CONVERTER_ENFORCEMENT_ADAPTER_ONLY'
    && value.converterPreflight.authorized === false && value.converterPreflight.reference === null
    && value.converterGate.authorized === false && value.converterGate.reference === null
    && value.attemptExecution.authorized === false && value.attemptExecution.reference === null);
}

const result = (status, verdict, reason) => deepFreeze({
  recordType: 'ATTEMPT_5_STATIC_CONFINEMENT_RESULT',
  schemaVersion: 1,
  status,
  result: verdict,
  reason,
  committedPass: false,
  converterImportAllowed: false,
  converterPreflightAuthorized: false,
  converterGateAuthorized: false,
  executionAuthorized: false,
});

function evaluateStaticReceipt(value, sha256) {
  const valid = guarded(() => exactRecord(value, BUNDLE_KEYS) && validateAuthorization(value.authorization)
    && validatePlan(value.plan, value.facts, sha256)
    && validateCapabilityProof(value.capabilityProof, value.plan)
    && validateLifecycleReceipt(value.lifecycle)
    && validateConverterReport(value.converterReport, value.expectedReport, value.plan, sha256)
    && value.lifecycle.output.stdoutBytes === new TextEncoder()
      .encode(`${JSON.stringify(value.converterReport)}\n`).byteLength);
  return valid
    ? result('STATIC_READY_NOT_AUTHORIZED', 'BLOCKED', 'AUTHORIZATION_STAGES_CLOSED')
    : result('BLOCKED', 'RED', 'STATIC_CONTRACT_INVALID');
}

/**
 * Creates a pure adapter. The hash port must itself be pure; it is never called
 * during module import or factory construction.
 */
export function createAttempt5ConverterEnforcement(ports) {
  if (!exactRecord(ports, ['sha256']) || typeof ports.sha256 !== 'function') {
    throw Error('ATTEMPT5_CONFINEMENT_PORTS_INVALID');
  }
  const sha256 = ports.sha256;
  return Object.freeze({
    validateHostFacts,
    validateRootFacts: (value, host) => validateHostFacts(host) && validateRootFacts(value, host, sha256),
    validateTrustedInventoryAuthority: (value, host, root, inputs) => validateHostFacts(host)
      && validateRootFacts(root, host, sha256)
      && inputShapeValid(inputs, host, sha256)
      && validateTrustedInventoryAuthority(value, host, root, inputs, sha256),
    validateInputFacts: (value, trustedInventoryAuthority, host, root) => validateHostFacts(host)
      && validateRootFacts(root, host, sha256)
      && validateInputFacts(value, trustedInventoryAuthority, host, root, sha256),
    deriveInputDigests: facts => {
      if (!exactRecord(facts, ['host', 'root', 'inputs', 'trustedInventoryAuthority'])
        || !validateHostFacts(facts.host)
        || !validateRootFacts(facts.root, facts.host, sha256)
        || !inputBaseValid(facts.inputs, facts.trustedInventoryAuthority,
          facts.host, facts.root, sha256)
        || facts.root.profileCurrent.contents !== buildProfile(facts)) {
        throw Error('ATTEMPT5_CONFINEMENT_FACTS_INVALID');
      }
      return deriveDigests(facts, sha256);
    },
    buildPlan: facts => buildPlan(facts, sha256),
    validatePlan: (value, facts) => validatePlan(value, facts, sha256),
    validateProfile: (value, facts) => validateProfile(value, facts, sha256),
    validateCapabilityProof,
    validateLifecycleReceipt,
    buildReportExpectation: value => buildReportExpectation(value, sha256),
    validateConverterReport: (value, expected, plan) => validateConverterReport(value, expected, plan, sha256),
    evaluateStaticReceipt: value => evaluateStaticReceipt(value, sha256),
  });
}
