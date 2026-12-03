import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { test } from 'node:test';

const project = resolve(process.env.FOLEGO_DEPENDENCY_ROOT ?? fileURLToPath(new URL('../', import.meta.url)));
const baseline = process.env.FOLEGO_DEPENDENCY_BASELINE === '1';
const rootRequire = createRequire(join(project, 'package.json'));
const cleanEnv = { PATH: process.env.PATH, TMPDIR: tmpdir(), NO_COLOR: '1', ESBK_DISABLE_CACHE: '1' };

function child(source: string, timeout = 10_000) {
  return spawnSync(process.execPath, ['--max-old-space-size=96', '--experimental-import-meta-resolve', '--input-type=module', '-e', source], {
    cwd: project, env: cleanEnv, encoding: 'utf8', timeout, maxBuffer: 1024 * 1024, killSignal: 'SIGKILL',
  });
}
function passed(result: ReturnType<typeof child>) {
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.signal, null, result.stderr);
  assert.equal(result.status, 0, result.stderr + result.stdout);
}
const bootstrap = `
  import assert from 'node:assert/strict';
  import {createRequire,SourceMap} from 'node:module';
  import {readFileSync} from 'node:fs';
  import {dirname,join} from 'node:path';
  import {fileURLToPath,pathToFileURL} from 'node:url';
  const packageUrl=${JSON.stringify(pathToFileURL(join(project, 'package.json')).href)};
  const require=createRequire(packageUrl);
  globalThis.fetch=()=>{throw Error('Independent QA forbids network')};
  const satoriEsm=import.meta.resolve('satori',packageUrl);
  const satoriCjs=require.resolve('satori');
  const fflateEsm=import.meta.resolve('fflate',satoriEsm);
  const fflateCjs=createRequire(satoriCjs).resolve('fflate');
`;

test('independent consumers: conditional Satori/opentype and core-utils resolutions use exact scoped leaves', t => {
  const expected = baseline ? { fflate: '0.7.3', esbuild: '0.18.20' } : { fflate: '0.7.5', esbuild: '0.25.12' };
  const result = child(bootstrap + `
    function manifest(entry,name){
      let current=dirname(entry.startsWith('file:')?fileURLToPath(entry):entry);
      for(;;){try{const value=JSON.parse(readFileSync(join(current,'package.json'),'utf8'));if(value.name===name)return value}catch{}
        const parent=dirname(current);if(parent===current)throw Error('manifest missing '+name);current=parent;
      }
    }
    assert.match(satoriEsm,/index[.]js$/);assert.match(satoriCjs,/index[.]cjs$/);
    assert.match(fflateEsm,/[.]mjs$/);assert.match(fflateCjs,/[.]cjs$/);
    const opentype=import.meta.resolve('@shuding/opentype.js',satoriEsm);
    const descendant=createRequire(opentype).resolve('fflate');
    const core=require.resolve('@esbuild-kit/core-utils');
    const esbuild=createRequire(core)('esbuild');
    for(const entry of [fflateEsm,fflateCjs,descendant])assert.equal(manifest(entry,'fflate').version,${JSON.stringify(expected.fflate)});
    assert.equal(esbuild.version,${JSON.stringify(expected.esbuild)});
    const pkg=JSON.parse(readFileSync(fileURLToPath(packageUrl),'utf8'));
    assert.equal(pkg.overrides.miniflare.sharp,'0.35.5');
    console.log(JSON.stringify({mode:${JSON.stringify(baseline ? 'baseline-control' : 'candidate')},fflate:manifest(fflateEsm,'fflate').version,esbuild:esbuild.version,
      esm:fflateEsm.slice(fflateEsm.indexOf('node_modules/')),cjs:fflateCjs.slice(fflateCjs.indexOf('node_modules/')),opentype:descendant.slice(descendant.indexOf('node_modules/'))}));
  `);
  passed(result); t.diagnostic(result.stdout.trim());
  if (!baseline) {
    const manifest = JSON.parse(readFileSync(join(project, 'package.json'), 'utf8'));
    assert.deepEqual(manifest.overrides['satori@0.33.5'], { fflate: '0.7.5' });
    assert.deepEqual(manifest.overrides['@esbuild-kit/core-utils@3.3.2'], { esbuild: '0.25.12' });
  }
});

