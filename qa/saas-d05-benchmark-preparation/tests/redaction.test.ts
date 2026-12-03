import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

test('result schema is closed and exposes no free-form payload field', async () => {
  const schema = JSON.parse(await readFile(`${ROOT}/result.schema.json`, 'utf8')) as Record<string, unknown>;
  assert.equal(schema.additionalProperties, false);
  const serialized = JSON.stringify(schema).toLowerCase();
  for (const forbidden of ['snapshot_value', 'secret_value', 'connection_string', 'raw_payload', 'email', 'subject']) {
    assert.equal(serialized.includes(forbidden), false, forbidden);
  }
});

test('authorisation template starts ungranted and deny-by-default', async () => {
  const template = JSON.parse(await readFile(`${ROOT}/run-authorization.template.json`, 'utf8')) as {
    state: string; network: { default: string }; external_decision: { reference: string | null };
  };
  assert.equal(template.state, 'NOT_GRANTED');
  assert.equal(template.network.default, 'DENY');
  assert.equal(template.external_decision.reference, null);
});

test('schema forbids zero-attempt PASS and requires cache-disabled financial base cells', async () => {
  const schema = JSON.parse(await readFile(`${ROOT}/result.schema.json`, 'utf8')) as {
    allOf: unknown[]; $defs: { cell: { allOf: unknown[] } };
  };
  const serialized = JSON.stringify(schema);
  assert.equal(serialized.includes('AUTHORITY_FINANCIAL_BASE'), true);
  assert.equal(serialized.includes('"attempts":{"minItems":1}'), true);
  assert.equal(serialized.includes('"unexpected_failure":{"const":0}'), false);
  assert.equal(serialized.includes('EXPECTED_FAULTS_OBSERVED'), true);
  assert.equal(serialized.includes('scenario_results'), true);
  for (const requiredAttemptField of ['scenario_id', 'step', 'participant', 'operation_ref', 'adapter_state', 'code', 'effect_count', 'population', 'duration_milliseconds', 'cleanup_issues']) {
    assert.equal(serialized.includes(requiredAttemptField), true, requiredAttemptField);
  }
  assert.equal(schema.allOf.length > 0, true);
});
