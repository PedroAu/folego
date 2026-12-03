import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {emptyState} from '../src/core.ts';
import {hostedControl} from './helpers/saas-hosted-control.ts';

type Policy=Record<string,{limit:number;windowMs:number}>;
type Flags={read:boolean;write:boolean;shadow:boolean};
type Observe={tables:Record<string,{count:number|null;hash:string|null}>;financial:{hash:string};authority:{hash:string;generations:{A:number|null;B:number|null}};quotas:{key:string;hits:number;expiresAt:number}[];counters:{outboundDenied:number;realNetwork:number;provider:{total:number;followAttempts:number;stages:Record<string,number>;responses:{stage:string;status:number;bytes:number}[]}}};
interface Fixture{info:{origin:string;manifestHash:string;runDir:string};env:Record<string,string>;close():Promise<void>;issueSession(who:'A'|'B',options?:{ttlMs:number}):{cookie:string;handle:string};revokeSession(handle:string):boolean;account(who:'A'|'B'):Promise<{accountId:string;identityId:string;status:string}|null>;reconfigure(changes:Record<string,unknown>):Promise<{retained:boolean}>;observe():Promise<Observe>;faultSchema(mode:string):Promise<void>;setAccountStatus(who:'A'|'B',status:'suspended'):Promise<void>;setFence(who:'A'|'B',mode:string):Promise<void>;rebindIdentity(from:'A',to:'B'):Promise<void>;providerCase(id:string):void;holdProvider(stage:string):{entered:Promise<void>;release():void}}
type Factory=(options:{port:number;phase:'v1';flags:Flags;policy:Policy;bank:'none'|'fixture-a'})=>Promise<Fixture>;
const flags:Flags={read:true,write:true,shadow:true};
const policy=():Policy=>Object.fromEntries(['admission','health','auth','read','mutation','restore'].map(key=>[key,{limit:10000,windowMs:4_000_000_000_000}]));
async function fixture(run:(f:Fixture)=>Promise<void>,bank:'none'|'fixture-a'='none'){const {createHostedFixture}=await import(new URL('./helpers/saas-hosted-runtime.mjs',import.meta.url).href) as {createHostedFixture:Factory};const f=await createHostedFixture({port:5240,phase:'v1',flags,policy:policy(),bank});try{await run(f);}finally{await f.close();}}
async function api(f:Fixture,cookie:string,path:string,method='GET',body?:unknown){return fetch(f.info.origin+path,{method,headers:{cookie,Origin:f.info.origin,'X-Finance-App':'1','Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});}
async function bootstrap(f:Fixture,cookie:string){const response=await api(f,cookie,'/api/v1/account');assert.equal(response.status,200);const account=await response.json();const snapshot=await api(f,cookie,'/api/v1/finance/snapshot');assert.equal(snapshot.status,200);const current=await snapshot.json();assert.equal(current.accountId,account.accountId);return current;}
const save=(accountId:string,baseRevision=0,mutationId=randomUUID())=>({expectedAccountId:accountId,baseRevision,mutationId,snapshot:emptyState(),reason:'save'});

test('v1 smoke H1: real adapter owns A/B and capabilities never provision, even with equal synthetic email',async()=>fixture(async f=>{
 const a=f.issueSession('A'),b=f.issueSession('B');
 assert.equal((await hostedControl('hello',f.env)).phase,'v1');await assert.rejects(hostedControl('resetLegacy',f.env),/not available in v1/);
 const before=await f.observe();const cap=await api(f,a.cookie,'/api/capabilities');assert.equal(cap.status,200);assert.equal((await cap.json()).financeApi,'v1');const after=await f.observe();assert.equal(after.authority.hash,before.authority.hash);assert.equal(after.financial.hash,before.financial.hash);assert.equal(await f.account('A'),null);
 const pair=await Promise.all([api(f,a.cookie,'/api/v1/account'),api(f,a.cookie,'/api/v1/account')]);assert.deepEqual(pair.map(r=>r.status),[200,200]);const accounts=await Promise.all(pair.map(r=>r.json()));assert.equal(accounts[0].accountId,accounts[1].accountId);
 const aa=await bootstrap(f,a.cookie),bb=await bootstrap(f,b.cookie);assert.notEqual(aa.accountId,bb.accountId);assert.equal((await f.account('A'))?.accountId,aa.accountId);
 const original=await f.observe();const denied=await api(f,a.cookie,'/api/v1/finance/snapshot','PUT',save(bb.accountId));assert.equal(denied.status,409);assert.equal((await denied.json()).error.code,'ACCOUNT_CHANGED');assert.equal((await f.observe()).financial.hash,original.financial.hash);
 assert.equal((await fetch(f.info.origin+'/signin-with-chatgpt?identity=B',{redirect:'manual'})).status,403);
 assert.equal((await api(f,'folego_qa_session=forged','/api/v1/account')).status,401);assert.equal((await api(f,`${a.cookie}; ${a.cookie}`,'/api/v1/account')).status,401);assert.equal(f.revokeSession(a.handle),true);assert.equal((await api(f,a.cookie,'/api/v1/account')).status,401);
 assert.equal((await f.observe()).counters.realNetwork,0);
}));

test('v1 smoke H1: setOptions retains real D1 and sessions while parsers reject invalid flags/policy',async()=>fixture(async f=>{
 const a=f.issueSession('A'),current=await bootstrap(f,a.cookie);const written=await api(f,a.cookie,'/api/v1/finance/snapshot','PUT',save(current.accountId));assert.equal(written.status,200);await written.text();
 const before=await f.observe();assert.equal((await f.reconfigure({flags:{read:'invalid',write:true,shadow:true}})).retained,true);const invalid=await api(f,a.cookie,'/api/v1/account');assert.equal(invalid.status,503);assert.equal((await invalid.json()).error.code,'FLAGS_INVALID');assert.equal((await f.observe()).financial.hash,before.financial.hash);
 await f.reconfigure({flags,policy:undefined});const missing=await api(f,a.cookie,'/api/v1/account');assert.equal(missing.status,503);assert.equal((await missing.json()).error.code,'RATE_LIMIT_UNAVAILABLE');
 await f.reconfigure({flags:{read:false,write:false,shadow:false},policy:policy()});const cap=await api(f,a.cookie,'/api/capabilities');assert.equal(cap.status,200);assert.equal((await cap.json()).financeApi,'unavailable');const disabled=await api(f,a.cookie,'/api/v1/finance/snapshot');assert.equal(disabled.status,503);assert.equal((await disabled.json()).error.code,'SAAS_DISABLED');
 assert.equal((await f.observe()).financial.hash,before.financial.hash);await f.reconfigure({flags,policy:policy()});const restored=await api(f,a.cookie,'/api/v1/finance/snapshot');assert.equal(restored.status,200);assert.equal((await restored.json()).revision,1);
}));

test('v1 smoke H2: real concurrent CAS, identical replay, receipt conflict and restore preserve isolation',async()=>fixture(async f=>{
 const a=f.issueSession('A'),b=f.issueSession('B'),aa=await bootstrap(f,a.cookie),bb=await bootstrap(f,b.cookie);const first=save(aa.accountId),other=save(aa.accountId);
 const responses=await Promise.all([api(f,a.cookie,'/api/v1/finance/snapshot','PUT',first),api(f,a.cookie,'/api/v1/finance/snapshot','PUT',other)]);assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);const winner=responses[0].status===200?first:other;const accepted=await responses.find(r=>r.status===200)!.json();await responses.find(r=>r.status!==200)!.text();
 const before=await f.observe(),replay=await api(f,a.cookie,'/api/v1/finance/snapshot','PUT',winner);assert.equal(replay.status,200);assert.deepEqual(await replay.json(),accepted);const after=await f.observe();assert.equal(after.financial.hash,before.financial.hash);assert.deepEqual(after.authority.generations,before.authority.generations);
 const collision=await api(f,a.cookie,'/api/v1/finance/snapshot','PUT',{...winner,reason:'import'});assert.equal(collision.status,409);await collision.text();assert.equal((await f.observe()).financial.hash,before.financial.hash);
 const sameIdB=await api(f,b.cookie,'/api/v1/finance/snapshot','PUT',{...winner,expectedAccountId:bb.accountId});assert.equal(sameIdB.status,200);await sameIdB.text();
 const second=await api(f,a.cookie,'/api/v1/finance/snapshot','PUT',save(aa.accountId,1));assert.equal(second.status,200);await second.text();
 const restore=await api(f,a.cookie,'/api/v1/finance/restore','POST',{expectedAccountId:aa.accountId,baseRevision:2,mutationId:randomUUID(),restoreRevision:1});assert.equal(restore.status,200);assert.equal((await restore.json()).revision,3);
}));

test('v1 smoke H1: fresh schema fault and durable account suspension fail closed through real routes',async()=>{
 await fixture(async f=>{await f.faultSchema('missing-sidecar');const a=f.issueSession('A');const response=await api(f,a.cookie,'/api/v1/health');assert.equal(response.status,503);assert.match(response.headers.get('cache-control')??'',/no-store/);assert.equal((await response.json()).error.code,'STORAGE_UNAVAILABLE');});
 await fixture(async f=>{const a=f.issueSession('A');await bootstrap(f,a.cookie);await f.setAccountStatus('A','suspended');const response=await api(f,a.cookie,'/api/v1/finance/snapshot');assert.equal(response.status,403);assert.equal((await response.json()).error.code,'ACCOUNT_FORBIDDEN');});
});


const BANK_ITEM='11111111-1111-4111-8111-111111111111';
const bankBody=(accountId:string)=>({expectedUserId:'local_seedy',expectedAccountId:accountId,itemId:BANK_ITEM});
test('v1 smoke H3: real bank adapters enforce preconditions before synthetic egress and never save finance',async()=>fixture(async f=>{
 const a=f.issueSession('A'),b=f.issueSession('B'),aa=await bootstrap(f,a.cookie),bb=await bootstrap(f,b.cookie),before=await f.observe();
 const status=await api(f,a.cookie,'/api/bank/status');assert.equal(status.status,200);assert.equal((await status.json()).accountId,aa.accountId);assert.equal((await api(f,b.cookie,'/api/bank/status')).status,403);
 for(const [body,code] of [[{...bankBody(aa.accountId),expectedUserId:'other'},409],[{...bankBody(aa.accountId),expectedAccountId:undefined},400],[bankBody(bb.accountId),409],[{...bankBody(aa.accountId),itemId:randomUUID()},403],[{...bankBody(aa.accountId),accountId:aa.accountId},400]] as [unknown,number][]){const response=await api(f,a.cookie,'/api/bank/sync','POST',body);assert.equal(response.status,code);await response.text();}
 assert.equal((await f.observe()).counters.provider.total,0);
 const synced=await api(f,a.cookie,'/api/bank/sync','POST',bankBody(aa.accountId));assert.equal(synced.status,200);const result=await synced.json();assert.equal(result.accountId,aa.accountId);assert.equal(result.userId,'local_seedy');assert.equal(result.itemId,BANK_ITEM);assert.equal(result.transactions.length,1);assert.equal(result.transactions[0].amountCents,1234);
 const after=await f.observe();assert.equal(after.financial.hash,before.financial.hash);assert.deepEqual(after.authority.generations,before.authority.generations);assert.equal(after.counters.provider.total,6);assert.equal(after.counters.outboundDenied,0);assert.equal(after.counters.realNetwork,0);
},'fixture-a'));

test('v1 smoke H3: finite provider failures return no partial bank data or financial effects',async()=>{
 for(const caseId of ['upstream-502','invalid-cursor','wrong-account-data','oversized-page','invalid-json'])await fixture(async f=>{
  const a=f.issueSession('A'),aa=await bootstrap(f,a.cookie),before=await f.observe();f.providerCase(caseId);const response=await api(f,a.cookie,'/api/bank/sync','POST',bankBody(aa.accountId));assert.equal(response.status,502,caseId);const body=await response.json();assert.deepEqual(Object.keys(body),['message']);assert.equal((await f.observe()).financial.hash,before.financial.hash);assert.equal((await f.observe()).counters.realNetwork,0);assert.equal((await f.observe()).counters.provider.stages['transactions:final']??0,0);assert.equal((await f.observe()).counters.provider.total,caseId==='upstream-502'?1:5,'Expected synthetic transport must actually execute');
 },'fixture-a');
});

test('v1 smoke H3: durable authority is checked between pages and after the final provider page',async()=>{
 const cases:[string,string,number,number][]=[['auth','suspended',403,1],['accounts:1','preparing',503,3],['transactions:1','replace-run',409,5],['transactions:final','rebind',503,6]];
 for(const [stage,fault,code,expectedCalls] of cases)await fixture(async f=>{
  const a=f.issueSession('A'),b=f.issueSession('B'),aa=await bootstrap(f,a.cookie);await bootstrap(f,b.cookie);const before=await f.observe(),barrier=f.holdProvider(stage),request=api(f,a.cookie,'/api/bank/sync','POST',bankBody(aa.accountId));
  try{await barrier.entered;await assert.rejects(f.reconfigure({bank:'none'}),/Active request/);if(fault==='suspended')await f.setAccountStatus('A','suspended');else if(fault==='rebind')await f.rebindIdentity('A','B');else await f.setFence('A',fault);}finally{barrier.release();}
  const response=await request;assert.equal(response.status,code,stage+':'+fault);const body=await response.json();assert.deepEqual(Object.keys(body),['message']);const after=await f.observe();assert.equal(after.financial.hash,before.financial.hash);assert.equal(after.counters.provider.total,expectedCalls);assert.equal(after.counters.realNetwork,0);
 },'fixture-a');
});

test('v1 smoke H3: bank quota is charged once on entry and denied before a second auth transport',async()=>fixture(async f=>{
 const a=f.issueSession('A'),aa=await bootstrap(f,a.cookie),measurement=policy(),windowMs=Math.floor(Date.now()/2)+100_000_000;for(const rule of Object.values(measurement))rule.windowMs=windowMs;measurement.read.limit=1;
 await f.reconfigure({policy:measurement});assert.ok((await f.observe()).quotas.every(row=>row.expiresAt===4_000_000_000_000));const before=await f.observe();
 const first=await api(f,a.cookie,'/api/bank/sync','POST',bankBody(aa.accountId));assert.equal(first.status,200);await first.text();const second=await api(f,a.cookie,'/api/bank/sync','POST',bankBody(aa.accountId));assert.equal(second.status,429);assert.ok(Number(second.headers.get('Retry-After'))>0);await second.text();const after=await f.observe();assert.equal(after.counters.provider.total,6);assert.equal(after.financial.hash,before.financial.hash);
},'fixture-a'));


test('v1 smoke H3: actual workerd manual redirect reaches fixture once and never follows canary',async()=>fixture(async f=>{
 const a=f.issueSession('A'),aa=await bootstrap(f,a.cookie),before=await f.observe();f.providerCase('redirect-302');const response=await api(f,a.cookie,'/api/bank/sync','POST',bankBody(aa.accountId));assert.equal(response.status,502);const body=await response.text();assert.deepEqual(Object.keys(JSON.parse(body)),['message']);assert.equal(body.includes('redirect-canary'),false);assert.equal(body.includes('synthetic-must-not-leak'),false);
 const after=await f.observe();assert.equal(after.counters.provider.total,1);assert.equal(after.counters.provider.followAttempts,0);assert.equal(after.counters.outboundDenied,0);assert.equal(after.counters.realNetwork,0);assert.equal(after.financial.hash,before.financial.hash);
},'fixture-a'));


// Executor regression: serialized upload completion precedes early response and immediate D1 inspection.
test('v1 smoke transport: early rejects preserve populated A/B finance and authority before immediate D1 and next read',async()=>fixture(async f=>{
 const a=f.issueSession('A'),b=f.issueSession('B'),aa=await bootstrap(f,a.cookie),bb=await bootstrap(f,b.cookie);
 for(const [cookie,accountId] of [[a.cookie,aa.accountId],[b.cookie,bb.accountId]]){
  const snapshot={...emptyState(),transactions:[{id:randomUUID(),description:'Synthetic RPC preservation',amountCents:1234,type:'income',date:'2026-10-20',category:'QA',source:'manual'}]};
  const response=await api(f,cookie,'/api/v1/finance/snapshot','PUT',{...save(accountId),snapshot});assert.equal(response.status,200);await response.text();
 }
 const before=await f.observe();assert.equal(before.tables.account_current.count,2);
 const cases=[
  {code:'CSRF_INVALID',status:403,csrf:false,origin:f.info.origin,body:save(aa.accountId,1)},
  {code:'ORIGIN_FORBIDDEN',status:403,csrf:true,origin:'https://outside.example.invalid',body:save(aa.accountId,1)},
  {code:'INVALID_FIELDS',status:400,csrf:true,origin:f.info.origin,body:{...save(aa.accountId,1),extra:true}},
  {code:'PAYLOAD_TOO_LARGE',status:413,csrf:true,origin:f.info.origin,body:{...save(aa.accountId,1),padding:'x'.repeat(1024*1024)}},
 ];
 for(const row of cases){
  const response=await fetch(f.info.origin+'/api/v1/finance/snapshot',{method:'PUT',headers:{cookie:a.cookie,Origin:row.origin,'Content-Type':'application/json',...(row.csrf?{'X-Finance-App':'1'}:{})},body:JSON.stringify(row.body)});
  assert.equal(response.status,row.status,row.code);assert.equal((await response.json()).error.code,row.code);
  const after=await f.observe();assert.equal(after.financial.hash,before.financial.hash,row.code);assert.equal(after.authority.hash,before.authority.hash,row.code);
  assert.equal(after.counters.provider.total,0);assert.equal(after.counters.outboundDenied,0);assert.equal(after.counters.realNetwork,0);
  for(const cookie of [a.cookie,b.cookie]){const next=await api(f,cookie,'/api/v1/finance/snapshot');assert.equal(next.status,200);assert.equal((await next.json()).revision,1);}
 }
},'fixture-a'));
