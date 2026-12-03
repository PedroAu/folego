import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cp, lstat, mkdir, mkdtemp, readFile, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const packageRoot = fileURLToPath(new URL('../', import.meta.url));
const directoryLink = process.platform === 'win32' ? 'junction' : 'dir';

/** Exercise the executable in an isolated copy; never redirect the shared checkout's fixture directory. */
async function fixture(t: test.TestContext) {
  const temporary = await mkdtemp(join(tmpdir(), 'saas-cli-paths-'));
  t.after(() => rm(temporary, { recursive: true, force: true }));
  const project = join(temporary, 'package');
  await mkdir(project);
  for (const folder of ['src', 'server', 'drizzle']) await cp(resolve(packageRoot, folder), join(project, folder), { recursive: true });
  await writeFile(join(project, 'package.json'), JSON.stringify({ type: 'module' }));
  await symlink(resolve(packageRoot, 'node_modules'), join(project, 'node_modules'), directoryLink);
  const fixtures = join(project, '.tmp', 'saas-01-fixtures');
  await mkdir(join(project, '.tmp'));
  function cli(checkout = project, command = 'provision', name = 'path-test.sqlite') {
    // Preserving the main module path makes import.meta.url retain the alias: the original failure.
    const result = spawnSync(process.execPath, ['--preserve-symlinks-main', join(checkout, 'src', 'saas-cli.ts'), command,
      '--synthetic', '--fixture', name, '--identity', 'fixture-path-test'], { encoding: 'utf8' });
    assert.equal(result.signal, null, result.stderr);
    assert.notEqual(result.stdout.trim(), '', result.stderr);
    return { status: result.status, output: JSON.parse(result.stdout) as { accountId?: string; error?: { code: string } } };
  }
  return { temporary, project, fixtures, cli };
}

test('CLI provisions and reopens an existing fixture through a legitimate symlinked checkout ancestor', async t => {
  const f = await fixture(t);
  const alias = join(f.temporary, 'checkout-alias');
  await symlink(f.project, alias, directoryLink);
  const provision = f.cli(alias);
  assert.equal(provision.status, 0, JSON.stringify(provision.output));
  assert.equal((await lstat(join(f.fixtures, 'path-test.sqlite'))).isSymbolicLink(), false);
  const inspection = f.cli(alias, 'inspect');
  assert.equal(inspection.status, 0, JSON.stringify(inspection.output));
  assert.equal(inspection.output.accountId, provision.output.accountId);
  assert.equal(await realpath(join(alias, '.tmp', 'saas-01-fixtures')), resolve(await realpath(join(f.project, '.tmp')), 'saas-01-fixtures'));
});

test('CLI refuses a symlink replacing the fixture directory without creating an escaping database', async t => {
  const f = await fixture(t);
  const outside = join(f.temporary, 'outside');
  await mkdir(outside);
  await symlink(outside, f.fixtures, directoryLink);
  const result = f.cli();
  assert.equal(result.status, 3); assert.equal(result.output.error?.code, 'CLI_PATH_INVALID');
  await assert.rejects(stat(join(outside, 'path-test.sqlite')), { code: 'ENOENT' });
});

test('CLI refuses an existing fixture file symlink and leaves the external target unchanged', async t => {
  const f = await fixture(t);
  await mkdir(f.fixtures);
  const target = join(f.temporary, 'outside.sqlite');
  const original = 'EXTERNAL_DATABASE_MUST_NOT_BE_OPENED';
  await writeFile(target, original);
  await symlink(target, join(f.fixtures, 'path-test.sqlite'), 'file');
  const result = f.cli();
  assert.equal(result.status, 3); assert.equal(result.output.error?.code, 'CLI_PATH_INVALID');
  assert.equal(await readFile(target, 'utf8'), original);
});

test('CLI refuses a dangling fixture file symlink before it can create an external database', async t => {
  const f = await fixture(t);
  await mkdir(f.fixtures);
  const target = join(f.temporary, 'missing-outside.sqlite');
  await symlink(target, join(f.fixtures, 'path-test.sqlite'), 'file');
  const result = f.cli();
  assert.equal(result.status, 3); assert.equal(result.output.error?.code, 'CLI_PATH_INVALID');
  await assert.rejects(stat(target), { code: 'ENOENT' });
});

test('CLI refuses path traversal before opening a database', async t => {
  const f = await fixture(t);
  const result = f.cli(f.project, 'provision', '../escape.sqlite');
  assert.equal(result.status, 2); assert.equal(result.output.error?.code, 'CLI_ARGUMENT_INVALID');
  await assert.rejects(stat(join(f.project, '.tmp', 'escape.sqlite')), { code: 'ENOENT' });
});