test('independent inflate oracle: ESM/CJS empty, one-byte, Unicode and repetitive payloads preserve exact guarded buffers', () => {
  const result = child(bootstrap + `
    const {deflateRawSync,inflateRawSync}=await import('node:zlib');
    const modules=[require(fflateCjs),await import(fflateEsm)];
    const inputs=[Buffer.alloc(0),Buffer.from([255]),Buffer.from('café 🍃 conta sintética'),Buffer.from('ABCD'.repeat(16384))];
    for(const module of modules)for(const input of inputs){
      const compressed=deflateRawSync(input);
      assert.deepEqual(inflateRawSync(compressed),input);
      assert.deepEqual(Buffer.from(module.inflateSync(compressed)),input);
      const guard=new Uint8Array(input.length+32).fill(0xa5),view=guard.subarray(16,16+input.length);
      const actual=module.inflateSync(compressed,view);
      assert.deepEqual(Buffer.from(actual),input);assert.deepEqual(Buffer.from(view),input);
      assert.deepEqual([...guard.subarray(0,16)],Array(16).fill(0xa5));
      assert.deepEqual([...guard.subarray(16+input.length)],Array(16).fill(0xa5));
    }
    console.log('ORACLE_AND_SENTINELS_VERIFIED');
  `); passed(result); assert.match(result.stdout, /ORACLE_AND_SENTINELS_VERIFIED/);
});

/** Stored ZIP assembled independently of fflate/zipSync; ZIP64 alters only central size + end records. */
function archive(malformed: boolean) {
  const name = Buffer.from('synthetic.bin'), data = Buffer.from([0, 255, 13, 10, 42]);
  let checksum = 0xffffffff;
  for (const byte of data) {
    checksum ^= byte;
    for (let bit = 0; bit < 8; bit++) checksum = (checksum >>> 1) ^ ((checksum & 1) ? 0xedb88320 : 0);
  }
  checksum = (checksum ^ 0xffffffff) >>> 0;
  const local = Buffer.alloc(30), central = Buffer.alloc(46), end = Buffer.alloc(22);
  local.writeUInt32LE(0x04034b50); local.writeUInt16LE(20, 4); local.writeUInt32LE(checksum, 14);
  local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(name.length, 26);
  central.writeUInt32LE(0x02014b50); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6);
  central.writeUInt32LE(checksum, 16); central.writeUInt32LE(malformed ? 0xffffffff : data.length, 20);
  central.writeUInt32LE(data.length, 24); central.writeUInt16LE(name.length, 28);
  const offset = local.length + name.length + data.length, directory = Buffer.concat([central, name]);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10);
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(malformed ? 0xffffffff : offset, 16);
  const prefix = Buffer.concat([local, name, data, directory]);
  if (!malformed) return Buffer.concat([prefix, end]);
  assert.equal(central.readUInt32LE(20), 0xffffffff); assert.equal(central.readUInt16LE(30), 0);
  const zip64 = Buffer.alloc(56), locator = Buffer.alloc(20);
  zip64.writeUInt32LE(0x06064b50); zip64.writeBigUInt64LE(44n, 4);
  zip64.writeUInt16LE(45, 12); zip64.writeUInt16LE(45, 14);
  zip64.writeBigUInt64LE(1n, 24); zip64.writeBigUInt64LE(1n, 32);
  zip64.writeBigUInt64LE(BigInt(directory.length), 40); zip64.writeBigUInt64LE(BigInt(offset), 48);
  locator.writeUInt32LE(0x07064b50); locator.writeBigUInt64LE(BigInt(prefix.length), 8); locator.writeUInt32LE(1, 16);
  return Buffer.concat([prefix, zip64, locator, end]);
}

for (const format of ['ESM', 'CJS']) test(`independent ZIP64 ${format}: manual positive archive then exact invalid-ZIP code or bounded vulnerable baseline`, t => {
  const result = child(bootstrap + `
    const module=${format === 'ESM' ? 'await import(fflateEsm)' : 'require(fflateCjs)'};
    const positive=Buffer.from(${JSON.stringify(archive(false).toString('base64'))},'base64');
    const malformed=Buffer.from(${JSON.stringify(archive(true).toString('base64'))},'base64');
    const output=module.unzipSync(positive);assert.deepEqual(Object.keys(output),['synthetic.bin']);
    assert.deepEqual([...output['synthetic.bin']],[0,255,13,10,42]);
    console.log('MANUAL_POSITIVE_VALIDATED');
    let caught;try{module.unzipSync(malformed)}catch(error){caught=error}
    assert.ok(caught instanceof Error);assert.equal(caught.code,13);assert.match(caught.message,/invalid zip data/i);
    console.log('ZIP64_CODE_13');
  `, 2500);
  assert.match(result.stdout, /MANUAL_POSITIVE_VALIDATED/);
  if (baseline) {
    assert.equal((result.error as NodeJS.ErrnoException | undefined)?.code, 'ETIMEDOUT');
    assert.equal(result.signal, 'SIGKILL'); assert.equal(result.status, null);
    assert.doesNotMatch(result.stdout, /ZIP64_CODE_13/);
    t.diagnostic('EXPECTED VULNERABLE BASELINE: child exceeded 2500ms and was killed; not a remediated PASS.');
  } else { passed(result); assert.match(result.stdout, /ZIP64_CODE_13/); }
});

