import { isAbsolute, join, normalize } from 'node:path';

// Preparation-only contract. No filesystem, process, runtime, timers, network or logs.
// Adapter calls below are injected; importing this module never invokes them.
const OPS = Object.freeze(['BOOT_READY', 'BOOT_GET_WORKER', 'BOOT_GET_D1']);
const CATEGORIES = Object.freeze(['UNKNOWN', 'TYPE_ERROR', 'ASSERTION_ERROR', 'ERROR']);
const CLEANUP_OUTCOMES = Object.freeze(['unknown', 'attempted', 'succeeded', 'failed']);
const CAPS = Object.freeze({ events: 64, messageBytes: 512, totalBytes: 32 * 1024 });
const invalid = () => { throw Error('BOOT_CONTRACT_INVALID'); };
const unknown = () => ({ category: 'UNKNOWN', site: 'UNKNOWN' });
const integer = value => Number.isSafeInteger(value) && value >= 0;
const guarded = check => { try { return Boolean(check()); } catch { return false; } };

// Validate descriptors before reading fields. Symbols, hidden fields, accessors and
// inherited application data are forbidden as well as ordinary enumerable extras.
function exact(value, keys) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) return false;
  const descriptors = Object.getOwnPropertyDescriptors(value), names = Reflect.ownKeys(descriptors);
  return names.length === keys.length && names.every(name => typeof name === 'string'
    && keys.includes(name) && Object.hasOwn(descriptors[name], 'value') && descriptors[name].enumerable);
}

function dataArray(value) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return false;
  const descriptors = Object.getOwnPropertyDescriptors(value);
  return Reflect.ownKeys(descriptors).length === value.length + 1
    && Array.from({ length: value.length }, (_, index) => descriptors[index])
      .every(item => item && Object.hasOwn(item, 'value') && item.enumerable);
}

const rootValid = value => typeof value === 'string' && isAbsolute(value)
  && normalize(value) === value && !/[\\\0\r\n]/.test(value);
const nameValid = name => typeof name === 'string' && /^(?:[A-Za-z0-9_.~-]+\/)*[A-Za-z0-9_.~-]+\.(?:mjs|js)$/.test(name)
  && name.split('/').every(part => part !== '.' && part !== '..')
  && !['qa-sink-entry.mjs', 'qa-private-request.mjs'].includes(name);
const classificationValid = value => exact(value, ['category', 'site'])
  && CATEGORIES.includes(value.category) && value.site === 'UNKNOWN';

/** Compose only descriptors: the private wrapper must be the actual first module. */
export function composeModules(input) {
  if (!guarded(() => exact(input, ['serverDirectory', 'entrySource', 'privateRequestSource', 'moduleNames'])
    && rootValid(input.serverDirectory) && typeof input.entrySource === 'string' && input.entrySource.length > 0
    && typeof input.privateRequestSource === 'string' && input.privateRequestSource.length > 0
    && dataArray(input.moduleNames) && input.moduleNames.every(nameValid)
    && input.moduleNames.includes('index.js') && new Set(input.moduleNames).size === input.moduleNames.length)) invalid();
  return [
    { type: 'ESModule', path: join(input.serverDirectory, 'qa-sink-entry.mjs'), contents: input.entrySource },
    { type: 'ESModule', path: join(input.serverDirectory, 'qa-private-request.mjs'), contents: input.privateRequestSource },
    ...input.moduleNames.map(name => ({ type: 'ESModule', path: join(input.serverDirectory, name) })),
  ];
}

/** Validate the complete descriptor order, including the historical helper-first defect. */
export function validateModules(modules, serverDirectory) {
  return guarded(() => rootValid(serverDirectory) && dataArray(modules) && modules.length >= 3
    && modules.every((module, index) => exact(module, index < 2 ? ['type', 'path', 'contents'] : ['type', 'path'])
      && module.type === 'ESModule' && typeof module.path === 'string'
      && (index < 2 ? module.path === join(serverDirectory, index === 0 ? 'qa-sink-entry.mjs' : 'qa-private-request.mjs')
        && typeof module.contents === 'string' && module.contents.length > 0
        : module.path.startsWith(join(serverDirectory, '/')) && nameValid(module.path.slice(join(serverDirectory, '/').length))))
    && new Set(modules.map(module => module.path)).size === modules.length
    && modules.slice(2).some(module => module.path === join(serverDirectory, 'index.js')));
}

