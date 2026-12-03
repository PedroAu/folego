// Pure transport-aware QA boundary. Also loaded verbatim as an ephemeral Worker module.
export const PRIVATE_ROUTE = '/__qa/worker-sink/attempt-5';
export const REQUEST_BYTES = 1024 * 1024;
export const RESPONSE_BYTES = 64 * 1024;
const byteLength = text => new TextEncoder().encode(text).byteLength;
export function isClosedRecord(value, keys) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) return false;
  const descriptors = Object.getOwnPropertyDescriptors(value), names = Reflect.ownKeys(descriptors);
  return names.length === keys.length && names.every(name => typeof name === 'string'
    && keys.includes(name) && Object.hasOwn(descriptors[name], 'value') && descriptors[name].enumerable);
}
export function isDataArray(value) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return false;
  const descriptors = Object.getOwnPropertyDescriptors(value);
  return Reflect.ownKeys(descriptors).length === value.length + 1
    && Array.from({ length: value.length }, (_, index) => descriptors[index])
      .every(item => item && Object.hasOwn(item, 'value') && item.enumerable);
}
const exact = isClosedRecord;
const reject = () => ({ ok: false, status: 403, code: 'PRIVATE_REQUEST_INVALID' });
const transportHeaders = new Set(['accept', 'accept-language', 'user-agent', 'accept-encoding',
  'sec-fetch-mode', 'host', 'connection', 'content-length', 'content-type', 'x-qa-sink-token']);

function benignHeader(name, value, targetHost, bodyLength) {
  if (typeof value !== 'string' || byteLength(value) > 256 || /[\r\n\0]/.test(value)) return false;
  if (name === 'accept') return value === '*/*';
  if (name === 'accept-language') return ['*', 'en-US,en;q=0.9'].includes(value);
  if (name === 'user-agent') return /^(?:node|undici|Miniflare(?:\/[0-9.a-z-]{1,40})?)$/.test(value);
  if (name === 'accept-encoding') return ['gzip, deflate', 'gzip, deflate, br', 'br, gzip, deflate', 'identity'].includes(value);
  if (name === 'sec-fetch-mode') return ['cors', 'same-origin', 'no-cors'].includes(value);
  if (name === 'connection') return ['keep-alive', 'close'].includes(value);
  if (name === 'content-length') return /^(?:0|[1-9][0-9]{0,6})$/.test(value) && Number(value) === bodyLength;
  if (name === 'host') {
    if (value === targetHost) return true;
    const loopback = /^(?:127\.0\.0\.1|localhost|\[::1\]):([1-9][0-9]{0,4})$/.exec(value);
    return Boolean(loopback && Number(loopback[1]) <= 65535);
  }
  return false;
}

// Bounded recursive JSON decoder rejects duplicate keys before JSON.parse could erase them.
export function parseUniqueJson(text) {
  let offset = 0, nodes = 0;
  const whitespace = () => { while (/^[ \t\r\n]$/.test(text[offset] ?? '') && offset < text.length) offset++; };
  const string = () => {
    const start = offset++;
    while (offset < text.length) {
      const character = text[offset++];
      if (character === '\\') { offset++; continue; }
      if (character === '"') return JSON.parse(text.slice(start, offset));
    }
    throw Error('JSON_INVALID');
  };
  const value = depth => {
    whitespace(); if (++nodes > 10_000 || depth > 16) throw Error('JSON_BUDGET');
    if (text[offset] === '"') return string();
    if (text[offset] === '{') {
      offset++; whitespace(); const result = Object.create(null), keys = new Set();
      if (text[offset] === '}') { offset++; return result; }
      for (;;) {
        whitespace(); if (text[offset] !== '"') throw Error('JSON_INVALID');
        const key = string(); whitespace(); if (keys.has(key) || text[offset++] !== ':') throw Error('JSON_DUPLICATE_OR_INVALID');
        keys.add(key); result[key] = value(depth + 1); whitespace();
        const separator = text[offset++]; if (separator === '}') return result;
        if (separator !== ',') throw Error('JSON_INVALID');
      }
    }
    if (text[offset] === '[') {
      offset++; whitespace(); const result = [];
      if (text[offset] === ']') { offset++; return result; }
      for (;;) { result.push(value(depth + 1)); whitespace(); const separator = text[offset++];
        if (separator === ']') return result; if (separator !== ',') throw Error('JSON_INVALID'); }
    }
    const token = /^(?:true|false|null|-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?)/.exec(text.slice(offset));
    if (!token) throw Error('JSON_INVALID'); offset += token[0].length;
    const result = JSON.parse(token[0]); if (typeof result === 'number' && !Number.isFinite(result)) throw Error('JSON_INVALID');
    return result;
  };
  const result = value(0); whitespace(); if (offset !== text.length) throw Error('JSON_INVALID'); return result;
}

