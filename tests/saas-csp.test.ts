import test from 'node:test';
import assert from 'node:assert/strict';
import { GET } from '../app/route.ts';

const expected = "default-src 'none'; script-src 'self'; script-src-attr 'none'; style-src 'self'; style-src-elem 'self'; style-src-attr 'unsafe-inline'; connect-src 'self'; img-src 'self'; font-src 'none'; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-src 'none'";

test('HOSTED document Response enforces exact same-origin CSP while preserving HTML and no-store', async () => {
  const response = GET();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Content-Type'), 'text/html; charset=utf-8');
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.equal(response.headers.get('Content-Security-Policy'), expected);
  assert.equal(response.headers.has('Content-Security-Policy-Report-Only'), false);
  const directives = new Map(expected.split('; ').map(value => { const [name, ...sources] = value.split(' '); return [name, sources]; }));
  assert.deepEqual(directives.get('script-src'), ["'self'"]);
  assert.deepEqual(directives.get('script-src-attr'), ["'none'"]);
  assert.equal(directives.has('frame-ancestors'), false);
  assert.doesNotMatch(expected, /unsafe-eval|https?:|data:|blob:|\*/);
  const html = await response.text();
  assert.match(html, /<!doctype html>/i);
  assert.doesNotMatch(html, /<script\b(?![^>]*\bsrc=)[^>]*>/i);
  assert.doesNotMatch(html, /http-equiv=["']Content-Security-Policy/i);
});

test('standalone expands only frame sources and denies ancestors; executable directives remain strict', async () => {
  const { CONTENT_SECURITY_POLICY, STANDALONE_CONTENT_SECURITY_POLICY } = await import('../app/content-security-policy.ts');
  assert.equal(CONTENT_SECURITY_POLICY, expected);
  const parse = (policy: string) => new Map(policy.split('; ').map(value => { const [name, ...sources] = value.split(' '); return [name, sources]; }));
  const hosted = parse(CONTENT_SECURITY_POLICY), standalone = parse(STANDALONE_CONTENT_SECURITY_POLICY);
  assert.deepEqual(standalone.get('frame-src'), ["'self'", 'https://connect.pluggy.ai']);
  assert.deepEqual(standalone.get('frame-ancestors'), ["'none'"]);
  for (const [name, sources] of hosted) if (name !== 'frame-src') assert.deepEqual(standalone.get(name), sources, name);
  assert.deepEqual([...standalone.keys()].filter(name => !hosted.has(name)), ['frame-ancestors']);
  assert.doesNotMatch(STANDALONE_CONTENT_SECURITY_POLICY, /unsafe-eval|script-src 'self' 'unsafe-inline'/);
});
