import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createIndependentD1 } from './helpers/saas01-d1.ts';
import { emptyState } from '../src/core.ts';
import { resolveAccount } from '../server/saas/identity.ts';
import { migrateLegacy, migrationPreflight, readMigrationLedger, rollbackMigration, verifyMigration } from '../server/saas/migration.ts';
import { handleSaasRequest } from '../server/saas/api.ts';
import { CloudStore } from '../src/cloud.ts';
import { handleCapabilitiesRequest } from '../server/saas/capabilities.ts';
import type { AccountContext, CloudDatabase, Row, VerifiedIdentity } from '../server/saas/types.ts';
import { SaasError } from '../server/saas/types.ts';
const NOW='2026-10-20T15:00:00.000Z';
const identity:VerifiedIdentity={provider:'chatgpt-sites',subject:'synthetic-review-regressions'};
const audit=()=>({operator:'independent-qa',reason:'SYNTHETIC_REVIEW',correlationId:randomUUID()});
const error409=(error:unknown)=>error instanceof SaasError&&error.status===409;
const financialTables=['account_current','account_history','account_mutations','account_mutation_protocols','cloud_current','cloud_history','cloud_mutations'];
const state=(description='synthetic-review')=>({...emptyState(),transactions:[{id:'fixture-review',description,amountCents:1234,type:'expense' as const,date:'2026-10-20',category:'Outros',source:'manual' as const}]});
const request=(method='GET',body?:Row)=>new Request('https://review.qa.invalid/api/v1/finance/snapshot',{method,headers:body?{'Content-Type':'application/json','X-Finance-App':'1',Origin:'https://review.qa.invalid'}:{},...(body?{body:JSON.stringify(body)}:{})});