/** New v5 state has no PASS field and is never accepted as an attempt4 journal. */
export function createBootState() {
  return { v: 5, stage: 'BOOT_DB', suboperation: 'NONE', started: 0, returned: 0, primaryFailure: null,
    cleanup: { dispose: { attempted: false, outcome: 'unknown' }, remove: { attempted: false, outcome: 'unknown' } } };
}

const cleanupValid = value => exact(value, ['attempted', 'outcome']) && typeof value.attempted === 'boolean'
  && CLEANUP_OUTCOMES.includes(value.outcome) && (value.attempted || value.outcome === 'unknown');

export function validateBootState(state) {
  return guarded(() => exact(state, ['v', 'stage', 'suboperation', 'started', 'returned', 'primaryFailure', 'cleanup'])
    && state.v === 5 && state.stage === 'BOOT_DB' && integer(state.started) && state.started <= OPS.length
    && integer(state.returned) && state.returned <= state.started && state.started - state.returned <= 1
    && state.suboperation === (state.started ? OPS[state.started - 1] : 'NONE')
    && (state.primaryFailure === null || (exact(state.primaryFailure, ['suboperation', 'category', 'site'])
      && state.primaryFailure.suboperation === state.suboperation && state.started === state.returned + 1
      && CATEGORIES.includes(state.primaryFailure.category) && state.primaryFailure.site === 'UNKNOWN'))
    && exact(state.cleanup, ['dispose', 'remove']) && cleanupValid(state.cleanup.dispose) && cleanupValid(state.cleanup.remove)
    && (state.primaryFailure !== null || (!state.cleanup.dispose.attempted && !state.cleanup.remove.attempted)));
}

/** ENTER records intent; only RETURN after adapter resolution records completion. */
export function bootTransition(prior, event) {
  if (!validateBootState(prior) || !guarded(() => (exact(event, ['kind', 'suboperation'])
    || exact(event, ['kind', 'suboperation', 'classification']))
    && (event.kind === 'FAIL' ? exact(event, ['kind', 'suboperation', 'classification']) : exact(event, ['kind', 'suboperation']))
    && OPS.includes(event.suboperation) && ['ENTER', 'RETURN', 'FAIL'].includes(event.kind)
    && prior.primaryFailure === null)) invalid();
  const next = structuredClone(prior);
  if (event.kind === 'ENTER') {
    if (prior.started !== prior.returned || event.suboperation !== OPS[prior.started]) invalid();
    next.started++; next.suboperation = event.suboperation;
  } else {
    if (prior.started !== prior.returned + 1 || event.suboperation !== prior.suboperation) invalid();
    if (event.kind === 'RETURN') next.returned++;
    else {
      if (!guarded(() => classificationValid(event.classification))) invalid();
      next.primaryFailure = { suboperation: event.suboperation,
        category: event.classification.category, site: event.classification.site };
    }
  }
  return next;
}

/** Unknown completion is terminal for this model: a later promise cannot promote it. */
export function cleanupTransition(prior, event) {
  if (!validateBootState(prior) || prior.primaryFailure === null
    || !guarded(() => exact(event, ['kind', 'operation']) && ['DISPOSE', 'REMOVE_TEMP'].includes(event.operation)
      && ['ATTEMPT', 'SUCCEEDED', 'FAILED', 'UNKNOWN'].includes(event.kind))) invalid();
  const key = event.operation === 'DISPOSE' ? 'dispose' : 'remove', current = prior.cleanup[key];
  if (event.kind === 'ATTEMPT' ? current.attempted : current.outcome !== 'attempted') invalid();
  const next = structuredClone(prior);
  next.cleanup[key] = { attempted: true, outcome: event.kind === 'ATTEMPT' ? 'attempted' : event.kind.toLowerCase() };
  return next;
}

/** No raw message/name/stack/path inspection. Exact source-site attribution is deferred. */
export function classifyBootFailure(error) {
  try {
    if (error instanceof TypeError) return { category: 'TYPE_ERROR', site: 'UNKNOWN' };
    if (error instanceof Error) {
      const code = Object.getOwnPropertyDescriptor(error, 'code');
      return { category: code && Object.hasOwn(code, 'value') && code.value === 'ERR_ASSERTION'
        ? 'ASSERTION_ERROR' : 'ERROR', site: 'UNKNOWN' };
    }
  } catch { /* Uninspectable errors remain unknown; never emit the classifier failure. */ }
  return unknown();
}

