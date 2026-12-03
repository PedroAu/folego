import assert from 'node:assert/strict';
import {readFile,writeFile,open,mkdir,readdir,lstat,realpath} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join,resolve,relative,sep} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

export const PACKAGE=fileURLToPath(new URL('../../../',import.meta.url));
export const BASE=join(PACKAGE,'qa/saas-01-h6-companion-checkpoint');
export const DESIGN='03a255fea13671925b6b3e87516da8ac8f2608accc52430e8d20b7f42b094ae3';
export const PLAN='dffe17dd44076a40d4d3b9476d24544eb85909b88d23efe333e9101b7ac16165';
export const DATA='44c7101bb301ed66d2105c9e621c8c8e714126ff3648127a4f1aa8ae50cc2cfd';
export const ENTRY='tests/helpers/saas-hosted-h6-companion.worker.ts';
export const OPTIONS=Object.freeze({bundle:true,format:'esm',platform:'neutral',target:'es2023',external:['cloudflare:workers','node:crypto'],minify:false,sourcemap:false,metafile:true,write:false,logLevel:'silent',treeShaking:true});
export const sha=value=>createHash('sha256').update(value).digest('hex');
export async function persist(path,value){const handle=await open(path,'wx',0o600);let firstFailure;try{await handle.writeFile(JSON.stringify(value,null,2)+'\n');await handle.sync();}catch(error){firstFailure=error;}finally{try{await handle.close();}catch(error){firstFailure??=error;}}if(firstFailure)throw firstFailure;}
export async function json(path){assert.equal((await lstat(path)).isSymbolicLink(),false);return JSON.parse(await readFile(path,'utf8'));}
export function local(path){assert.equal(typeof path,'string');assert.ok(!path.startsWith('/')&&!path.split('/').some(part=>part==='..'||part.startsWith('.env')||part==='.dev.vars'));return join(PACKAGE,path);}
export async function inventory(root,dir=root,result={}){
 assert.equal((await lstat(dir)).isSymbolicLink(),false);
 for(const entry of await readdir(dir,{withFileTypes:true})){assert.equal(entry.isSymbolicLink(),false);const path=join(dir,entry.name);if(entry.isDirectory())await inventory(root,path,result);else{assert.equal(entry.isFile(),true);result[relative(root,path)]=sha(await readFile(path));}}
 return Object.fromEntries(Object.entries(result).sort(([a],[b])=>a.localeCompare(b)));
}
export async function verifyHashes(record){assert.ok(record&&Object.keys(record).length>0);for(const [path,digest]of Object.entries(record)){assert.match(digest,/^[a-f0-9]{64}$/);const target=local(path);assert.equal(await realpath(target),target);assert.equal(sha(await readFile(target)),digest);}}
export async function designGate(){await verifyHashes({'qa/SAAS-01-H6-COMPANION-DESIGN.md':DESIGN,'qa/saas-01-h6-companion-checkpoint/plan-review-v2.json':PLAN,'qa/saas-01-h6-companion-checkpoint/data-review-v2.json':DATA});}
export async function authorization(path,scope){
 const absolute=resolve(path);assert.ok(absolute.startsWith(BASE+sep)&&absolute.endsWith('.json'));assert.equal(await realpath(absolute),absolute);
 const bytes=await readFile(absolute),value=JSON.parse(bytes);assert.equal(value.scope,scope);assert.equal(value.verdict,'APPROVED');assert.equal(value.designSha256,DESIGN);assert.equal(value.planReviewSha256,PLAN);assert.equal(value.dataReviewSha256,DATA);assert.equal(value.retry,0);assert.equal(value.maxInvocations,1);assert.equal(value.rootAuthorized,true);assert.match(value.attemptId,/^H6C-[A-Za-z0-9-]{1,64}$/);assert.ok(typeof value.reviewer==='string'&&value.reviewer.length>0);await designGate();return {value,digest:sha(bytes),path:absolute};
}

