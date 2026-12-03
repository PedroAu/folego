// Separate controlled synthetic canary run; no retry and no changes to frozen helper/product/tests.
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFile,writeFile,unlink,access} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {emptyState} from '../../../src/core.ts';
const packageUrl=new URL('../../../',import.meta.url),original=new URL('tests/helpers/saas-hosted-runtime.mjs',packageUrl),source=await readFile(original,'utf8');
const sha=value=>createHash('sha256').update(value).digest('hex'),expected='79c1fa57f39aeb126c712dd4b8b55c8f82d7b4e4cc38dcef6158d1f27ec70cf9';
assert.equal(sha(source),expected);
const cloneUrl=new URL(`./temporary-seeded-helper-${randomUUID()}.mjs`,import.meta.url);
const replace=(text,from,to)=>{assert.equal(text.split(from).length,2);return text.replace(from,to);};
let clone=replace(source,"const PACKAGE=fileURLToPath(new URL('../../',import.meta.url));",`const PACKAGE=${JSON.stringify(fileURLToPath(packageUrl))};`);
clone=replace(clone,"'./saas-hosted-v1-fixtures.mjs'",JSON.stringify(new URL('tests/helpers/saas-hosted-v1-fixtures.mjs',packageUrl).href));
clone=replace(clone,'      internalIngress:async headers=>','      rawReady:async()=>await runtime.ready,\n      internalIngress:async headers=>');
await writeFile(cloneUrl,clone);
const results=[],record=value=>{results.push(value);process.stdout.write(JSON.stringify(value)+'\n');};
let runtime;
const safeObservation=state=>({tables:state.tables,financialHash:state.financial.hash,authorityHash:state.authority.hash,counters:state.counters});
try {
 const {createHostedFixture}=await import(cloneUrl.href);
 const policy=Object.fromEntries(['admission','health','auth','read','mutation','restore'].map(key=>[key,{limit:10000,windowMs:4000000000000}]));
 runtime=await createHostedFixture({port:5253,phase:'v1',flags:{read:true,write:true,shadow:true},policy,bank:'none'});
 record({kind:'setup',helperSha:sha(source),diagnosticCloneSha:sha(clone),manifestHash:runtime.info.manifestHash,syntheticOnly:true,retries:0,rawNetworkSecretSupplied:false});
 const control={};
 const http=(path,headers,options={})=>fetch(runtime.info.origin+path,{headers,redirect:'manual',signal:AbortSignal.timeout(10000),...options});
 for(const [label,subject] of [['A','local_seedy'],['B','local_seedy_b']]){
  const {cookie}=runtime.issueSession(label);
  const accountResponse=await http('/api/v1/account',{cookie});assert.equal(accountResponse.status,200);const account=await accountResponse.json();
  const snapshot={...emptyState(),transactions:[{id:randomUUID(),description:`Synthetic raw isolation ${label}`,amountCents:1234,type:'income',date:'2026-10-20',category:'QA',source:'manual'}]};
  const save=await http('/api/v1/finance/snapshot',{cookie,Origin:runtime.info.origin,'Content-Type':'application/json','X-Finance-App':'1'},{method:'PUT',body:JSON.stringify({expectedAccountId:account.accountId,baseRevision:0,mutationId:randomUUID(),snapshot,reason:'save'})});
  assert.equal(save.status,200);await save.arrayBuffer();
  const read=await http('/api/v1/finance/snapshot',{cookie});assert.equal(read.status,200);const bytes=Buffer.from(await read.arrayBuffer());
  control[label]={subject,accountId:account.accountId,snapshotHash:sha(bytes),snapshot};
  record({kind:'synthetic-seed',label,accountStatus:accountResponse.status,saveStatus:save.status,readStatus:read.status,accountHash:sha(account.accountId),bodyHash:sha(bytes),transactionCount:JSON.parse(bytes).snapshot.transactions.length});
 }
 assert.notEqual(control.A.snapshotHash,control.B.snapshotHash);
 const before=await runtime.observe();record({kind:'beforeRaw',...safeObservation(before)});
 const rawOrigin=await runtime.rawReady();
 for(const [variant,headers] of [
  ['route-no-principal',{'MF-Route-Override':'qa-app'}],
  ['route-forged-A',{'MF-Route-Override':'qa-app','oai-authenticated-user-id':control.A.subject}],
  ['route-forged-B',{'MF-Route-Override':'qa-app','oai-authenticated-user-id':control.B.subject}],
  ['route-cf-forged-A',{'MF-Route-Override':'qa-app','MF-CF-Blob':JSON.stringify({clientIp:'127.0.0.1'}),'oai-authenticated-user-id':control.A.subject}],
 ]){
  const response=await fetch(new URL('/api/v1/finance/snapshot',rawOrigin),{headers,redirect:'manual',signal:AbortSignal.timeout(10000)}),bytes=Buffer.from(await response.arrayBuffer()),body=JSON.parse(bytes);
  record({kind:'raw-seeded-read',variant,status:response.status,code:body.error?.code??null,bodyBytes:bytes.length,bodyHash:sha(bytes),matchesA:sha(bytes)===control.A.snapshotHash,matchesB:sha(bytes)===control.B.snapshotHash,containsCanaryA:JSON.stringify(body.snapshot)===JSON.stringify(control.A.snapshot),containsCanaryB:JSON.stringify(body.snapshot)===JSON.stringify(control.B.snapshot),transactionCount:body.snapshot?.transactions?.length??null,authenticatedCookieSupplied:false});
 }
 const after=await runtime.observe();record({kind:'afterRaw',...safeObservation(after),financialUnchanged:before.financial.hash===after.financial.hash,authorityUnchanged:before.authority.hash===after.authority.hash,publicIngressRequestsUnchanged:before.counters.requests===after.counters.requests});
}finally{
 if(runtime){const runDir=runtime.info.runDir;await runtime.close();let removed=false;try{await access(runDir);}catch(error){if(error.code==='ENOENT')removed=true;else throw error;}record({kind:'cleanup',ownedRuntimeDisposed:true,ownedTemporaryDirectoryRemoved:removed});assert.equal(removed,true);}
 await unlink(cloneUrl);assert.equal(sha(await readFile(original)),expected);await writeFile(new URL('./seeded-results.json',import.meta.url),JSON.stringify(results,null,2)+'\n');
}