test('independent core-utils sourcemap maps thrown sentinel to source and invalid TS returns no executable product', () => {
  const source = 'enum Base { Amount=17 }\nclass Amount { constructor(public cents:number){} }\nconst amount=new Amount(Base.Amount+25);\nexport function sentinel(){ throw new Error("INDEPENDENT_MAP_SENTINEL"); }\nexport const answer=amount.cents;';
  const result = child(bootstrap + `
    const core=require('@esbuild-kit/core-utils');
    const source=${JSON.stringify(source)};
    for(const extension of ['ts','cts','mts'])for(const asynchronous of [false,true]){
      const file='/synthetic/independent.'+extension;
      const result=asynchronous?await core.transform(source,file):core.transformSync(source,file);
      const map=JSON.parse(result.map);assert.equal(map.version,3);assert.ok(map.mappings.length>0);
      // Core-utils baseline and candidate both normalize async cts/mts sources to ts.
      const expectedExtension=asynchronous?'ts':extension;
      assert.deepEqual(map.sources,['/synthetic/independent.'+expectedExtension]);
      assert.deepEqual(map.sourcesContent,[source]);
      const offset=result.code.indexOf('INDEPENDENT_MAP_SENTINEL');assert.ok(offset>=0);
      const prefix=result.code.slice(0,offset).split('\\n');
      const location=new SourceMap(map).findEntry(prefix.length-1,prefix.at(-1).length);
      assert.equal(location.originalLine,3);assert.equal(location.originalSource,'/synthetic/independent.'+expectedExtension);
      let product;
      if(asynchronous)product=await import('data:text/javascript;base64,'+Buffer.from(result.code).toString('base64'));
      else{const vm=await import('node:vm');const module={exports:{}};vm.runInNewContext(result.code,{module,exports:module.exports});product=module.exports}
      assert.equal(product.answer,42);assert.throws(()=>product.sentinel(),/INDEPENDENT_MAP_SENTINEL/);
    }
    const vm=await import('node:vm');
    for(const extension of ['ts','cts','mts']){
      const file='/synthetic/meta.'+extension;
      const result=core.transformSync('export const source=import.meta.url;',file);
      const module={exports:{}};vm.runInNewContext(result.code,{module,exports:module.exports});
      if(extension==='cts'){
        assert.equal(module.exports.source,undefined);
        assert.ok(result.warnings.some(warning=>warning.id==='empty-import-meta'));
      }else assert.equal(module.exports.source,pathToFileURL(file).href);
    }
    assert.throws(()=>core.transformSync('export const value: = ;','/synthetic/bad.cts'),error=>/Transform failed|Unexpected|Expected/.test(error.message));
    await assert.rejects(core.transform('export const value: = ;','/synthetic/bad.mts'),error=>/Transform failed|Unexpected|Expected/.test(error.message));
    console.log('MAP_EXECUTION_AND_NEGATIVES_VERIFIED');
  `); passed(result); assert.match(result.stdout, /MAP_EXECUTION_AND_NEGATIVES_VERIFIED/);
});

test('independent loader negative control: native strip-types rejects enum that installed loader executes', () => {
  const fixture = mkdtempSync(join(tmpdir(), 'folego-qa-native-control-'));
  try {
    writeFileSync(join(fixture, 'package.json'), '{"type":"module"}');
    writeFileSync(join(fixture, 'main.ts'), 'enum Amount { Cents=42 }; if(Amount.Cents!==42)throw Error("wrong");console.log("ENUM_EXECUTED")');
    const negative = spawnSync(process.execPath, ['--experimental-strip-types', join(fixture, 'main.ts')], { cwd: fixture, env: cleanEnv, encoding: 'utf8', timeout: 5000 });
    assert.equal(negative.error, undefined); assert.notEqual(negative.status, 0);
    assert.match(negative.stderr, /ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX/); assert.doesNotMatch(negative.stdout, /ENUM_EXECUTED/);
    const loader = rootRequire.resolve('@esbuild-kit/esm-loader');
    const positive = spawnSync(process.execPath, ['--no-experimental-strip-types', '--loader', pathToFileURL(loader).href, join(fixture, 'main.ts')], {
      cwd: fixture, env: cleanEnv, encoding: 'utf8', timeout: 10_000, maxBuffer: 1024 * 1024,
    });
    passed(positive); assert.match(positive.stdout, /ENUM_EXECUTED/);
  } finally { rmSync(fixture, { recursive: true, force: true }); }
});
