import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const sourceRoot = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const entrySource = path.join(sourceRoot, 'scripts/braces-entry.mjs');
const commands = ['build', 'build:hosted', 'dev', 'start', 'lint', 'typecheck', 'test', 'build:local', 'dev:local'];

function fixture() {
  const root = mkdtempSync(path.join(realpathSync(tmpdir()), 'folego-r7-test-'));
  const scripts = path.join(root, 'scripts');
  const vendor = path.join(root, 'patches/braces-depth-v2');
  mkdirSync(scripts, { mode: 0o700 });
  mkdirSync(vendor, { recursive: true, mode: 0o700 });
  cpSync(entrySource, path.join(scripts, 'braces-entry.mjs'));
  writeFileSync(path.join(scripts, 'braces-patch.mjs'),
    "import { fileURLToPath } from 'node:url';\nexport const root = fileURLToPath(new URL('../', import.meta.url));\nexport const verifyUnlocked = () => {};\nexport const withPatchLock = action => action();\n");
  writeFileSync(path.join(vendor, 'entrypoints.json'), JSON.stringify(Object.fromEntries(commands.map(name => [name, 'node child.mjs']))));
  writeFileSync(path.join(root, 'child.mjs'),
    "console.log(JSON.stringify(Object.fromEntries(['HOME','TMPDIR','npm_config_cache','NPM_CONFIG_CACHE','FOLEGO_CANDIDATE_HOME','XDG_CONFIG_HOME','XDG_CACHE_HOME','npm_config_userconfig','npm_config_globalconfig','NODE_OPTIONS','HTTP_PROXY','FOLEGO_R7_ISOLATED_BUILD','FOLEGO_R7_ISOLATED_ROOT'].map(key => [key, process.env[key] ?? null]))));\n");

  const home = path.join(root, '.sanitized-home');
  for (const directory of [home, ...['npm-cache', 'config', 'cache', 'tmp'].map(name => path.join(home, name))]) mkdirSync(directory, { mode: 0o700 });
  for (const name of ['npmrc', 'global-npmrc']) writeFileSync(path.join(home, name), '', { mode: 0o600 });
  const bindingPath = path.join(root, '.folego-r7-isolation-binding.json');
  const binding = { schemaVersion: 'R7', planVersion: 'R7', sourceRoot, isolatedRoot: root, tmpDir: path.join(home, 'tmp') };
  writeFileSync(bindingPath, JSON.stringify(binding), { mode: 0o600 });

  const run = (command, extraEnv = {}, scriptRoot = root) => spawnSync(process.execPath,
    [path.join(scriptRoot, 'scripts/braces-entry.mjs'), command], {
      cwd: root, encoding: 'utf8', timeout: 5000,
      env: { PATH: process.env.PATH ?? path.dirname(process.execPath), HOME: '/nonprivate-home',
        npm_config_cache: '/nonprivate-cache', NPM_CONFIG_CACHE: '/nonprivate-uppercase-cache',
        HTTP_PROXY: 'http://untrusted.invalid', NODE_OPTIONS: '--no-warnings',
        FOLEGO_R7_ISOLATED_BUILD: '1', FOLEGO_R7_ISOLATED_ROOT: root, ...extraEnv }
    });
  return { root, home, bindingPath, binding, run, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

function rejected(result, message) {
  assert.equal(result.status, 1, JSON.stringify(result));
  assert.equal(result.stdout, '', 'guard must reject before the synthetic child runs');
  assert.match(result.stderr, /R7_ISOLATED_BUILD_REJECTED/);
  if (message) assert.match(result.stderr, message);
}

test('R7 hosted build keys pass only private HOME, cache and configs to a synthetic child', () => {
  const f = fixture();
  try {
    for (const command of ['build', 'build:hosted']) {
      const result = f.run(command);
      assert.equal(result.status, 0, JSON.stringify(result));
      const env = JSON.parse(result.stdout);
      assert.deepEqual(env, {
        HOME: f.home, TMPDIR: path.join(f.home, 'tmp'), npm_config_cache: path.join(f.home, 'npm-cache'),
        NPM_CONFIG_CACHE: null, FOLEGO_CANDIDATE_HOME: f.home,
        XDG_CONFIG_HOME: path.join(f.home, 'config'), XDG_CACHE_HOME: path.join(f.home, 'cache'),
        npm_config_userconfig: path.join(f.home, 'npmrc'), npm_config_globalconfig: path.join(f.home, 'global-npmrc'),
        NODE_OPTIONS: null, HTTP_PROXY: null, FOLEGO_R7_ISOLATED_BUILD: null, FOLEGO_R7_ISOLATED_ROOT: null
      });
    }
  } finally { f.cleanup(); }
});

test('R7 flag is rejected for every other guarded command', () => {
  const f = fixture();
  try {
    for (const command of commands.filter(name => !['build', 'build:hosted'].includes(name))) rejected(f.run(command), /non-hosted command/);
  } finally { f.cleanup(); }
});

test('legacy unflagged commands keep the existing child environment', () => {
  const f = fixture();
  try {
    for (const command of ['build', 'build:hosted', 'dev', 'start', 'lint', 'typecheck', 'test', 'build:local', 'dev:local']) {
      const result = f.run(command, { FOLEGO_R7_ISOLATED_BUILD: undefined, FOLEGO_R7_ISOLATED_ROOT: undefined });
      assert.equal(result.status, 0, JSON.stringify(result));
      const env = JSON.parse(result.stdout);
      assert.equal(env.HOME, null);
      assert.equal(env.npm_config_cache, null);
      assert.equal(env.FOLEGO_CANDIDATE_HOME, f.home);
      assert.equal(env.NODE_OPTIONS, null);
      assert.equal(env.HTTP_PROXY, null);
    }
  } finally { f.cleanup(); }
});

test('R7 rejects missing, invalid, aliased and symlinked root flags', () => {
  const f = fixture();
  try {
    rejected(f.run('build', { FOLEGO_R7_ISOLATED_ROOT: undefined }), /root flag/);
    rejected(f.run('build', { FOLEGO_R7_ISOLATED_BUILD: '0' }), /invalid isolation flag/);
    rejected(f.run('build', { FOLEGO_R7_ISOLATED_BUILD: undefined }), /root flag without isolation flag/);
    rejected(f.run('build', { FOLEGO_R7_ISOLATED_ROOT: `${f.root}/` }), /root flag/);
    rejected(f.run('build', { FOLEGO_R7_ISOLATED_ROOT: `${f.root}/../${path.basename(f.root)}` }), /root flag/);
    const alias = `${f.root}-alias`;
    symlinkSync(f.root, alias);
    try {
      rejected(f.run('build', { FOLEGO_R7_ISOLATED_ROOT: alias }), /root flag/);
      writeFileSync(path.join(f.root, 'scripts/braces-patch.mjs'),
        "import path from 'node:path';\nexport const root = process.env.TEST_ROOT_ALIAS + path.sep;\nexport const verifyUnlocked = () => {};\nexport const withPatchLock = action => action();\n");
      rejected(f.run('build', { FOLEGO_R7_ISOLATED_ROOT: alias, TEST_ROOT_ALIAS: alias }), /aliased path component/);
    }
    finally { rmSync(alias); }
  } finally { f.cleanup(); }
});

test('R7 rejects mismatched or unsafe binding without changing it', () => {
  const f = fixture();
  try {
    chmodSync(f.bindingPath, 0o644);
    rejected(f.run('build'), /wrong mode/);
    assert.equal(readFileSync(f.bindingPath, 'utf8'), JSON.stringify(f.binding));
    chmodSync(f.bindingPath, 0o600);
    writeFileSync(f.bindingPath, JSON.stringify({ ...f.binding, isolatedRoot: '/elsewhere' }));
    rejected(f.run('build'), /binding mismatch/);
    rmSync(f.bindingPath);
    rejected(f.run('build'), /missing file/);
    symlinkSync(path.join(f.home, 'npmrc'), f.bindingPath);
    rejected(f.run('build'), /invalid file/);
  } finally { f.cleanup(); }
});

test('R7 rejects absent, aliased, wrongly owned or permissive private directories', () => {
  for (const mutate of [
    f => chmodSync(f.root, 0o755),
    f => rmSync(path.join(f.home, 'npm-cache'), { recursive: true }),
    f => chmodSync(path.join(f.home, 'config'), 0o755),
    f => { rmSync(path.join(f.home, 'cache'), { recursive: true }); symlinkSync(path.join(f.home, 'config'), path.join(f.home, 'cache')); },
    f => writeFileSync(path.join(f.root, 'scripts/braces-patch.mjs'),
      "import { fileURLToPath } from 'node:url';\nexport const root = fileURLToPath(new URL('../', import.meta.url));\nprocess.getuid = () => 999999;\nexport const verifyUnlocked = () => {};\nexport const withPatchLock = action => action();\n")
  ]) {
    const f = fixture();
    try {
      mutate(f);
      rejected(f.run('build'));
    } finally { f.cleanup(); }
  }
});

test('R7 rejects nonempty, symlinked or permissive npm configs', () => {
  for (const mutate of [
    f => rmSync(path.join(f.home, 'global-npmrc')),
    f => writeFileSync(path.join(f.home, 'npmrc'), 'unexpected=true'),
    f => chmodSync(path.join(f.home, 'global-npmrc'), 0o644),
    f => { rmSync(path.join(f.home, 'npmrc')); symlinkSync(path.join(f.home, 'global-npmrc'), path.join(f.home, 'npmrc')); }
  ]) {
    const f = fixture();
    try {
      mutate(f);
      rejected(f.run('build'));
    } finally { f.cleanup(); }
  }
});
