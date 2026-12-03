import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,readFile,writeFile,access} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHostedFixture} from './saas-hosted-runtime.mjs';
import {hostedControl} from './saas-hosted-control.ts';
import {emptyState} from '../../src/core.ts';
import {CONTENT_SECURITY_POLICY} from '../../app/content-security-policy.ts';

const PACKAGE=fileURLToPath(new URL('../../',import.meta.url));
export const RELEASE_V3_MANIFEST='34644d1da5293c563d7b4143d458eb5148352a7f7a8909880808590b6170a6ab';
export const releaseV3Policy=()=>Object.fromEntries(['admission','health','auth','read','mutation','restore'].map(key=>[key,{limit:10000,windowMs:4_000_000_000_000}]));
export const releaseV3Options=(port=5280,artifact=join(PACKAGE,'dist'))=>({port,artifact,phase:'v1',flags:{read:true,write:true,shadow:true},policy:releaseV3Policy(),bank:'fixture-a'});
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export async function runReleaseV3Preflight({artifact=join(PACKAGE,'dist'),port=5284}={}){
 const fixture=await createHostedFixture(releaseV3Options(port,artifact));
 const origin=fixture.info.origin,sessions={A:fixture.issueSession('A'),B:fixture.issueSession('B')};
 const api=(label,path,method='GET',body)=>fetch(origin+path,{method,redirect:'manual',headers:{...(label?{cookie:sessions[label].cookie}:{}),Origin:origin,'X-Finance-App':'1','Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
 try{
  const hello=await hostedControl('hello',fixture.env);assert.equal(hello.manifestHash,RELEASE_V3_MANIFEST);assert.equal(hello.phase,'v1');assert.deepEqual(hello.migrations,{count:3,reapplied:false});
  for(const path of ['/','/api/v1/account','/api/v1/finance/snapshot'])assert.equal((await fixture.internalRawIngress(path)).status,403);
  assert.deepEqual(await fixture.probeWrongRpc(),{invalidTokensRejected:2,invalidOriginRejected:true});
  const root=await api(null,'/');assert.equal(root.status,200);assert.equal(root.headers.get('content-security-policy'),CONTENT_SECURITY_POLICY);assert.equal(root.headers.has('content-security-policy-report-only'),false);assert.ok(root.headers.get('content-type')?.startsWith('text/html'));assert.equal(sha(Buffer.from(await root.arrayBuffer())),hello.releaseHashes['/']);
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
   const snapshot={...emptyState(),transactions:[{id:randomUUID(),description:`RELEASE_V3_PREFLIGHT_${label}`,amountCents:1234,type:'income',date:'2026-10-20',category:'Renda',source:'manual'}]};
   const saved=await api(label,'/api/v1/finance/snapshot','PUT',{expectedAccountId:accounts[label],baseRevision:before.revision,mutationId:randomUUID(),snapshot,reason:'save'});assert.equal(saved.status,200);await saved.text();snapshots[label]=snapshot;
  }
  assert.notEqual(accounts.A,accounts.B);
  for(const label of ['A','B']){const current=await api(label,'/api/v1/finance/snapshot');assert.equal(current.status,200);const envelope=await current.json();assert.equal(envelope.accountId,accounts[label]);assert.deepEqual(envelope.snapshot,snapshots[label]);assert.equal(envelope.revision,1);}
  const before=await fixture.observe();const bank=await api('A','/api/bank/sync','POST',{expectedUserId:'local_seedy',expectedAccountId:accounts.A,itemId:'11111111-1111-4111-8111-111111111111'});assert.equal(bank.status,200);const bankResult=await bank.json();assert.equal(bankResult.accountId,accounts.A);assert.equal(bankResult.transactions.length,1);assert.equal(bankResult.transactions[0].amountCents,1234);
  const denied=await api('B','/api/bank/sync','POST',{expectedUserId:'local_seedy_b',expectedAccountId:accounts.B,itemId:'11111111-1111-4111-8111-111111111111'});assert.equal(denied.status,403);await denied.text();
  const after=await fixture.observe();assert.equal(after.financial.hash,before.financial.hash);assert.equal(after.counters.provider.total,6);assert.deepEqual(after.counters.provider.stages,{auth:1,item:1,'accounts:1':1,'accounts:2':1,'transactions:1':1,'transactions:final':1});assert.equal(after.counters.provider.followAttempts,0);assert.equal(after.counters.realNetwork,0);assert.equal(after.counters.outboundDenied,0);
  return {passed:true,helper:'tests/helpers/saas-hosted-release-v3-preflight.mjs',canonicalCSP:true,canonicalCSPHash:sha(CONTENT_SECURITY_POLICY),cleanupComplete:true,manifestHash:hello.manifestHash,migrations:hello.migrations,rootHash:hello.releaseHashes['/'],assetHash:hello.releaseHashes[asset],isolatedAccounts:true,realWrites:2,provider:after.counters.provider,financialUnchangedByBank:true,syntheticOnly:true};
 }finally{await fixture.close();await assert.rejects(access(fixture.info.runDir));}
}

// Independent CLI preflight for the CSP release; no browser or historical H5 proof is launched.
async function main(){
 const args=process.argv.slice(2);assert.deepEqual(args,['--preflight']);
 const destination=join(PACKAGE,'qa/saas-01-hosted-release-v3-checkpoint',`dev-cli-${Date.now()}-${randomUUID().slice(0,8)}`);await mkdir(destination,{recursive:true});
 const sources={};for(const file of ['tests/helpers/saas-hosted-runtime.mjs','tests/helpers/saas-hosted-release-v3-preflight.mjs','tests/helpers/saas-hosted-control.ts','src/core.ts','app/content-security-policy.ts','app/route.ts','dist/client/sw.js'])sources[file]=sha(await readFile(join(PACKAGE,file)));
 await writeFile(join(destination,'sources.json'),JSON.stringify(sources,null,2)+'\n',{flag:'wx'});
 let exitCode=1;
 try{const result=await runReleaseV3Preflight();await writeFile(join(destination,'preflight.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});exitCode=0;}
 finally{await writeFile(join(destination,'exit.json'),JSON.stringify({command:args,exitCode,traceExported:false})+'\n',{flag:'wx'});}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(()=>{process.stderr.write('Release v3 CLI preflight failed; no raw error exported.\n');process.exitCode=1;});