describe('CodeRabbit rollback regression, native workerd D1', {concurrency:false},()=>{
 let fixture:Awaited<ReturnType<typeof createIndependentD1>>;
 before(async()=>{fixture=await createIndependentD1();});after(async()=>{await fixture?.dispose();});
 beforeEach(async()=>{await fixture.db.batch([fixture.db.prepare('DELETE FROM account_mutation_protocols')]);await fixture.reset();});
 async function setup(){const account=await resolveAccount(fixture.db,identity,{allowProvision:true,now:NOW});const manifest=await migrationPreflight(fixture.db,identity,account);await migrateLegacy(fixture.db,identity,account,{accountId:account.accountId,manifestHash:manifest.hash,backupVerified:true},{now:NOW});return account;}
 const ledger=(a:AccountContext)=>readMigrationLedger(fixture.db,a.accountId);
 const rows=()=>Promise.all(financialTables.map(async table=>(await fixture.db.prepare(`SELECT * FROM ${table} ORDER BY 1,2`).all<Row>()).results));
 const api=(a:AccountContext,method='GET',body?:Row,shadow=false,db=fixture.db)=>handleSaasRequest(request(method,body),{db,flags:{readEnabled:true,writeEnabled:true,shadowWriteEnabled:shadow},identityProvider:{verify:async()=>identity},limiter:{consume:async()=>({allowed:true})},now:()=>NOW});
 const save=(a:AccountContext,baseRevision:number,shadow=false,db=fixture.db)=>api(a,'PUT',{expectedAccountId:a.accountId,baseRevision,mutationId:randomUUID(),reason:'save',snapshot:state(`revision-${baseRevision+1}`)},shadow,db);

 test('exclusive v2 write rejects rollback without fence or ledger mutation; v2 read/write continue',async()=>{
  const a=await setup();assert.equal((await save(a,0)).status,200);const before=await ledger(a),financial=await rows();
  await assert.rejects(rollbackMigration(fixture.db,identity,a,audit()),error=>error409(error)&&(error as SaasError).code==='MIGRATION_DIVERGED');
  assert.deepEqual(await ledger(a),before);assert.equal((await ledger(a))?.state,'verified');assert.deepEqual(await rows(),financial);
  const read=await api(a);assert.equal(read.status,200);const payload=await read.json() as Row;assert.equal(payload.revision,1);assert.deepEqual(payload.snapshot,state('revision-1'));
  const written=await save(a,1);assert.equal(written.status,200);assert.equal((await written.json() as Row).revision,2);
  assert.equal((await fixture.db.prepare('SELECT count(*) AS n FROM cloud_current').first<Row>())?.n,0);
  assert.equal((await fixture.db.prepare('SELECT count(*) AS n FROM account_mutations').first<Row>())?.n,2);
  const selected=await handleCapabilitiesRequest(new Request('https://review.qa.invalid/api/capabilities'),{db:fixture.db,settings:{},identityProvider:{verify:async()=>identity}});
  assert.deepEqual(await selected.json(),{version:1,financeApi:'unavailable'});
 });
 test('preexisting proof tamper is rejected before fence and never replaced with a fabricated proof',async()=>{
  const a=await setup();await fixture.db.batch([fixture.db.prepare('UPDATE migration_ledger SET source_hash=?').bind('f'.repeat(64))]);const before=await ledger(a),financial=await rows();
  await assert.rejects(rollbackMigration(fixture.db,identity,a,audit()),error=>error409(error)&&(error as SaasError).code==='MIGRATION_LEDGER_INVALID');assert.deepEqual(await ledger(a),before);assert.deepEqual(await rows(),financial);
  await assert.rejects(verifyMigration(fixture.db,identity,a),error409);
 });
 test('post-fence sidecar tamper stays fenced and cannot resume or silently restore verified',async()=>{
  const a=await setup();assert.equal((await save(a,0,true)).status,200);const financial=await rows();
  await assert.rejects(rollbackMigration(fixture.db,identity,a,audit(),{onStage:async stage=>{if(stage==='rollback-fenced')await fixture.db.batch([fixture.db.prepare('UPDATE account_mutation_protocols SET legacy_request_hash=?').bind('e'.repeat(64))]);}}),error409);
  const fenced=await ledger(a);assert.equal(fenced?.state,'rolling_back');assert.equal((await api(a)).status,503);
  await assert.rejects(rollbackMigration(fixture.db,identity,a,audit(),{resume:true}),error409);assert.equal((await ledger(a))?.state,'rolling_back');
  assert.deepEqual((await rows()).filter((_,i)=>financialTables[i]!=='account_mutation_protocols'),financial.filter((_,i)=>financialTables[i]!=='account_mutation_protocols'));
 });
 test('post-fence generation change cannot publish stale proof or release the fence',async()=>{
  const a=await setup(),financial=await rows();
  await assert.rejects(rollbackMigration(fixture.db,identity,a,audit(),{onStage:async stage=>{if(stage==='rollback-fenced')await fixture.db.batch([fixture.db.prepare('UPDATE migration_ledger SET data_generation=data_generation+1')]);}}),error409);
  assert.equal((await ledger(a))?.state,'rolling_back');assert.equal((await ledger(a))?.data_generation,1);assert.deepEqual(await rows(),financial);
  await assert.rejects(rollbackMigration(fixture.db,identity,a,audit(),{resume:true}),error409);assert.equal((await ledger(a))?.state,'rolling_back');
 });
 for(const change of ['suspend','binding','stolen-run'] as const)test(`${change} after fence never rewrites the durable protected authority`,async()=>{
  const a=await setup(),other=await resolveAccount(fixture.db,{...identity,subject:'review-other-B'},{allowProvision:true});let protectedLedger:Row|null=null;
  await assert.rejects(rollbackMigration(fixture.db,identity,a,audit(),{onStage:async stage=>{if(stage!=='rollback-fenced')return;
   if(change==='suspend')await fixture.db.batch([fixture.db.prepare("UPDATE accounts SET status='suspended' WHERE id=?").bind(a.accountId)]);
   else if(change==='binding')await fixture.db.batch([fixture.db.prepare('UPDATE auth_identities SET account_id=? WHERE id=?').bind(other.accountId,a.identityId)]);
   else await fixture.db.batch([fixture.db.prepare("UPDATE migration_ledger SET run_id=?,state='preparing' WHERE account_id=?").bind(randomUUID(),a.accountId)]);
   protectedLedger=await ledger(a);
  }}),error=>error instanceof SaasError&&error.status===(change==='stolen-run'?409:403));
  assert.ok(protectedLedger);assert.deepEqual(await ledger(a),protectedLedger);assert.equal((await ledger(a))?.state,change==='stolen-run'?'preparing':'rolling_back');
 });
 test('crash after fence requires explicit resume; valid proof permits completion without financial writes',async()=>{
  const a=await setup(),financial=await rows();const crash=new Error('SYNTHETIC_CRASH');
  await assert.rejects(rollbackMigration(fixture.db,identity,a,audit(),{onStage:stage=>{if(stage==='rollback-fenced')throw crash;}}),error=>error===crash);
  assert.equal((await ledger(a))?.state,'rolling_back');await assert.rejects(rollbackMigration(fixture.db,identity,a,audit()),error409);assert.equal((await api(a)).status,503);
  const result=await rollbackMigration(fixture.db,identity,a,audit(),{resume:true});assert.equal(result.rolledBack,true);assert.equal((await ledger(a))?.state,'rolled_back');assert.deepEqual(await rows(),financial);
 });
 test('temporary storage failure after fence preserves durable state and valid explicit resume',async()=>{
  const a=await setup(),financial=await rows(),outage=new Error('SYNTHETIC_STORAGE_OFFLINE');let offline=false;
  const db:CloudDatabase={prepare:sql=>{if(offline)throw outage;return fixture.db.prepare(sql);},batch:fixture.db.batch.bind(fixture.db)};
  await assert.rejects(rollbackMigration(db,identity,a,audit(),{onStage:stage=>{if(stage==='rollback-fenced')offline=true;}}),error=>error===outage);
  offline=false;assert.equal((await ledger(a))?.state,'rolling_back');assert.equal((await api(a)).status,503);assert.deepEqual(await rows(),financial);
  await rollbackMigration(db,identity,a,audit(),{resume:true});assert.equal((await ledger(a))?.state,'rolled_back');assert.deepEqual(await rows(),financial);
 });
 test('resume B completing under a new run never lets stale A restore verified or publish over it',async()=>{
  const a=await setup(),financial=await rows();let winner:Row|null=null;
  await assert.rejects(rollbackMigration(fixture.db,identity,a,audit(),{onStage:async stage=>{if(stage==='rollback-fenced'){await rollbackMigration(fixture.db,identity,a,audit(),{resume:true});winner=await ledger(a);}}}),error409);
  assert.ok(winner);assert.equal((await ledger(a))?.state,'rolled_back');assert.deepEqual(await ledger(a),winner);assert.deepEqual(await rows(),financial);
 });
 test('ordinary shadow write between preflight and acquisition invalidates CAS without taking a fence',async()=>{
  const a=await setup();const before=await ledger(a);let injected=false;
  const db:CloudDatabase={prepare:fixture.db.prepare.bind(fixture.db),batch:async statements=>{
   if(!injected){injected=true;assert.equal((await save(a,0,true)).status,200);}return fixture.db.batch(statements);
  }};
  await assert.rejects(rollbackMigration(db,identity,a,audit()),error=>error409(error)&&(error as SaasError).code==='MIGRATION_BUSY');
  const after=await ledger(a);assert.equal(after?.state,'verified');assert.equal(after?.run_id,before?.run_id);assert.equal(after?.data_generation,1);
  assert.equal((await api(a)).status,200);assert.equal((await save(a,1,true)).status,200);
 });
});

