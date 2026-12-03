import assert from 'node:assert/strict';
import {createHash,randomUUID,randomBytes} from 'node:crypto';
import {mkdir,readFile,writeFile,access} from 'node:fs/promises';
import {resolve,join,isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {createHostedFixture,minimalEnvironment} from './saas-hosted-runtime.mjs';
import {hostedControl} from './saas-hosted-control.ts';
import {emptyState} from '../../src/core.ts';
import {H5_MANIFEST,H5_ARTIFACT} from './saas-hosted-h5-r2-freeze.mjs';

const PACKAGE=fileURLToPath(new URL('../../',import.meta.url));
export {H5_MANIFEST};
function frozenRelease(){
 if(typeof H5_MANIFEST!=='string'||!/^[a-f0-9]{64}$/.test(H5_MANIFEST)||typeof H5_ARTIFACT!=='string'||!isAbsolute(H5_ARTIFACT))throw new Error('H5_R2_RELEASE_NOT_FROZEN');
 return {manifest:H5_MANIFEST,artifact:H5_ARTIFACT};
}
export const h5Policy=()=>Object.fromEntries(['admission','health','auth','read','mutation','restore'].map(key=>[key,{limit:10000,windowMs:4_000_000_000_000}]));
export const h5Options=(port=5280)=>({port,artifact:frozenRelease().artifact,phase:'v1',flags:{read:true,write:true,shadow:true},policy:h5Policy(),bank:'fixture-a'});
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export async function runH5Preflight(){
 const frozen=frozenRelease();
 const fixture=await createHostedFixture(h5Options(5284));
 const origin=fixture.info.origin,sessions={A:fixture.issueSession('A'),B:fixture.issueSession('B')};
 const api=(label,path,method='GET',body)=>fetch(origin+path,{method,redirect:'manual',headers:{...(label?{cookie:sessions[label].cookie}:{}),Origin:origin,'X-Finance-App':'1','Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
 try{
  const hello=await hostedControl('hello',fixture.env);assert.equal(hello.manifestHash,frozen.manifest);assert.equal(hello.phase,'v1');assert.deepEqual(hello.migrations,{count:3,reapplied:false});
  for(const path of ['/','/api/v1/account','/api/v1/finance/snapshot'])assert.equal((await fixture.internalRawIngress(path)).status,403);
  assert.deepEqual(await fixture.probeWrongRpc(),{invalidTokensRejected:2,invalidOriginRejected:true});
  const root=await api(null,'/');assert.equal(root.status,200);assert.equal(sha(Buffer.from(await root.arrayBuffer())),hello.releaseHashes['/']);
  const asset=Object.keys(hello.releaseHashes).find(path=>path.startsWith('/assets/')&&path.endsWith('.js'));assert.ok(asset);
  const javascript=await api(null,asset);assert.equal(javascript.status,200);assert.equal(sha(Buffer.from(await javascript.arrayBuffer())),hello.releaseHashes[asset]);
  assert.equal((await api(null,'/api/v1/account')).status,401);
  const forged=await fetch(origin+'/api/v1/account',{headers:{'oai-authenticated-user-id':'local_seedy','x-folego-qa-user':'A','x-forwarded-user':'local_seedy'}});assert.equal(forged.status,401);
  assert.equal((await api(null,'/signin-with-chatgpt?identity=A')).status,403);
  const cap=await api('A','/api/capabilities');assert.equal(cap.status,200);assert.equal((await cap.json()).financeApi,'v1');
  const accounts={},snapshots={};
  for(const label of ['A','B']){
   const response=await api(label,'/api/v1/account');assert.equal(response.status,200);accounts[label]=(await response.json()).accountId;
   assert.equal((await fixture.account(label)).accountId,accounts[label]);assert.equal((await fixture.account(label)).status,'active');
   const current=await api(label,'/api/v1/finance/snapshot');assert.equal(current.status,200);const before=await current.json();assert.equal(before.accountId,accounts[label]);assert.equal(before.revision,0);
   const snapshot={...emptyState(),transactions:[{id:randomUUID(),description:`H5_PREFLIGHT_${label}`,amountCents:1234,type:'income',date:'2026-10-20',category:'Renda',source:'manual'}]};
   const saved=await api(label,'/api/v1/finance/snapshot','PUT',{expectedAccountId:accounts[label],baseRevision:before.revision,mutationId:randomUUID(),snapshot,reason:'save'});assert.equal(saved.status,200);await saved.text();snapshots[label]=snapshot;
  }
  assert.notEqual(accounts.A,accounts.B);
  for(const label of ['A','B']){const current=await api(label,'/api/v1/finance/snapshot');assert.equal(current.status,200);const envelope=await current.json();assert.equal(envelope.accountId,accounts[label]);assert.deepEqual(envelope.snapshot,snapshots[label]);assert.equal(envelope.revision,1);}
  const before=await fixture.observe();const bank=await api('A','/api/bank/sync','POST',{expectedUserId:'local_seedy',expectedAccountId:accounts.A,itemId:'11111111-1111-4111-8111-111111111111'});assert.equal(bank.status,200);const bankResult=await bank.json();assert.equal(bankResult.accountId,accounts.A);assert.equal(bankResult.transactions.length,1);assert.equal(bankResult.transactions[0].amountCents,1234);
  const denied=await api('B','/api/bank/sync','POST',{expectedUserId:'local_seedy_b',expectedAccountId:accounts.B,itemId:'11111111-1111-4111-8111-111111111111'});assert.equal(denied.status,403);await denied.text();
  const after=await fixture.observe();assert.equal(after.financial.hash,before.financial.hash);assert.equal(after.counters.provider.total,6);assert.deepEqual(after.counters.provider.stages,{auth:1,item:1,'accounts:1':1,'accounts:2':1,'transactions:1':1,'transactions:final':1});assert.equal(after.counters.provider.followAttempts,0);assert.equal(after.counters.realNetwork,0);assert.equal(after.counters.outboundDenied,0);
  return {passed:true,manifestHash:hello.manifestHash,migrations:hello.migrations,rootHash:hello.releaseHashes['/'],assetHash:hello.releaseHashes[asset],isolatedAccounts:true,realWrites:2,provider:after.counters.provider,financialUnchangedByBank:true,syntheticOnly:true};
 }finally{await fixture.close();await assert.rejects(access(fixture.info.runDir));}
}

async function main(){
 const args=process.argv.slice(2);
 if(args.length!==1||!['--preflight','--list','--matrix'].includes(args[0]))throw new Error('Use only --preflight, --list or --matrix for the frozen H5 R2 release');
 frozenRelease();
 const destination=join(PACKAGE,'qa/saas-01-hosted-h5-checkpoint',`r2-cli-${Date.now()}-${randomUUID().slice(0,8)}`);await mkdir(destination,{recursive:true,mode:0o700});
 const sources={};for(const file of ['tests/helpers/saas-hosted-runtime.mjs','tests/helpers/saas-hosted-control.ts','tests/helpers/saas-hosted-provider-fixture.mjs','tests/helpers/saas-hosted-v1-fixtures.mjs','tests/helpers/saas-hosted-h5-r2-freeze.mjs','tests/helpers/saas-hosted-h5-r2-runner.mjs','tests/helpers/saas-hosted-h5-r2-fixture.ts','tests/saas-hosted-h5-r2.spec.ts','playwright.saas-hosted-h5-r2.config.ts','src/core.ts','db/schema.ts','drizzle/0000_brainy_falcon.sql','drizzle/0001_keen_bug.sql','drizzle/0002_last_gauntlet.sql','drizzle/meta/_journal.json','package-lock.json'])sources[file]=sha(await readFile(join(PACKAGE,file)));
 await writeFile(join(destination,'sources.json'),JSON.stringify(sources,null,2)+'\n');
 // Exactly one CLI preflight per runner invocation, before any Playwright phase.
 const result=await runH5Preflight();await writeFile(join(destination,'preflight.json'),JSON.stringify(result,null,2)+'\n');
 if(args[0]==='--preflight'){await writeFile(join(destination,'exit.json'),JSON.stringify({command:args,exitCode:0,traceExported:false})+'\n');return;}
 const phases=args[0]==='--list'?[{name:'phase-list',options:['--list']}]:[{name:'phase-client',options:['--grep','\\bH5-00\\b']},{name:'phase-journeys',options:['--grep-invert','\\bH5-00\\b']}];
 const exits=[];
 for(const phase of phases){
  const output=join(destination,phase.name);await mkdir(output,{recursive:true});
  const childArgs=['node_modules/@playwright/test/cli.js','test','--config','playwright.saas-hosted-h5-r2.config.ts',...phase.options];
  // FD 3 is an inherited private pipe, not a browser/request or environment marker.
  // The config consumes it before --list or test discovery can proceed.
  const child=spawn(process.execPath,childArgs,{cwd:PACKAGE,env:minimalEnvironment({FOLEGO_H5_R2_OUTPUT:output}),stdio:['inherit','inherit','inherit','pipe']});
  const attestation={protocol:'folego-h5-r2-preflight-v1',manifestHash:H5_MANIFEST,parentPid:process.pid,
   preflightDigest:sha(Buffer.from(JSON.stringify(result))),nonce:randomBytes(32).toString('hex')};
  child.stdio[3].end(JSON.stringify(attestation)+'\n');
  const exitCode=await new Promise((yes,no)=>{child.once('error',no);child.once('exit',code=>yes(code??1));});
  exits.push({phase:phase.name,exitCode});await writeFile(join(output,'exit.json'),JSON.stringify({command:childArgs,exitCode,traceExported:false})+'\n');
  if(exitCode!==0){process.exitCode=exitCode;break;}
 }
 await writeFile(join(destination,'exit.json'),JSON.stringify({command:args,exitCode:process.exitCode??0,phases:exits,journeysBlocked:args[0]!=='--list'&&exits[0]?.exitCode!==0,traceExported:false})+'\n');
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(error=>{process.stderr.write(`${error.stack}\n`);process.exitCode=1;});
