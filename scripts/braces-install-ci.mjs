import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { mkdirSync } from 'node:fs';
import { root, withPatchLock, applyUnlocked } from './braces-patch.mjs';
if (!process.env.npm_execpath) throw new Error('Use npm run install:ci');
const npm = process.env.npm_execpath;
const home = path.join(root, '.sanitized-home');
mkdirSync(home, { recursive: true });
const env = { PATH: process.env.PATH, FOLEGO_CANDIDATE_HOME: home, CI: '1', NO_COLOR: '1', VITE_HOSTED_BUILD: '1', npm_config_userconfig: path.join(home, 'npmrc'), npm_config_globalconfig: path.join(home, 'global-npmrc') };
if (process.env.TMPDIR) env.TMPDIR = process.env.TMPDIR;
// A cache path may be explicitly supplied for offline installation; no provider
// or user execution profile is inherited and no install lifecycle script runs.
if (process.env.FOLEGO_OFFLINE_NPM_CACHE) env.npm_config_cache = process.env.FOLEGO_OFFLINE_NPM_CACHE;
try {
  withPatchLock(() => {
    const result = spawnSync(process.execPath, [npm, 'ci', '--offline', '--ignore-scripts', '--workspaces=false', '--include=dev', '--include=optional', '--no-audit', '--no-fund'], { cwd: root, env, detached: process.platform !== 'win32', stdio: 'inherit', timeout: 120000, killSignal: 'SIGKILL' });
    if (result.error) {
      if (result.error.code === 'ETIMEDOUT' && process.platform !== 'win32' && result.pid) {
        try { process.kill(-result.pid, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
      }
      throw result.error;
    }
    if (result.status !== 0) { process.exitCode = result.status ?? 1; return; }
    console.log(JSON.stringify(applyUnlocked(), null, 2));
  });
} catch (error) { console.error(error.message); process.exitCode = 1; }
