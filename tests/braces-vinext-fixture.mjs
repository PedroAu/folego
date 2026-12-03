import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire, Module } from 'node:module';
import { root, verifyUnlocked, withPatchLock } from '../scripts/braces-patch.mjs';
const verified = withPatchLock(verifyUnlocked);
const mode = process.argv[2] ?? 'patched';
assert.ok(['patched', 'upstream-shallow'].includes(mode));
if (mode === 'upstream-shallow') {
  // Frozen upstream comparison ONLY for shallow compatibility. The deliberate
  // rejection fixture below is skipped in this mode, so baseline is not probed.
  const req = createRequire(import.meta.url);
  const cached = new Module(verified.effective.braces);
  cached.filename = verified.effective.braces; cached.loaded = true;
  cached.exports = req('../patches/braces-depth-v2/upstream');
  req.cache[verified.effective.braces] = cached;
}
const { loadNextConfig } = await import(pathToFileURL(path.join(root, 'node_modules/vinext/dist/config/next-config.js')));
const fixtureRoot = path.join(root, '.braces-vinext-fixture');
mkdirSync(fixtureRoot, { recursive: true });
const result = { mode, configCompatibility: [], dynamicInterop: null, rejection: null };
try {
  for (const ext of ['cjs', 'mjs', 'ts']) {
    const dir = path.join(fixtureRoot, ext); mkdirSync(dir, { recursive: true });
    const source = ext === 'cjs' ? "module.exports = {env:{CASE:'alpha'}};" : "export default {env:{CASE:'alpha'}};";
    writeFileSync(path.join(dir, `next.config.${ext}`), source);
    const config = await loadNextConfig(dir); assert.equal(config.env.CASE, 'alpha'); result.configCompatibility.push(ext);
  }
  const dynamic = path.join(fixtureRoot, 'dynamic'); mkdirSync(path.join(dynamic, 'variants'), { recursive: true });
  writeFileSync(path.join(dynamic, 'variants/a.cjs'), "module.exports = 'alpha';");
  writeFileSync(path.join(dynamic, 'variants/b.cjs'), "module.exports = 'beta';");
  writeFileSync(path.join(dynamic, 'helper.cjs'), "exports.load = name => require('./variants/' + name + '.cjs');");
  writeFileSync(path.join(dynamic, 'next.config.ts'), "import helper from './helper.cjs'; export default {env:{CASE:helper.load('a'),SECOND:helper.load('b')}};");
  const config = await loadNextConfig(dynamic); const values = Object.fromEntries(Object.entries(config.env).map(([key, value]) => [key, value?.default ?? value]));
  assert.deepEqual(values, { CASE: 'alpha', SECOND: 'beta' });
  result.dynamicExactShape = Object.fromEntries(Object.entries(config.env).map(([key, value]) => [key, { typeof: typeof value, tag: Object.prototype.toString.call(value), nullPrototype: Object.getPrototypeOf(value) === null, ownKeys: Reflect.ownKeys(value).map(String), descriptors: Object.fromEntries(Reflect.ownKeys(value).map(prop => { const d = Object.getOwnPropertyDescriptor(value, prop); return [String(prop), { enumerable: d.enumerable, configurable: d.configurable, getter: typeof d.get, setter: typeof d.set, value: 'value' in d ? d.value : value[prop] }]; })) }]));
  result.dynamicInterop = { CASE: typeof config.env.CASE === 'object' ? 'module-default' : 'primitive', SECOND: typeof config.env.SECOND === 'object' ? 'module-default' : 'primitive', values };
  result.configCompatibility.push('ts-dynamic-cjs-require');
  if (mode === 'patched') {
  const failing = path.join(fixtureRoot, 'reject'); mkdirSync(failing, { recursive: true });
  const prefix = './' + '{'.repeat(65) + 'x' + '}'.repeat(65) + '/';
  writeFileSync(path.join(failing, 'helper.cjs'), `exports.load = name => require(${JSON.stringify(prefix)} + name + '.cjs');`);
  writeFileSync(path.join(failing, 'next.config.ts'), "import helper from './helper.cjs'; export default {env:{CASE:helper.load('a')}};");
  try { await loadNextConfig(failing); throw new Error('REJECTION_WAS_SILENT_SUCCESS'); }
  catch (error) {
    assert.notEqual(error.message, 'REJECTION_WAS_SILENT_SUCCESS');
    const chain = []; let item = error; for (let i = 0; item && i < 8; i++, item = item.cause) chain.push({ code: item.code, message: item.message });
    assert.ok(chain.some(item => item.code === 'BRACES_COMPLEXITY_LIMIT' || /complexity limit/.test(item.message)), JSON.stringify(chain));
    result.rejection = { propagated: true, code: chain.find(item => item.code === 'BRACES_COMPLEXITY_LIMIT')?.code ?? 'wrapped-complexity-limit' };
  }
  }
  console.log(JSON.stringify(result, null, 2));
} finally { rmSync(fixtureRoot, { recursive: true, force: true }); }
