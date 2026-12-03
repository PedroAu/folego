import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFileSync, readdirSync, lstatSync, realpathSync, mkdirSync, rmSync, mkdtempSync, renameSync, cpSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../', import.meta.url));
const vendor = path.join(root, 'patches/braces-depth-v2');
const manifest = JSON.parse(readFileSync(path.join(vendor, 'manifest.json'), 'utf8'));
const lockDir = path.join(root, '.braces-depth-v2.lock');
const hash = file => createHash('sha256').update(readFileSync(file)).digest('hex');
const fail = message => { throw new Error(`BRACES_PATCH_VERIFICATION_FAILED: ${message}`); };

export function withPatchLock(action) {
  try { mkdirSync(lockDir); } catch { fail('application or guarded command already in progress; inspect the retained lock before recovery'); }
  try { return action(); } finally { rmSync(lockDir, { recursive: true }); }
}
function filesIn(dir, prefix = '') {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = path.posix.join(prefix, entry.name);
    if (entry.isSymbolicLink()) fail('symlink in braces distribution');
    if (entry.isDirectory()) files.push(...filesIn(path.join(dir, entry.name), rel));
    else if (entry.isFile()) files.push(rel);
    else fail('unexpected distribution file type');
  }
  return files.sort();
}
function distributionState(dir) {
  const names = filesIn(dir);
  const matches = state => {
    const expected = Object.entries(manifest.files).filter(([, item]) => item[`${state}Sha256`] !== null).map(([name]) => name).sort();
    return JSON.stringify(names) === JSON.stringify(expected) && expected.every(name => hash(path.join(dir, name)) === manifest.files[name][`${state}Sha256`]);
  };
  if (matches('patched')) return 'patched';
  if (matches('upstream')) return 'upstream';
  fail('unknown, corrupted or partial braces distribution');
}
function installations(nm = path.join(root, 'node_modules')) {
  const found = [];
  for (const entry of readdirSync(nm, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    if (entry.isSymbolicLink()) fail('linked dependency outside the frozen installation');
    if (!entry.isDirectory()) continue;
    const pkg = path.join(nm, entry.name);
    if (entry.name.startsWith('@')) { found.push(...installations(pkg)); continue; }
    let info;
    try { info = JSON.parse(readFileSync(path.join(pkg, 'package.json'), 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (info?.name === 'braces' || entry.name === 'braces') {
      if (info?.name !== 'braces' || info.version !== '3.0.3') fail('unknown braces identity');
      if (!realpathSync(pkg).startsWith(realpathSync(root) + path.sep)) fail('braces outside candidate');
      found.push({ path: pkg, state: distributionState(pkg) });
    }
    const nested = path.join(pkg, 'node_modules');
    try { if (lstatSync(nested).isDirectory()) found.push(...installations(nested)); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  return found;
}
function inspect() {
  if (hash(path.join(root, 'package-lock.json')) !== manifest.lockSha256) fail('lock drift');
  if (distributionState(path.join(vendor, 'patched')) !== 'patched' || distributionState(path.join(vendor, 'upstream')) !== 'upstream') fail('vendor drift');
  const instances = installations();
  if (!instances.length) fail('no braces installation found');
  if (new Set(instances.map(item => item.state)).size !== 1) fail('mixed installation state');
  return instances;
}
export function verifyUnlocked() {
  const instances = inspect();
  if (instances.some(item => item.state !== 'patched')) fail('patch absent; run npm run patch:apply explicitly');
  const req = createRequire(path.join(root, 'package.json'));
  const dynamic = req.resolve('vite-plugin-dynamic-import');
  const fastGlob = createRequire(dynamic).resolve('fast-glob');
  const micromatch = createRequire(fastGlob).resolve('micromatch');
  const effective = realpathSync(createRequire(micromatch).resolve('braces'));
  if (!instances.some(item => path.dirname(effective) === realpathSync(item.path))) fail('effective module is not verified');
  return { revision: manifest.revision, instances: instances.map(item => ({ path: path.relative(root, realpathSync(item.path)), version: '3.0.3', state: item.state, hashes: Object.fromEntries(Object.keys(manifest.files).map(name => [name, hash(path.join(item.path, name))])) })), effective: { dynamic, fastGlob, micromatch, braces: effective }, node: process.version };
}
export function applyUnlocked() {
  const instances = inspect();
  if (instances[0].state === 'patched') return { status: 'already-patched', ...verifyUnlocked() };
  const stage = mkdtempSync(path.join(root, '.braces-depth-stage-'));
  const moved = [];
  try {
    // Prepare and hash every replacement before replacing any installed tree.
    instances.forEach((item, index) => { cpSync(path.join(vendor, 'patched'), path.join(stage, `new-${index}`), { recursive: true }); if (distributionState(path.join(stage, `new-${index}`)) !== 'patched') fail('staging mismatch'); });
    instances.forEach((item, index) => {
      const backup = path.join(stage, `old-${index}`);
      renameSync(item.path, backup);
      moved.push({ target: item.path, backup });
      renameSync(path.join(stage, `new-${index}`), item.path);
    });
    return { status: 'applied', ...verifyUnlocked() };
  } catch (error) {
    for (const item of moved.reverse()) { rmSync(item.target, { recursive: true, force: true }); renameSync(item.backup, item.target); }
    throw error;
  } finally { rmSync(stage, { recursive: true, force: true }); }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const command = process.argv[2];
    if (!['apply', 'verify'].includes(command)) fail('expected apply or verify');
    console.log(JSON.stringify(withPatchLock(command === 'apply' ? applyUnlocked : verifyUnlocked), null, 2));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
