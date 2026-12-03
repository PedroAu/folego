import { spawnSync } from 'node:child_process';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { root, verifyUnlocked, withPatchLock } from './braces-patch.mjs';
const originals = JSON.parse(readFileSync(path.join(root, 'patches/braces-depth-v2/entrypoints.json'), 'utf8'));
const command = process.argv[2];
if (!Object.hasOwn(originals, command)) throw new Error('Unknown guarded entrypoint');

const r7Flag = process.env.FOLEGO_R7_ISOLATED_BUILD;
const r7Root = process.env.FOLEGO_R7_ISOLATED_ROOT;
const hostedBuild = command === 'build' || command === 'build:hosted';
const activeSourceRoot = '/Users/pedroaugusto/Documents/Pedro/PedroHub/apps/folego';
const failR7 = reason => { throw new Error(`R7_ISOLATED_BUILD_REJECTED: ${reason}`); };

function inspectPath(expected, kind, mode, uid, empty = false) {
  let stat;
  try { stat = lstatSync(expected); } catch { failR7(`missing ${kind}: ${expected}`); }
  if (stat.isSymbolicLink() || (kind === 'directory' ? !stat.isDirectory() : !stat.isFile())) failR7(`invalid ${kind}: ${expected}`);
  if (realpathSync(expected) !== expected) failR7(`aliased ${kind}: ${expected}`);
  if (stat.uid !== uid) failR7(`wrong owner: ${expected}`);
  if ((stat.mode & 0o7777) !== mode) failR7(`wrong mode: ${expected}`);
  if (empty && stat.size !== 0) failR7(`nonempty config: ${expected}`);
  return stat;
}

function assertNoSymlinkComponents(absolute) {
  const parsed = path.parse(absolute);
  let current = parsed.root;
  for (const part of absolute.slice(parsed.root.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    let stat;
    try { stat = lstatSync(current); } catch { failR7(`missing path component: ${current}`); }
    if (stat.isSymbolicLink() || !stat.isDirectory() || realpathSync(current) !== current) failR7(`aliased path component: ${current}`);
  }
}

function isolatedBuildEnvironment() {
  if (typeof process.getuid !== 'function') failR7('owner check unavailable');
  const expectedRoot = path.resolve(root);
  if (!r7Root || !path.isAbsolute(r7Root) || r7Root !== expectedRoot) failR7('root flag missing or nonliteral');
  assertNoSymlinkComponents(expectedRoot);
  if (realpathSync(expectedRoot) !== expectedRoot) failR7('root alias');
  if (expectedRoot === activeSourceRoot || expectedRoot.startsWith(activeSourceRoot + path.sep)) failR7('root inside active source');
  const uid = process.getuid();
  inspectPath(expectedRoot, 'directory', 0o700, uid);

  const home = path.join(expectedRoot, '.sanitized-home');
  const tmp = path.join(home, 'tmp');
  const bindingPath = path.join(expectedRoot, '.folego-r7-isolation-binding.json');
  const bindingStat = inspectPath(bindingPath, 'file', 0o600, uid);
  if (bindingStat.size > 4096) failR7('oversized binding');
  let binding;
  try { binding = JSON.parse(readFileSync(bindingPath, 'utf8')); } catch { failR7('invalid binding JSON'); }
  if (!binding || Array.isArray(binding) || typeof binding !== 'object' ||
      JSON.stringify(Object.keys(binding).sort()) !== JSON.stringify(['isolatedRoot', 'planVersion', 'schemaVersion', 'sourceRoot', 'tmpDir']) ||
      binding.schemaVersion !== 'R7' || binding.planVersion !== 'R7' ||
      binding.sourceRoot !== activeSourceRoot || binding.isolatedRoot !== expectedRoot || binding.tmpDir !== tmp) failR7('binding mismatch');

  const cache = path.join(home, 'npm-cache');
  const config = path.join(home, 'config');
  const xdgCache = path.join(home, 'cache');
  for (const directory of [home, cache, config, xdgCache, tmp]) inspectPath(directory, 'directory', 0o700, uid);
  const userconfig = path.join(home, 'npmrc');
  const globalconfig = path.join(home, 'global-npmrc');
  inspectPath(userconfig, 'file', 0o600, uid, true);
  inspectPath(globalconfig, 'file', 0o600, uid, true);
  return { HOME: home, TMPDIR: tmp, npm_config_cache: cache, FOLEGO_CANDIDATE_HOME: home,
    XDG_CONFIG_HOME: config, XDG_CACHE_HOME: xdgCache,
    npm_config_userconfig: userconfig, npm_config_globalconfig: globalconfig };
}

try {
  if (r7Flag !== undefined && r7Flag !== '1') failR7('invalid isolation flag');
  if (r7Root !== undefined && r7Flag !== '1') failR7('root flag without isolation flag');
  if (r7Flag === '1' && !hostedBuild) failR7('isolation flag on non-hosted command');
  const r7Environment = r7Flag === '1' ? isolatedBuildEnvironment() : null;
  withPatchLock(() => {
    verifyUnlocked();
    const allowed = ['PATH', 'TMPDIR', 'SYSTEMROOT', 'WINDIR'];
    const env = Object.fromEntries(allowed.filter(key => process.env[key]).map(key => [key, process.env[key]]));
    Object.assign(env, { FOLEGO_CANDIDATE_HOME: path.join(root, '.sanitized-home'), XDG_CONFIG_HOME: path.join(root, '.sanitized-home/config'), XDG_CACHE_HOME: path.join(root, '.sanitized-home/cache'), VITE_HOSTED_BUILD: '1', CI: '1', NO_COLOR: '1', npm_config_userconfig: path.join(root, '.sanitized-home/npmrc'), npm_config_globalconfig: path.join(root, '.sanitized-home/global-npmrc'), CLOUDFLARE_CF_FETCH_ENABLED: 'false', WRANGLER_SEND_METRICS: 'false' });
    if (r7Environment) Object.assign(env, r7Environment);
    // A child that ignores SIGTERM must not keep the patch lock past the timeout.
    const original = originals[command];
    const options = { cwd: root, detached: process.platform !== 'win32', stdio: 'inherit', env, timeout: command.startsWith('build') ? 180000 : 120000, killSignal: 'SIGKILL' };
    const result = Array.isArray(original)
      ? spawnSync(process.execPath, [...original, ...process.argv.slice(3)], options)
      : spawnSync(original, { ...options, shell: true });
    if (result.error) {
      if (result.error.code === 'ETIMEDOUT' && process.platform !== 'win32' && result.pid) {
        try { process.kill(-result.pid, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
      }
      throw result.error;
    }
    process.exitCode = result.status ?? 1;
  });
} catch (error) { console.error(error.message); process.exitCode = 1; }
