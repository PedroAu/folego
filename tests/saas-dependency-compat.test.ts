import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { deflateRawSync } from 'node:zlib';
import { test } from 'node:test';

const project = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(new URL('../package.json', import.meta.url));
const satoriRequire = createRequire(require.resolve('satori'));

function child(source: string, timeout = 10_000) {
  return spawnSync(process.execPath, ['--max-old-space-size=128', '--input-type=module', '-e', source], {
    cwd: project, encoding: 'utf8', timeout, maxBuffer: 1024 * 1024,
    env: { PATH: process.env.PATH, TMPDIR: tmpdir(), NO_COLOR: '1', ESBK_DISABLE_CACHE: '1' },
  });
}

test('dependency compatibility: consumers resolve the scoped patched versions', () => {
  const fflatePath = satoriRequire.resolve('fflate');
  const coreRequire = createRequire(require.resolve('@esbuild-kit/core-utils'));
  const esbuild = coreRequire('esbuild') as { version: string };
  const fflateManifest = JSON.parse(readFileSync(join(dirname(dirname(fflatePath)), 'package.json'), 'utf8')) as { version: string };
  assert.equal(fflateManifest.version, '0.7.5');
  assert.equal(esbuild.version, '0.25.12');
});

test('dependency compatibility: Satori fflate CJS/ESM inflate with and without an output buffer', async () => {
  type Inflate = { inflateSync: (data: Uint8Array, out?: Uint8Array) => Uint8Array };
  const fflateRoot = dirname(dirname(satoriRequire.resolve('fflate')));
  const esm = await import(pathToFileURL(join(fflateRoot, 'esm/index.mjs')).href) as Inflate;
  for (const fflate of [satoriRequire('fflate') as Inflate, esm]) {
    for (const original of [Buffer.alloc(0), Buffer.from('x'), Buffer.from('café / conta fixture. '.repeat(128)), Uint8Array.from([0, 255, 13, 10])]) {
      const compressed = deflateRawSync(original);
      const output = new Uint8Array(original.byteLength);
      assert.deepEqual(Buffer.from(fflate.inflateSync(compressed, output)), Buffer.from(original));
      assert.deepEqual(Buffer.from(output), Buffer.from(original));
      assert.deepEqual(Buffer.from(fflate.inflateSync(compressed)), Buffer.from(original));
    }
  }
});

test('dependency compatibility: Satori fflate CJS/ESM ZIP roundtrip preserves binary and UTF-8 files', async () => {
  type Zip = {
    zipSync: (files: Record<string, Uint8Array>) => Uint8Array;
    unzipSync: (data: Uint8Array) => Record<string, Uint8Array>;
  };
  const fflateRoot = dirname(dirname(satoriRequire.resolve('fflate')));
  const esm = await import(pathToFileURL(join(fflateRoot, 'esm/index.mjs')).href) as Zip;
  const files = { 'conta-fixture.json': Buffer.from('{"synthetic":true,"description":"café"}'), 'binary.bin': Uint8Array.from([0, 255, 13, 10]) };
  for (const fflate of [satoriRequire('fflate') as Zip, esm]) {
    const result = fflate.unzipSync(fflate.zipSync(files));
    assert.deepEqual(Object.keys(result).sort(), Object.keys(files).sort());
    for (const [name, value] of Object.entries(files)) assert.deepEqual(Buffer.from(result[name]), Buffer.from(value));
  }
});