function commandValid(command) {
  if (!command || typeof command !== 'object') return false;
  if (['CHANNEL_CANARIES', 'EGRESS_CANARY'].includes(command.op)) return exact(command, ['op']);
  if (command.op === 'DRAIN') return exact(command, ['op', 'marker']) && typeof command.marker === 'string'
    && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(command.marker);
  if (command.op !== 'DISPATCH' || !exact(command, ['op', 'case', 'request']) || command.case !== 'NORMAL') return false;
  const request = command.request;
  if (!exact(request, ['url', 'method', 'headers', 'body']) || !['GET', 'PUT'].includes(request.method)
    || typeof request.url !== 'string' || byteLength(request.url) > 256 || !Array.isArray(request.headers)
    || request.headers.length > 32 || (request.body !== null && typeof request.body !== 'string')) return false;
  const url = new URL(request.url);
  if (url.username || url.password || url.origin !== 'https://sink.qa.invalid' || url.search || url.hash
    || !['/api/v1/account', '/api/v1/finance/snapshot'].includes(url.pathname)
    || (request.method === 'GET' && (url.pathname !== '/api/v1/account' || request.body !== null))
    || (request.method === 'PUT' && (url.pathname !== '/api/v1/finance/snapshot' || request.body === null)) || (request.body !== null && byteLength(request.body) > REQUEST_BYTES)) return false;
  const seen = new Set();
  return request.headers.every(pair => {
    if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== 'string' || typeof pair[1] !== 'string') return false;
    const name = pair[0].toLowerCase();
    if (!/^[a-z0-9-]{1,64}$/.test(name) || seen.has(name) || byteLength(pair[1]) > 4096 || /[\r\n\0]/.test(pair[1])) return false;
    seen.add(name); return true;
  });
}

export function validatePrivateRequest(input, expectedToken) {
  try {
    if (!exact(input, ['url', 'method', 'headers', 'body']) || typeof input.url !== 'string'
      || byteLength(input.url) > 256 || input.method !== 'POST' || !Array.isArray(input.headers)
      || input.headers.length > transportHeaders.size || !(input.body instanceof Uint8Array)
      || input.body.byteLength > REQUEST_BYTES || typeof expectedToken !== 'string' || !/^[a-f0-9]{64}$/.test(expectedToken)) return reject();
    const url = new URL(input.url);
    if (url.username || url.password || url.origin !== 'https://sink.qa.invalid' || url.pathname !== PRIVATE_ROUTE || url.search || url.hash) return reject();
    const headers = new Map();
    for (const pair of input.headers) {
      if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== 'string') return reject();
      const name = pair[0].toLowerCase(), value = pair[1];
      if (!transportHeaders.has(name) || headers.has(name) || typeof value !== 'string') return reject();
      if (name === 'x-qa-sink-token') { if (value !== expectedToken) return reject(); }
      else if (name === 'content-type') { if (value !== 'application/json') return reject(); }
      else if (!benignHeader(name, value, url.host, input.body.byteLength)) return reject();
      headers.set(name, value);
    }
    if (headers.get('x-qa-sink-token') !== expectedToken || headers.get('content-type') !== 'application/json') return reject();
    const command = parseUniqueJson(new TextDecoder('utf-8', { fatal: true }).decode(input.body));
    return commandValid(command) ? { ok: true, command } : reject();
  } catch { return reject(); }
}

export function encodePrivateResponse(value) {
  try { const bytes = new TextEncoder().encode(JSON.stringify(value)); return bytes.byteLength <= RESPONSE_BYTES ? bytes : undefined; }
  catch { return undefined; }
}
