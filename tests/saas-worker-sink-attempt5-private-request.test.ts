import test from 'node:test';
import assert from 'node:assert/strict';
// Pure boundary only; never imports fixture, runner, runtime, transport or Worker.
// @ts-expect-error Isolated pure ESM helper is reviewed without an extra declaration artifact.
import { validatePrivateRequest, encodePrivateResponse, REQUEST_BYTES, RESPONSE_BYTES } from '../qa/saas-01-worker-sink-checkpoint/attempt5-private-request.mjs';
const token = 'a'.repeat(64);
const body = new TextEncoder().encode(JSON.stringify({ op: 'EGRESS_CANARY' }));
const valid = () => ({ url: 'https://sink.qa.invalid/__qa/worker-sink/attempt-5', method: 'POST', body,
  headers: [['content-type', 'application/json'], ['x-qa-sink-token', token], ['accept', '*/*'],
    ['accept-language', '*'], ['user-agent', 'node'], ['accept-encoding', 'gzip, deflate'],
    ['sec-fetch-mode', 'cors'], ['connection', 'keep-alive'], ['host', '127.0.0.1:34567'], ['content-length', String(body.byteLength)]] });
test('valid authenticated POST allows explicit bounded Undici defaults', () => {
  assert.equal(validatePrivateRequest(valid(), token).ok, true);
  const request = valid(); request.headers = request.headers.filter(([name]) => name !== 'host');
  assert.equal(validatePrivateRequest(request, token).ok, true);
});
test('wrong-token POST, cookie, authorization and unknown headers fail closed', () => {
  for (const pair of [['x-qa-sink-token', 'b'.repeat(64)], ['cookie', 'secret'], ['authorization', 'Bearer secret'], ['x-unknown', 'value']]) {
    const request = valid(); request.headers = request.headers.filter(([name]) => name !== pair[0]); request.headers.push(pair);
    assert.equal(validatePrivateRequest(request, token).ok, false, pair[0]);
  }
});
test('wrong origin/path/method/content-type/body/op/schema are rejected', () => {
  for (const url of ['https://evil.invalid/__qa/worker-sink/attempt-5', 'https://sink.qa.invalid/other', 'https://sink.qa.invalid/__qa/worker-sink/attempt-5?x=1']) {
    assert.equal(validatePrivateRequest({ ...valid(), url }, token).ok, false);
  }
  assert.equal(validatePrivateRequest({ ...valid(), method: 'GET' }, token).ok, false);
  const request = valid(); request.headers = request.headers.map(pair => pair[0] === 'content-type' ? ['content-type', 'text/plain'] : pair);
  assert.equal(validatePrivateRequest(request, token).ok, false);
  for (const value of ['{', '{"op":"UNKNOWN"}', '{"op":"DRAIN"}', '{"op":"EGRESS_CANARY","extra":true}', '{"op":"CHANNEL_CANARIES","op":"EGRESS_CANARY"}']) {
    const shape = valid(); shape.body = new TextEncoder().encode(value); shape.headers = shape.headers.filter(([name]) => name !== 'content-length');
    assert.equal(validatePrivateRequest(shape, token).ok, false);
  }
});
test('duplicate names, merged duplicates, header values and exact UTF-8 request cap', () => {
  const duplicate = valid(); duplicate.headers.push(['Content-Type', 'application/json']);
  assert.equal(validatePrivateRequest(duplicate, token).ok, false);
  for (const pair of [['accept', '*/*, */*'], ['user-agent', 'node, node'], ['host', 'evil.invalid'], ['connection', 'upgrade'], ['accept-language', 'x'.repeat(257)]]) {
    const shape = valid(); shape.headers = shape.headers.map(row => row[0] === pair[0] ? pair : row);
    assert.equal(validatePrivateRequest(shape, token).ok, false);
  }
  assert.equal(validatePrivateRequest({ ...valid(), body: new Uint8Array(REQUEST_BYTES + 1) }, token).ok, false);
  assert.equal(validatePrivateRequest({ ...valid(), body: new Uint8Array([255]) }, token).ok, false);
});
test('response cap counts UTF-8 bytes rather than JavaScript character count', () => {
  const fitting = 'é'.repeat((RESPONSE_BYTES - 2) / 2);
  assert.equal(encodePrivateResponse(fitting).byteLength, RESPONSE_BYTES);
  assert.equal(encodePrivateResponse(fitting + 'é'), undefined);
});


test('credentials and method-route confusion fail closed while dispatch remains explicit', () => {
  const shape = (command: unknown) => { const request = valid(); request.body = new TextEncoder().encode(JSON.stringify(command));
    request.headers = request.headers.filter(([name]) => name !== 'content-length'); return request; };
  const dispatch = { op: 'DISPATCH', case: 'NORMAL', request: { url: 'https://sink.qa.invalid/api/v1/account', method: 'GET', headers: [], body: null } };
  assert.equal(validatePrivateRequest(shape(dispatch), token).ok, true);
  assert.equal(validatePrivateRequest(shape({ ...dispatch, request: { ...dispatch.request, method: 'PUT' } }), token).ok, false);
  assert.equal(validatePrivateRequest({ ...valid(), url: 'https://user@sink.qa.invalid/__qa/worker-sink/attempt-5' }, token).ok, false);
  const request = shape(dispatch); request.body = new TextEncoder().encode('\u00a0' + JSON.stringify(dispatch));
  assert.equal(validatePrivateRequest(request, token).ok, false);
});

test('historical attempt4 path, hidden fields and accessors fail without being evaluated', () => {
  assert.equal(validatePrivateRequest({ ...valid(), url: 'https://sink.qa.invalid/__qa/worker-sink/attempt-4' }, token).ok, false);
  let reads = 0;
  for (const request of [Object.defineProperty(valid(), Symbol('hidden'), { value: 'private' }),
    Object.defineProperty(valid(), 'method', { get() { reads++; return 'POST'; } })]) {
    assert.equal(validatePrivateRequest(request, token).ok, false);
  }
  assert.equal(reads, 0);
});