test('dependency security: malformed ZIP64 missing extra field fails within bounded child', () => {
  const fflateEntry = satoriRequire.resolve('fflate');
  const result = child(`
    import assert from 'node:assert/strict';
    import { createRequire } from 'node:module';
    const require = createRequire(import.meta.url);
    const { zipSync, unzipSync } = require(${JSON.stringify(fflateEntry)});
    const regular = Buffer.from(zipSync({ 'x': Uint8Array.of(1, 2, 3) }));
    assert.deepEqual(Buffer.from(unzipSync(regular).x), Buffer.from([1, 2, 3]));
    const end = regular.length - 22;
    const central = regular.readUInt32LE(end + 16);
    const prefix = Buffer.from(regular.subarray(0, end));
    prefix.writeUInt32LE(0xffffffff, central + 20);
    const record = Buffer.alloc(56);
    record.writeUInt32LE(0x06064b50, 0); record.writeBigUInt64LE(44n, 4);
    record.writeUInt16LE(45, 12); record.writeUInt16LE(45, 14);
    record.writeBigUInt64LE(1n, 24); record.writeBigUInt64LE(1n, 32);
    record.writeBigUInt64LE(BigInt(end - central), 40); record.writeBigUInt64LE(BigInt(central), 48);
    const locator = Buffer.alloc(20);
    locator.writeUInt32LE(0x07064b50, 0); locator.writeBigUInt64LE(BigInt(end), 8); locator.writeUInt32LE(1, 16);
    const footer = Buffer.from(regular.subarray(end)); footer.writeUInt32LE(0xffffffff, 16);
    const malformed = Buffer.concat([prefix, record, locator, footer]);
    assert.throws(() => unzipSync(malformed), error => error.code === 13 && /invalid zip data/i.test(error.message));
    console.log('ZIP64_REJECTED');
  `, 3000);
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.signal, null, result.stderr);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /ZIP64_REJECTED/);
});

test('dependency compatibility: core-utils transforms ESM and CJS with executable TS and sourcemaps', () => {
  const coreEntry = require.resolve('@esbuild-kit/core-utils');
  const result = child(`
    import assert from 'node:assert/strict';
    import { createRequire, SourceMap } from 'node:module';
    import vm from 'node:vm';
    const require = createRequire(import.meta.url);
    const { transformSync, transform } = require(${JSON.stringify(coreEntry)});
    const source = 'enum Value { First = 17 }; class Holder { constructor(public amount: number) {} }; export const answer: number = new Holder(Value.First + 25).amount;';
    const file = '/synthetic/fixture.ts';
    const sync = transformSync(source, file);
    const module = { exports: {} }; vm.runInNewContext(sync.code, { module, exports: module.exports });
    assert.equal(module.exports.answer, 42);
    const checkMap = result => {
      const map = JSON.parse(result.map); assert.equal(map.version, 3);
      assert.ok(map.sources.some(source => source.endsWith('fixture.ts'))); assert.ok(map.mappings.length > 0);
      const parsed = new SourceMap(map);
      assert.ok(result.code.split(String.fromCharCode(10)).some((line, lineIndex) => [...line].some((_, column) => {
        const entry = parsed.findEntry(lineIndex, column);
        return entry.originalSource?.endsWith('fixture.ts') && entry.originalLine >= 0;
      })), 'source map must map actual generated code to the TS fixture');
    };
    checkMap(sync);
    const asyncResult = await transform(source, file);
    const imported = await import('data:text/javascript;base64,' + Buffer.from(asyncResult.code).toString('base64'));
    assert.equal(imported.answer, 42);
    checkMap(asyncResult);
    const meta = transformSync('export const source = import.meta.url;', '/synthetic/meta.ts');
    const metaModule = { exports: {} }; vm.runInNewContext(meta.code, { module: metaModule, exports: metaModule.exports });
    assert.equal(metaModule.exports.source, 'file:///synthetic/meta.ts');
    const cts = transformSync('export const source = import.meta.url;', '/synthetic/meta.cts');
    const ctsModule = { exports: {} }; vm.runInNewContext(cts.code, { module: ctsModule, exports: ctsModule.exports });
    assert.equal(ctsModule.exports.source, undefined);
    assert.ok(cts.warnings.some(warning => warning.id === 'empty-import-meta'));
    for (const extension of ['cts', 'mts']) {
      const transformed = await transform('export const value: number = 42;', '/synthetic/test.' + extension);
      const loaded = await import('data:text/javascript;base64,' + Buffer.from(transformed.code).toString('base64'));
      assert.equal(loaded.value, 42);
    }
    assert.throws(() => transformSync('export const broken: = ;', '/synthetic/broken.ts'), /Transform failed/);
    await assert.rejects(transform('export const broken: = ;', '/synthetic/broken.ts'), /Transform failed/);
    console.log('TRANSFORMS_EXECUTED');
  `);
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /TRANSFORMS_EXECUTED/);
});