/** Explicitly invoked only after a separate compiler/source approval. Does no work on import. */
export async function buildCompanion(authorizationPath){
 const gate=await authorization(authorizationPath,'BUILD_ONLY'),g=gate.value;assert.equal(g.maxExecutionPhase,'NONE');assert.deepEqual(g.allowedPhases,[]);assert.equal(g.buildOrCompilationAuthorized,true);
 assert.equal(g.entrypoint,ENTRY);assert.deepEqual(g.options,OPTIONS);assert.equal(g.compilerVersion,'0.28.2');
 await verifyHashes(g.sourceHashes);await verifyHashes(g.compilerHashes);
 assert.ok(Object.hasOwn(g.sourceHashes,ENTRY));assert.ok(Object.hasOwn(g.compilerHashes,'node_modules/esbuild/lib/main.js'));assert.ok(Object.hasOwn(g.compilerHashes,'node_modules/esbuild/bin/esbuild'));assert.ok(Object.keys(g.compilerHashes).some(path=>/node_modules\/@esbuild\/[^/]+\/bin\/esbuild$/.test(path)));
 assert.equal(process.env.ESBUILD_BINARY_PATH,undefined);assert.equal(process.env.NODE_OPTIONS,undefined);
 await mkdir(join(BASE,'dev/builds'),{recursive:true,mode:0o700});
 const output=join(BASE,'dev/builds',g.attemptId);await mkdir(output,{recursive:false,mode:0o700});
 let status='RED',firstFailure=null;
 try{
  await persist(join(output,'claim.json'),{gateSha256:gate.digest,attemptId:g.attemptId,retry:0});
  // Importing compiler (and any native binary spawn) is delayed until the approved claim exists.
  const compiler=await import(pathToFileURL(join(PACKAGE,'node_modules/esbuild/lib/main.js')).href);assert.equal(compiler.version,g.compilerVersion);
  const result=await compiler.build({...OPTIONS,absWorkingDir:PACKAGE,entryPoints:[ENTRY],outfile:join(output,'artifact/companion.mjs')});
  const inputs=Object.keys(result.metafile.inputs).sort();for(const input of inputs){assert.ok(Object.hasOwn(g.sourceHashes,input));assert.ok(!/(?:^|\/)(?:fs|child_process|sqlite|better-sqlite3)(?:\/|$)/.test(input));}
  const externalImports=Object.values(result.metafile.outputs).flatMap(item=>item.imports.filter(value=>value.external).map(value=>value.path));assert.ok(externalImports.every(name=>OPTIONS.external.includes(name)));assert.ok(externalImports.includes('cloudflare:workers'));
  for(const required of ['server/saas/migration.ts','server/saas/shadow.ts','server/saas/identity.ts','server/saas/storage.ts','server/saas/observability.ts','server/cloud.ts','src/core.ts'])assert.ok(inputs.includes(required));
  await verifyHashes(g.sourceHashes);await verifyHashes(g.compilerHashes);
  assert.equal(result.outputFiles.length,1);const file=result.outputFiles[0];assert.equal(file.path,join(output,'artifact/companion.mjs'));
  const text=file.text;assert.equal(/(?:from\s*|import\s*\()\s*['"](?:node:)?(?:fs|child_process|sqlite|better-sqlite3)/.test(text),false);
  await mkdir(join(output,'artifact'),{mode:0o700});await writeFile(file.path,file.contents,{flag:'wx',mode:0o600});
  await persist(join(output,'metafile.json'),result.metafile);await persist(join(output,'manifest.json'),{kind:'QA_COMPANION_ONLY',gateSha256:gate.digest,entrypoint:ENTRY,options:OPTIONS,compilerHashes:g.compilerHashes,sourceHashes:g.sourceHashes,inputs,externals:[...new Set(externalImports)].sort(),artifactFiles:await inventory(join(output,'artifact'))});status='PASS';
 }catch{firstFailure={stage:'BUILD',code:'COMPANION_BUILD_FAILED'};}
 finally{
  const terminal={status,firstFailure,buildOnly:true,phasesExecuted:0};
  try{await persist(join(output,'terminal.json'),terminal);}
  catch{terminal.status='RED';terminal.firstFailure??={stage:'BUILD_FINALIZATION',code:'BUILD_TERMINAL_WRITE_FAILED'};firstFailure??=terminal.firstFailure;status='RED';try{await persist(join(output,'terminal-minimum.json'),terminal);}catch{/* second independent retained-evidence attempt */}}
 }
 if(firstFailure)throw new Error(firstFailure.code);
 return {output,status};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const args=process.argv.slice(2);if(args.length!==2||args[0]!=='--authorization'){process.stderr.write('BUILD_AUTHORIZATION_REQUIRED\n');process.exitCode=1;}else buildCompanion(args[1]).catch(()=>{process.stderr.write('COMPANION_BUILD_BLOCKED\n');process.exitCode=1;});
}