function safelyClassify(error, classifier) {
  try {
    const value = classifier(error);
    if (classificationValid(value)) return { category: value.category, site: value.site };
    // Async classifiers are unsupported. Consume rejection without awaiting or logging;
    // a stalled classification cannot extend the externally owned workload deadline.
    if (value instanceof Promise) void Promise.prototype.then.call(value, () => {}, () => {});
  } catch { /* Preserve the original error even if classification itself throws. */ }
  return unknown();
}

/** Synthetic adapter model, never a runtime runner or readiness/cleanup proof.
 * Only `state` is serializable evidence. `primaryError`, worker and database are
 * local references for a future adapter to retain/rethrow; never log/serialize them.
 * No timeout/cancellation is claimed: the future external owner must enforce budgets.
 */
export async function observeBootstrap(adapters, classifier = classifyBootFailure) {
  if (!guarded(() => exact(adapters, ['ready', 'getWorker', 'getD1', 'dispose', 'remove'])
    && ['ready', 'getWorker', 'getD1'].every(key => typeof adapters[key] === 'function')
    && ['dispose', 'remove'].every(key => adapters[key] === null || typeof adapters[key] === 'function')
    && typeof classifier === 'function')) invalid();
  let state = createBootState(), primaryError = null, worker, database;
  for (let index = 0; index < OPS.length; index++) {
    const suboperation = OPS[index];
    state = bootTransition(state, { kind: 'ENTER', suboperation });
    try {
      const result = await adapters[['ready', 'getWorker', 'getD1'][index]]();
      if (index === 1) worker = result;
      if (index === 2) database = result;
      state = bootTransition(state, { kind: 'RETURN', suboperation });
    } catch (error) {
      primaryError = error;
      state = bootTransition(state, { kind: 'FAIL', suboperation, classification: safelyClassify(error, classifier) });
      break;
    }
  }
  if (state.primaryFailure !== null) {
    for (const [key, operation] of [['dispose', 'DISPOSE'], ['remove', 'REMOVE_TEMP']]) {
      if (adapters[key] === null) continue;
      state = cleanupTransition(state, { kind: 'ATTEMPT', operation });
      try {
        await adapters[key]();
        state = cleanupTransition(state, { kind: 'SUCCEEDED', operation });
      } catch { state = cleanupTransition(state, { kind: 'FAILED', operation }); }
    }
  }
  return { state, primaryError, worker, database };
}

/** v5 replacement payload for the existing failure frame; no extra progress events. */
export function makeBootFailureDiagnostic(state, seq, elapsedMs) {
  if (!validateBootState(state) || state.primaryFailure === null) invalid();
  const result = { v: 5, channel: 'diagnostic', seq, kind: 'STAGE_FAILED', stage: 'BOOT_DB', elapsedMs,
    code: 'UNKNOWN', state: 'REJECT', oracle: 0, operation: 'NONE', deadlineMs: 0, origin: 'NONE', action: 'NONE',
    boot: { ...state.primaryFailure, started: state.started, returned: state.returned } };
  if (!validateBootFailureDiagnostic(result)) invalid();
  return result;
}

export function validateBootFailureDiagnostic(value) {
  return guarded(() => exact(value, ['v', 'channel', 'seq', 'kind', 'stage', 'elapsedMs', 'code', 'state',
    'oracle', 'operation', 'deadlineMs', 'origin', 'action', 'boot'])
    && value.v === 5 && value.channel === 'diagnostic' && integer(value.seq) && value.seq > 0 && value.seq <= CAPS.events
    && value.kind === 'STAGE_FAILED' && value.stage === 'BOOT_DB' && integer(value.elapsedMs)
    && value.code === 'UNKNOWN' && value.state === 'REJECT' && value.oracle === 0 && value.operation === 'NONE'
    && value.deadlineMs === 0 && value.origin === 'NONE' && value.action === 'NONE'
    && exact(value.boot, ['suboperation', 'category', 'site', 'started', 'returned'])
    && integer(value.boot.started) && value.boot.started > 0 && value.boot.started <= OPS.length
    && integer(value.boot.returned) && value.boot.returned === value.boot.started - 1
    && value.boot.suboperation === OPS[value.boot.started - 1]
    && CATEGORIES.includes(value.boot.category) && value.boot.site === 'UNKNOWN'
    && new TextEncoder().encode(JSON.stringify(value)).byteLength <= CAPS.messageBytes);
}