test('dependency compatibility: actual esm-loader executes TypeScript enum and runtime import', () => {
  const fixture = mkdtempSync(join(tmpdir(), 'folego-loader-fixture-'));
  try {
    writeFileSync(join(fixture, 'package.json'), '{"type":"module"}');
    writeFileSync(join(fixture, 'dependency.ts'), 'export enum Value { First = 17 }');
    writeFileSync(join(fixture, 'dynamic.mts'), 'export const increment: number = 25;');
    writeFileSync(join(fixture, 'main.ts'), "import { Value } from './dependency.ts'; const dynamic = await import('./dynamic.mts'); const value: number = Value.First + dynamic.increment; if (value !== 42 || !import.meta.url.endsWith('/main.ts')) throw Error('wrong runtime'); console.log('LOADER_EXECUTED');");
    const result = spawnSync(process.execPath, ['--no-experimental-strip-types', '--loader', pathToFileURL(require.resolve('@esbuild-kit/esm-loader')).href, join(fixture, 'main.ts')], {
      cwd: fixture, encoding: 'utf8', timeout: 10_000, maxBuffer: 1024 * 1024,
      env: { PATH: process.env.PATH, TMPDIR: tmpdir(), NO_COLOR: '1', ESBK_DISABLE_CACHE: '1' },
    });
    assert.equal(result.error, undefined, result.error?.message);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /LOADER_EXECUTED/);
    const negative = spawnSync(process.execPath, [join(fixture, 'main.ts')], {
      cwd: fixture, encoding: 'utf8', timeout: 10_000, maxBuffer: 1024 * 1024,
      env: { PATH: process.env.PATH, TMPDIR: tmpdir(), NO_COLOR: '1' },
    });
    assert.equal(negative.error, undefined, negative.error?.message);
    assert.notEqual(negative.status, 0);
    assert.match(negative.stderr, /ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX/);
  } finally { rmSync(fixture, { recursive: true, force: true }); }
});

test('dependency compatibility: Drizzle CLI generates synthetic SQLite SQL and repeat is stable', () => {
  const fixture = mkdtempSync(join(project, '.dependency-drizzle-fixture-'));
  try {
    writeFileSync(join(fixture, 'package.json'), '{"type":"module"}');
    writeFileSync(join(fixture, 'schema.ts'), "import { sqliteTable, text, integer, index, check } from 'drizzle-orm/sqlite-core'; import { sql } from 'drizzle-orm'; enum Flag { Active = 1 }; export const accounts = sqliteTable('dependency_accounts', { id: text('id').primaryKey() }); export const fixtures = sqliteTable('dependency_fixtures', { id: text('id').primaryKey(), accountId: text('account_id').notNull().references(() => accounts.id), active: integer('active').notNull().default(Flag.Active) }, table => [index('fixture_account_idx').on(table.accountId), check('fixture_active_check', sql`${table.active} IN (0, 1)`)]);");
    writeFileSync(join(fixture, 'drizzle.config.ts'), "import { defineConfig } from 'drizzle-kit'; enum Dialect { Local = 'sqlite' }; export default defineConfig({ dialect: Dialect.Local, schema: './schema.ts', out: './generated' });");
    const kitBin = join(dirname(require.resolve('drizzle-kit')), 'bin.cjs');
    const run = () => spawnSync(process.execPath, [kitBin, 'generate', '--config', './drizzle.config.ts'], {
      cwd: fixture, encoding: 'utf8', timeout: 20_000, maxBuffer: 1024 * 1024,
      env: { PATH: process.env.PATH, TMPDIR: tmpdir(), NO_COLOR: '1' },
    });
    const first = run();
    assert.equal(first.error, undefined, first.error?.message);
    assert.equal(first.status, 0, first.stderr + first.stdout);
    const sqlFiles = readdirSync(join(fixture, 'generated')).filter((name) => name.endsWith('.sql'));
    assert.equal(sqlFiles.length, 1);
    const sql = readFileSync(join(fixture, 'generated', sqlFiles[0]), 'utf8');
    assert.match(sql, /CREATE TABLE `dependency_fixtures`/);
    assert.match(sql, /`active` integer DEFAULT 1 NOT NULL/);
    assert.match(sql, /FOREIGN KEY \(`account_id`\) REFERENCES `dependency_accounts`\(`id`\)/);
    assert.match(sql, /CREATE INDEX `fixture_account_idx`/);
    assert.match(sql, /CONSTRAINT "fixture_active_check" CHECK/);
    const journal = JSON.parse(readFileSync(join(fixture, 'generated/meta/_journal.json'), 'utf8')) as { entries: unknown[] };
    assert.equal(journal.entries.length, 1);
    const second = run();
    assert.equal(second.error, undefined, second.error?.message);
    assert.equal(second.status, 0, second.stderr + second.stdout);
    assert.match(second.stdout, /No schema changes/);
    assert.deepEqual(readdirSync(join(fixture, 'generated')).filter((name) => name.endsWith('.sql')), sqlFiles);
  } finally { rmSync(fixture, { recursive: true, force: true }); }
});

