import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

const SOURCES = [
  new URL('../scripts/saas06-measurement.ts', import.meta.url),
  new URL('../scripts/saas06-measurement/contracts.ts', import.meta.url),
  new URL('../scripts/saas06-measurement/collector.ts', import.meta.url),
  new URL('../scripts/saas06-measurement/fixtures.ts', import.meta.url),
  new URL('../scripts/saas06-measurement/local-adapter.ts', import.meta.url),
] as const;

const FORBIDDEN_SOURCE_PATTERNS = [
  /process\.env/,
  /process\.argv/,
  /import\s*\(/,
  /child_process/,
  /spawn(?:Sync)?\s*\(/,
  /exec(?:File|Sync)?\s*\(/,
  /set(?:Timeout|Interval|Immediate)\s*\(/,
  /addEventListener\s*\(/,
  /createServer\s*\(/,
  /listen\s*\(/,
  /fetch\s*\(/,
  /WebSocket/,
  /cloudflare:workers/,
  /from\s+['"]node:fs/,
] as const;

test('prepared modules have a statically inert import tree', async () => {
  for (const url of SOURCES) {
    const source = await readFile(url, 'utf8');
    for (const pattern of FORBIDDEN_SOURCE_PATTERNS) assert.equal(pattern.test(source), false, `${url.pathname}: ${pattern}`);
    assert.equal(source.startsWith('#!'), false);
  }
});

test('entry source exposes functions but has no executable main guard', async () => {
  const source = await readFile(SOURCES[0], 'utf8');
  assert.match(source, /export function parseMeasurementCommand/);
  assert.match(source, /export function dispatchPreparedCommand/);
  assert.doesNotMatch(source, /process\.exitCode|process\.stdout|import\.meta\.url\s*===/);
});