class QuotaStorage implements Storage {
 values=new Map<string,string>();limit=10_000_000;
 get length(){return this.values.size;}clear(){this.values.clear();}getItem(key:string){return this.values.get(key)??null;}key(index:number){return [...this.values.keys()][index]??null;}removeItem(key:string){this.values.delete(key);}
 bytes(){return [...this.values].reduce((n,[key,value])=>n+2*(key.length+value.length),0);}
 setItem(key:string,value:string){const original=this.values.get(key);this.values.set(key,value);if(this.bytes()>this.limit){if(original===undefined)this.values.delete(key);else this.values.set(key,original);throw new DOMException('Synthetic quota','QuotaExceededError');}}
}
const A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
function clientFixture(storage=new QuotaStorage(),changed:()=>void=()=>{}){
 let revision=1,snapshot=emptyState();const calls:{url:string;method:string;body:string|undefined}[]=[];
 let intercept:((url:string,init?:RequestInit)=>Response|Promise<Response>|undefined)|undefined;
 const cloud=new CloudStore(storage,async(input,init)=>{const url=String(input);calls.push({url,method:init?.method??'GET',body:init?.body===undefined?undefined:String(init.body)});const override=intercept?.(url,init);if(override)return override;if(url==='/api/capabilities')return Response.json({version:1,financeApi:'v1'});if(url==='/api/v1/account')return Response.json({accountId:A,status:'active'});if(init?.method==='PUT'){revision++;snapshot=JSON.parse(String(init.body)).snapshot;}return Response.json({accountId:A,revision,snapshot,updatedAt:null});},changed);
 return {cloud,storage,calls,intercept(fn:typeof intercept){intercept=fn;}};
}
describe('CodeRabbit bounded local recovery and quota regressions, synthetic storage',()=>{
 test('preparing 100 cancelled imports writes no slot/pending and makes no request',async()=>{
  const f=clientFixture();await f.cloud.refresh();const before=[...f.storage.values],calls=f.calls.length;
  for(let i=0;i<100;i++){const ticket=f.cloud.prepareImport(state(`cancelled-${i}`),'QA input');assert.equal(ticket.slot,`folego-import-recovery-v1:${A}`);}
  assert.deepEqual([...f.storage.values],before);assert.equal(f.calls.length,calls);assert.equal(f.cloud.recoveryCopies().length,0);
 });
 test('confirm stores one exact immutable backup; existing different backup blocks another import',async()=>{
  const f=clientFixture();await f.cloud.refresh();const ticket=f.cloud.prepareImport(state('first'),'QA');await f.cloud.confirmImport(ticket);
  assert.equal(f.storage.getItem(ticket.slot),ticket.backup);assert.equal(f.cloud.recoveryCopies().length,1);assert.equal(f.calls.filter(call=>call.method==='PUT').length,1);
  assert.deepEqual(f.cloud.state,state('first'));assert.equal(f.cloud.current?.revision,2);
  const next=f.cloud.prepareImport(state('second'),'QA');assert.equal(next.occupied,true);await assert.rejects(f.cloud.confirmImport(next),/backup diferente/);
  assert.equal(f.storage.getItem(ticket.slot),ticket.backup);assert.equal(f.calls.filter(call=>call.method==='PUT').length,1);assert.equal(f.storage.getItem(`folego-cloud-v2:${A}:pending`),null);
 });
 test('quota before backup preservation blocks import with zero financial mutation and no eviction',async()=>{
  const f=clientFixture();await f.cloud.refresh();f.storage.setItem('folego-import-recovery-historical-uuid','old backup raw');const ticket=f.cloud.prepareImport(state('no-room'),'QA'),before=[...f.storage.values];f.storage.limit=f.storage.bytes();
  await assert.rejects(f.cloud.confirmImport(ticket),/Nenhuma alteração foi enviada/);assert.deepEqual([...f.storage.values],before);assert.equal(f.calls.filter(call=>call.method!=='GET').length,0);
 });
 test('backup fits but pending exceeds quota: no PUT, exact backup survives and current cache stays intact',async()=>{
  const f=clientFixture();await f.cloud.refresh();const ticket=f.cloud.prepareImport(state('pending-does-not-fit'),'QA'),cache=f.storage.getItem(`folego-cloud-v2:${A}`);
  f.storage.limit=f.storage.bytes()+2*(ticket.slot.length+ticket.backup.length);
  await assert.rejects(f.cloud.confirmImport(ticket),/preservar a tentativa/);assert.equal(f.calls.filter(call=>call.method==='PUT').length,0);assert.equal(f.storage.getItem(ticket.slot),ticket.backup);assert.equal(f.storage.getItem(`folego-cloud-v2:${A}`),cache);assert.equal(f.storage.getItem(`folego-cloud-v2:${A}:pending`),null);
 });
 test('ordinary write and restore also require durable pending despite storage quota',async()=>{
  for(const operation of ['write','restore'] as const){const f=clientFixture();await f.cloud.refresh();const before=[...f.storage.values];f.storage.limit=f.storage.bytes();
   await assert.rejects(operation==='write'?f.cloud.write(state()):f.cloud.restore(1),/preservar a tentativa/);assert.deepEqual([...f.storage.values],before);assert.equal(f.calls.filter(call=>call.method!=='GET').length,0);
  }
 });
 test('loadCloud archives exact damaged pending once; different next pending is retained until verified cleanup',async()=>{
  const f=clientFixture(),pending=`folego-cloud-v2:${A}:pending`,slot=`folego-cloud-recovery-v1:${A}`;
  const old=' { broken first preserved bytes ';f.storage.setItem(pending,old);await f.cloud.refresh();await f.cloud.loadCloud();assert.equal(f.storage.getItem(slot),old);assert.equal(f.storage.getItem(pending),null);
  const next=' [ broken second preserved bytes ';f.storage.setItem(pending,next);await f.cloud.refresh();await assert.rejects(f.cloud.loadCloud(),/backup diferente/);assert.equal(f.storage.getItem(pending),next);assert.equal(f.storage.getItem(slot),old);
  assert.throws(()=>f.cloud.removeRecovery(slot,'wrong file'),/não corresponde/);assert.equal(f.storage.getItem(slot),old);f.cloud.removeRecovery(slot,old);await f.cloud.loadCloud();assert.equal(f.storage.getItem(slot),next);assert.equal(f.storage.getItem(pending),null);assert.equal(f.cloud.recoveryCopies().length,1);
 });
 test('loadCloud quota never deletes active pending or changes acknowledged cache',async()=>{
  const f=clientFixture(),pending=`folego-cloud-v2:${A}:pending`,raw='{damaged raw';await f.cloud.refresh();const cache=f.storage.getItem(`folego-cloud-v2:${A}`);f.storage.setItem(pending,raw);await f.cloud.refresh();f.storage.limit=f.storage.bytes();
  await assert.rejects(f.cloud.loadCloud(),/Nenhuma alteração foi enviada/);assert.equal(f.storage.getItem(pending),raw);assert.equal(f.storage.getItem(`folego-cloud-v2:${A}`),cache);assert.equal(f.cloud.damagedPending,raw);assert.equal(f.calls.filter(call=>call.method!=='GET').length,0);
 });
 test('cleanup requires current exact file bytes and cannot target an active pending/cache key',async()=>{
  const f=clientFixture(),old='folego-cloud-recovery-historical-uuid';f.storage.setItem(old,'historical preserved raw');await f.cloud.refresh();assert.equal(f.cloud.exportRecovery(old),'historical preserved raw');assert.equal(f.cloud.recoveryCopies().length,1);
  for(const name of [`folego-cloud-v2:${A}`,`folego-cloud-v2:${A}:pending`])assert.throws(()=>f.cloud.removeRecovery(name,f.storage.getItem(name)??''),/backup de recuperação/);
  const exported=f.cloud.exportRecovery(old);f.storage.setItem(old,'changed since export');assert.throws(()=>f.cloud.removeRecovery(old,exported),/não corresponde/);assert.equal(f.storage.getItem(old),'changed since export');f.cloud.removeRecovery(old,'changed since export');assert.equal(f.storage.getItem(old),null);
 });
});

