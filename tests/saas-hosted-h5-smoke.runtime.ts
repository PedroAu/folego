import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {access} from 'node:fs/promises';
import {emptyState} from '../src/core.ts';
import type {H5Runtime} from './helpers/saas-hosted-h5-fixture.ts';

type Runtime=H5Runtime&{internalRawIngress(path:string):Promise<{status:number}>;probeWrongRpc():Promise<unknown>};
type Factory=(options:Record<string,unknown>)=>Promise<Runtime>;
const browserMetadata={'Sec-Fetch-Mode':'cors','Sec-Fetch-Dest':'empty','Sec-Fetch-Site':'same-origin'};
async function withFixture(run:(f:Runtime,api:(label:'A'|'B',method?:string,body?:unknown,browser?:boolean)=>Promise<Response>,accounts:Record<'A'|'B',string>)=>Promise<void>){
 const {createHostedFixture}=await import(new URL('./helpers/saas-hosted-runtime.mjs',import.meta.url).href) as {createHostedFixture:Factory};
 const {h5Options}=await import(new URL('./helpers/saas-hosted-h5-runner.mjs',import.meta.url).href) as {h5Options(port:number):Record<string,unknown>};
 const fixture=await createHostedFixture(h5Options(5285)),sessions={A:fixture.issueSession('A'),B:fixture.issueSession('B')},accounts={A:'',B:''};
 const api=(label:'A'|'B',method='GET',body?:unknown,browser=false)=>fetch(fixture.info.origin+'/api/v1/finance/snapshot',{method,headers:{cookie:sessions[label].cookie,Origin:fixture.info.origin,'X-Finance-App':'1','Content-Type':'application/json',...(browser?browserMetadata:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 try{for(const label of ['A','B'] as const){const response=await api(label);assert.equal(response.status,200);accounts[label]=(await response.json()).accountId;}await run(fixture,api,accounts);}finally{await fixture.close();await assert.rejects(access(fixture.info.runDir));}
}
const save=(accountId:string)=>({expectedAccountId:accountId,baseRevision:0,mutationId:randomUUID(),snapshot:emptyState(),reason:'save'});

test('H5 preflight: real CLI identity, release, bank adapter and isolated writes',async()=>{
 const {runH5Preflight}=await import(new URL('./helpers/saas-hosted-h5-runner.mjs',import.meta.url).href) as {runH5Preflight():Promise<{passed:boolean}>};assert.equal((await runH5Preflight()).passed,true);
});

test('H5 barrier: A browser read preserves exact real body and app headers; setup/B bypass and maintenance denied',async()=>withFixture(async(f,api)=>{
 const baseline=await api('A'),expected=await baseline.text(),before=await f.observe();const barrier=f.holdAppResponse('snapshot-read');
 try{
  await assert.rejects(f.reconfigure({bank:'none'}),/barrier|Active request/);assert.equal((await f.observe()).financial.hash,before.financial.hash);
  for(const [label,browser] of [['A',false],['B',false],['B',true]] as const){const response=await api(label,'GET',undefined,browser);assert.equal(response.status,200);await response.text();}
  const pending=api('A','GET',undefined,true);await barrier.entered;
  await assert.rejects(f.reconfigure({bank:'none'}),/barrier|Active request/);assert.equal((await f.observe()).financial.hash,before.financial.hash);
  barrier.release();barrier.release();const actual=await pending;assert.equal(actual.status,baseline.status);assert.equal(await actual.text(),expected);
  for(const key of ['content-type','cache-control','content-security-policy','x-content-type-options'])assert.equal(actual.headers.get(key),baseline.headers.get(key),key);
 }finally{barrier.release();}
 assert.equal((await f.internalRawIngress('/api/v1/finance/snapshot')).status,403);assert.deepEqual(await f.probeWrongRpc(),{invalidTokensRejected:2,invalidOriginRejected:true});
}));

test('H5 barrier: lost write ACK follows real commit; identical retry creates no second revision or receipt',async()=>withFixture(async(f,api,accounts)=>{
 const body=save(accounts.A),before=await f.observe(),barrier=f.holdAppResponse('snapshot-write');
 const pending=api('A','PUT',body,true).then(response=>({response,error:false}),()=>({response:null,error:true}));
 try{
  await barrier.entered;const remote=await api('A');assert.equal(remote.status,200);assert.equal((await remote.json()).revision,1);
  const committed=await f.observe();assert.notEqual(committed.financial.hash,before.financial.hash);assert.equal(committed.tables.account_mutations.count,1);assert.equal(committed.tables.account_history.count,1);
  barrier.drop();barrier.drop();assert.equal((await pending).error,true);
  const replay=await api('A','PUT',body);assert.equal(replay.status,200);const accepted=await replay.json();assert.equal(accepted.revision,1);assert.equal((await f.observe()).financial.hash,committed.financial.hash);
  const b=await api('B');assert.equal((await b.json()).revision,0);
 }finally{barrier.release();}
}));

test('H5 barrier: finite stages, duplicate barrier, read-drop and premature write-drop rejected',async()=>withFixture(async(f)=>{
 assert.throws(()=>f.holdAppResponse('arbitrary' as 'snapshot-read'),/Unknown/);
 const read=f.holdAppResponse('snapshot-read');assert.throws(()=>f.holdAppResponse('snapshot-write'),/duplicate/);assert.throws(()=>read.drop(),/snapshot-write/);read.release();await assert.rejects(read.entered,/before entry/);
 const write=f.holdAppResponse('snapshot-write');assert.throws(()=>write.drop(),/completed real app response/);write.release();await assert.rejects(write.entered,/before entry/);
 await f.reconfigure({bank:'fixture-a'});
}));

test('H5 barrier: close cancels an armed barrier and removes only its owned runtime directory',async()=>withFixture(async(f)=>{
 const barrier=f.holdAppResponse('snapshot-read');await f.close();await assert.rejects(barrier.entered,/cancelled/);assert.throws(()=>f.holdAppResponse('snapshot-read'),/closed/);barrier.release();
}));

test('H5 barrier: close cancels a held response and settles its client without a dangling socket',async()=>withFixture(async(f,api)=>{
 const barrier=f.holdAppResponse('snapshot-read'),pending=api('A','GET',undefined,true).then(()=>false,()=>true);await barrier.entered;await f.close();assert.equal(await pending,true);barrier.release();
}));

test('H5 barrier: unused arm expires within the fixed deadline and maintenance becomes available',async()=>withFixture(async(f)=>{
 const barrier=f.holdAppResponse('snapshot-read');await assert.rejects(barrier.entered,/finite timeout/);await f.reconfigure({bank:'fixture-a'});barrier.release();
}));

test('H5 barrier: entered response expires as an operational failure and leaves real finance unchanged',async()=>withFixture(async(f,api)=>{
 const before=await f.observe(),barrier=f.holdAppResponse('snapshot-read'),pending=api('A','GET',undefined,true);await barrier.entered;const response=await pending;assert.equal(response.status,500);assert.equal(await response.text(),'QA boundary failure');assert.equal((await f.observe()).financial.hash,before.financial.hash);await f.reconfigure({bank:'fixture-a'});barrier.release();
}));