test('dependency compatibility: Satori renders matching text from local TTF and compressed WOFF without network', () => {
  const fontPath = join(dirname(require.resolve('@vercel/og')), 'Geist-Regular.ttf');
  const result = child(`
    import assert from 'node:assert/strict';
    import { readFileSync } from 'node:fs';
    import { deflateSync } from 'node:zlib';
    const satori = (await import('satori')).default;
    globalThis.fetch = () => { throw Error('Network forbidden in dependency fixture'); };
    const font = readFileSync(${JSON.stringify(fontPath)});
    const render = data => satori({ type: 'div', props: { style: { display: 'flex', color: '#123456', fontFamily: 'Fixture' }, children: 'Synthetic 42' } }, {
      width: 320, height: 80, fonts: [{ name: 'Fixture', data, weight: 400, style: 'normal' }],
    });
    const svg = await render(font);
    assert.match(svg, /<svg/); assert.match(svg, /<path/); assert.match(svg, /#123456/);
    const count = font.readUInt16BE(4); const tables = []; let offset = 44 + 20 * count; let compressedCount = 0;
    for (let i = 0; i < count; i++) {
      const base = 12 + 16 * i; const length = font.readUInt32BE(base + 12);
      const raw = font.subarray(font.readUInt32BE(base + 8), font.readUInt32BE(base + 8) + length);
      const compressed = deflateSync(raw); const data = compressed.length < raw.length ? compressed : raw;
      if (data.length < raw.length) compressedCount++;
      tables.push({ tag: font.readUInt32BE(base), checksum: font.readUInt32BE(base + 4), rawLength: raw.length, offset, data });
      offset += (data.length + 3) & ~3;
    }
    const woff = Buffer.alloc(offset); woff.writeUInt32BE(0x774f4646, 0); woff.writeUInt32BE(font.readUInt32BE(0), 4);
    woff.writeUInt32BE(offset, 8); woff.writeUInt16BE(count, 12); woff.writeUInt32BE(font.length, 16); woff.writeUInt16BE(1, 20);
    tables.forEach((table, i) => { const base = 44 + i * 20; woff.writeUInt32BE(table.tag, base); woff.writeUInt32BE(table.offset, base + 4); woff.writeUInt32BE(table.data.length, base + 8); woff.writeUInt32BE(table.rawLength, base + 12); woff.writeUInt32BE(table.checksum, base + 16); table.data.copy(woff, table.offset); });
    assert.ok(compressedCount > 0); assert.equal(await render(woff), svg);
    console.log('SATORI_TTF_AND_COMPRESSED_WOFF_RENDERED');
  `, 20_000);
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /SATORI_TTF_AND_COMPRESSED_WOFF_RENDERED/);
});