describe('CodeRabbit import preflight must precede recovery reservation',()=>{
 for(const failure of ['remote-conflict','network','auth'] as const)test(`${failure} before sending does not reserve a recovery slot or alter existing copies`,async()=>{
  const f=clientFixture();await f.cloud.refresh();const ticket=f.cloud.prepareImport(state('new-import'),'QA import preflight');
  const historical='folego-import-recovery-historical-preflight',raw='EXISTING_RAW_BACKUP';f.storage.setItem(historical,raw);
  f.intercept((url,init)=>{
   if(url!=='/api/v1/finance/snapshot'||init?.method!=='GET')return undefined;
   if(failure==='network')throw new TypeError('SYNTHETIC_PREFLIGHT_OFFLINE');
   if(failure==='auth')return Response.json({error:{message:'Synthetic expired session'}},{status:401});
   return Response.json({accountId:A,revision:2,snapshot:state('other-device'),updatedAt:null});
  });
  await assert.rejects(f.cloud.confirmImport(ticket));assert.equal(f.storage.getItem(ticket.slot),null);assert.equal(f.storage.getItem(`folego-cloud-v2:${A}:pending`),null);assert.equal(f.storage.getItem(historical),raw);assert.equal(f.calls.filter(call=>call.method==='PUT').length,0);
 });
 for(const failure of ['auth','network'] as const)test(`final ${failure} check after remote revision validation still precedes backup and pending`,async()=>{
  const f=clientFixture();await f.cloud.refresh();const ticket=f.cloud.prepareImport(state('final-check'),'QA');let snapshotChecked=false,finalDenied=false;
  f.intercept((url,init)=>{
   if(url==='/api/v1/finance/snapshot'&&init?.method==='GET'){snapshotChecked=true;return undefined;}
   if(snapshotChecked&&url==='/api/capabilities'){finalDenied=true;if(failure==='network')throw new TypeError('SYNTHETIC_FINAL_AUTH_OFFLINE');return Response.json({error:{message:'Synthetic expired final auth'}},{status:401});}
   return undefined;
  });
  await assert.rejects(f.cloud.confirmImport(ticket));assert.equal(snapshotChecked,true);assert.equal(finalDenied,true);assert.equal(f.storage.getItem(ticket.slot),null);assert.equal(f.storage.getItem(`folego-cloud-v2:${A}:pending`),null);assert.equal(f.calls.filter(call=>call.method==='PUT').length,0);
 });
 test('failed preflight preserves both matching and different copies already occupying the destination',async()=>{
  for(const matching of [true,false]){const f=clientFixture();await f.cloud.refresh();const ticket=f.cloud.prepareImport(state('preserve-existing'),'QA'),raw=matching?ticket.backup:'PREEXISTING_OTHER_BACKUP_RAW';f.storage.setItem(ticket.slot,raw);
   f.intercept((url,init)=>{if(url==='/api/v1/finance/snapshot'&&init?.method==='GET')throw new TypeError('SYNTHETIC_PREFLIGHT_OFFLINE');return undefined;});
   await assert.rejects(f.cloud.confirmImport(ticket));assert.equal(f.storage.getItem(ticket.slot),raw);assert.equal(f.calls.filter(call=>call.method==='PUT').length,0);assert.equal(f.storage.getItem(`folego-cloud-v2:${A}:pending`),null);
  }
 });
 test('uncertain PUT keeps the exact import backup and durable pending for reconciliation',async()=>{
  const f=clientFixture();await f.cloud.refresh();const ticket=f.cloud.prepareImport(state('uncertain-import'),'QA');let attempted:string|undefined;
  f.intercept((_url,init)=>{if(init?.method==='PUT'){attempted=String(init.body);throw new TypeError('SYNTHETIC_LOST_ACK');}return undefined;});
  await assert.rejects(f.cloud.confirmImport(ticket));assert.equal(f.calls.filter(call=>call.method==='PUT').length,1);assert.equal(f.storage.getItem(ticket.slot),ticket.backup);
  const pending=f.storage.getItem(`folego-cloud-v2:${A}:pending`);assert.ok(pending);assert.equal(JSON.parse(pending).body,attempted);assert.equal(f.cloud.current?.revision,1);
 });
 test('successful PUT retains backup after pending clears even when cache remember hits quota',async()=>{
  const f=clientFixture();await f.cloud.refresh();const ticket=f.cloud.prepareImport(state('accepted-remember-failed'),'QA'),cacheKey=`folego-cloud-v2:${A}`,original=f.storage.setItem.bind(f.storage),before=f.storage.getItem(cacheKey);let accepted=false;
  f.intercept((_url,init)=>{if(init?.method==='PUT')accepted=true;return undefined;});f.storage.setItem=(key,value)=>{if(accepted&&key===cacheKey)throw new DOMException('Synthetic cache quota','QuotaExceededError');original(key,value);};
  await f.cloud.confirmImport(ticket);assert.equal(accepted,true);assert.equal(f.calls.filter(call=>call.method==='PUT').length,1);assert.equal(f.storage.getItem(`folego-cloud-v2:${A}:pending`),null);assert.equal(f.storage.getItem(ticket.slot),ticket.backup);assert.equal(f.storage.getItem(cacheKey),before);assert.equal(f.cloud.current?.revision,2);assert.deepEqual(f.cloud.state,state('accepted-remember-failed'));assert.match(f.cloud.cacheWarning,/cópia/);
 });
 test('successful PUT retains backup when a post-ACK notification throws with pending already absent',async()=>{
  let armed=false;const notificationError=new Error('SYNTHETIC_POST_ACK_NOTIFICATION');
  const f:ReturnType<typeof clientFixture>=clientFixture(new QuotaStorage(),()=>{if(armed&&f.cloud.status==='ready'&&f.cloud.current?.revision===2)throw notificationError;});
  await f.cloud.refresh();const ticket=f.cloud.prepareImport(state('accepted-notify-failed'),'QA');armed=true;
  await assert.rejects(f.cloud.confirmImport(ticket),error=>error===notificationError);assert.equal(f.calls.filter(call=>call.method==='PUT').length,1);assert.equal(f.storage.getItem(`folego-cloud-v2:${A}:pending`),null);assert.equal(f.storage.getItem(ticket.slot),ticket.backup);assert.equal(f.cloud.current?.revision,2);assert.deepEqual(f.cloud.state,state('accepted-notify-failed'));
 });
});
