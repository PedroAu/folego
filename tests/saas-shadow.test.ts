import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash,randomUUID } from 'node:crypto';
import { LocalSaasDatabase,applyLocalSaasMigrations } from '../src/saas-cli.ts';
import { resolveAccount } from '../server/saas/identity.ts';
import { emptyState } from '../src/core.ts';
import { handleSaasRequest } from '../server/saas/api.ts';
import { handleCloudRequest } from '../server/cloud.ts';
import { migrationPreflight,migrateLegacy,verifyMigration,rollbackMigration } from '../server/saas/migration.ts';
import type { Row,CloudDatabase } from '../server/saas/types.ts';
const FLAGS={readEnabled:true,writeEnabled:true,shadowWriteEnabled:true};
async function fixture(){
 const db=new LocalSaasDatabase();await applyLocalSaasMigrations(db);
 const identity={provider:'chatgpt-sites',subject:'synthetic-shadow-owner'},account=await resolveAccount(db,identity,{allowProvision:true});
 const context={db,flags:FLAGS,identityProvider:{verify:async()=>identity},limiter:{consume:async()=>({allowed:true as const})}};
 const call=(route:string,method='GET',body?:Row)=>handleSaasRequest(new Request(`https://shadow.fixture/api/v1/finance/${route}`,{method,headers:body?{Origin:'https://shadow.fixture','X-Finance-App':'1','Content-Type':'application/json'}:{},...(body?{body:JSON.stringify(body)}:{})}),context);
 const cloud=(route:string,method='GET',body?:Row)=>handleCloudRequest(new Request(`https://shadow.fixture/api/cloud/${route}`,{method,headers:body?{Origin:'https://shadow.fixture','X-Finance-App':'1','Content-Type':'application/json'}:{},...(body?{body:JSON.stringify(body)}:{})}),{db,userId:identity.subject,saas:context});
 const save=(baseRevision:number)=>({expectedAccountId:account.accountId,baseRevision,mutationId:randomUUID(),reason:'save',snapshot:Object.fromEntries(Object.entries(emptyState()).reverse())});
 const legacy=(body:Row)=>{const b:Row={...body,expectedUserId:identity.subject};delete b.expectedAccountId;return b;};
 const audit=()=>({operator:'shadow-fixture',reason:'SYNTHETIC_TEST',correlationId:randomUUID()});
 return{db,identity,account,context,call,cloud,save,legacy,audit};
}
async function body(response:Response){const data=await response.json() as Row;assert.equal(response.status,200,JSON.stringify(data));return data;}
function snapshot(db:LocalSaasDatabase){return ['account_current','account_history','account_mutations','account_mutation_protocols','cloud_current','cloud_history','cloud_mutations','migration_ledger'].map(table=>db.sqlite.prepare(`SELECT * FROM ${table} ORDER BY 1,2`).all());}

test('atomic shadow preserves raw legacy hash, canonical retry and provenance across rollback/new legacy/remigration',async()=>{
 const f=await fixture();try{
  const operation=f.save(0);assert.equal((await body(await f.call('snapshot','PUT',operation))).revision,1);
  const primary=f.db.sqlite.prepare('SELECT * FROM account_mutations').get() as Row;
  const mapping=f.db.sqlite.prepare('SELECT * FROM account_mutation_protocols').get() as Row;
  const expected=createHash('sha256').update(JSON.stringify({kind:'save',expectedUserId:f.identity.subject,baseRevision:0,snapshot:operation.snapshot,reason:'save'})).digest('hex');
  assert.equal(mapping.legacy_request_hash,expected);assert.equal(mapping.account_request_hash,primary.request_hash);
  const immutable=snapshot(f.db);
  await body(await f.call('snapshot','PUT',{...operation,snapshot:Object.fromEntries(Object.entries(operation.snapshot).reverse())}));
  await body(await f.cloud('snapshot','PUT',f.legacy(operation)));assert.deepEqual(snapshot(f.db),immutable);
  const proof=await verifyMigration(f.db,f.identity,f.account);assert.equal(proof.manifest.algorithm,'canonical-shadow-v1');assert.equal(proof.manifest.generation,1);
  await rollbackMigration(f.db,f.identity,f.account,f.audit());
  await body(await f.cloud('snapshot','PUT',f.legacy(operation)));
  const next=f.legacy(f.save(1));assert.equal((await body(await f.cloud('snapshot','PUT',next))).revision,2);
  assert.equal(f.db.sqlite.prepare('SELECT data_generation FROM migration_ledger').get()?.data_generation,2);
  const preflight=await migrationPreflight(f.db,f.identity,f.account);
  await migrateLegacy(f.db,f.identity,f.account,{accountId:f.account.accountId,manifestHash:preflight.hash,backupVerified:true});
  assert.deepEqual(f.db.sqlite.prepare('SELECT * FROM account_mutation_protocols').get(),mapping);
  assert.equal(f.db.sqlite.prepare('SELECT * FROM account_mutations WHERE mutation_id=?').get(operation.mutationId)?.request_hash,primary.request_hash);
  assert.equal((await body(await f.call('snapshot','PUT',operation))).revision,1);
 }finally{f.db.close();}
});

test('sidecar SQL fault rolls back both histories/receipts/current and generation; retry then succeeds once',async()=>{
 const f=await fixture();try{
  await body(await f.call('snapshot'));const baseline=snapshot(f.db),operation=f.save(0);
  f.db.sqlite.exec("CREATE TRIGGER fail_mapping BEFORE INSERT ON account_mutation_protocols BEGIN SELECT RAISE(ABORT,'PRIVATE_SQL_SENTINEL');END");
  const failed=await f.call('snapshot','PUT',operation);assert.equal(failed.status,503);assert.equal((await failed.text()).includes('PRIVATE_SQL_SENTINEL'),false);assert.deepEqual(snapshot(f.db),baseline);
  f.db.sqlite.exec('DROP TRIGGER fail_mapping');assert.equal((await body(await f.call('snapshot','PUT',operation))).revision,1);
  assert.equal(f.db.sqlite.prepare('SELECT data_generation FROM migration_ledger').get()?.data_generation,1);
  assert.equal(f.db.sqlite.prepare('SELECT count(*) AS n FROM account_mutation_protocols').get()?.n,1);
  assert.equal(f.db.sqlite.prepare('PRAGMA foreign_key_check').all().length,0);
 }finally{f.db.close();}
});

test('same UUID concurrent retry has one generation and mapping; save and restore receipts survive history pruning',async()=>{
 const f=await fixture();try{
  const first=f.save(0);const responses=await Promise.all([f.call('snapshot','PUT',first),f.call('snapshot','PUT',first)]);for(const response of responses)await body(response);
  const restore={expectedAccountId:f.account.accountId,baseRevision:1,restoreRevision:1,mutationId:randomUUID()};await body(await f.call('restore','POST',restore));
  for(let revision=2;revision<53;revision++)await body(await f.call('snapshot','PUT',f.save(revision)));
  for(const[route,operation]of [['snapshot',first],['restore',restore]] as const){const replay=await f.call(route,route==='restore'?'POST':'PUT',operation);assert.equal(replay.status,409);assert.equal(((await replay.json()) as {error:{code:string}}).error.code,'MUTATION_RESULT_PRUNED');}
  for(const table of ['cloud_history','account_history'])assert.equal(f.db.sqlite.prepare(`SELECT count(*) AS n FROM ${table}`).get()?.n,50);
  assert.equal(f.db.sqlite.prepare('SELECT count(*) AS n FROM account_mutation_protocols').get()?.n,53);assert.equal(f.db.sqlite.prepare('SELECT data_generation FROM migration_ledger').get()?.data_generation,53);
  await rollbackMigration(f.db,f.identity,f.account,f.audit());
  const receipt=f.db.sqlite.prepare('SELECT * FROM account_mutations WHERE mutation_id=?').get(restore.mutationId) as Row;
  assert.equal(receipt.hash_version,'account-v1');assert.equal((await f.cloud('restore','POST',f.legacy(restore))).status,409);
 }finally{f.db.close();}
});

test('pure legacy51 migration, save/restore retry and CAS loss never prune; next new legacy effect prunes and increments once',async()=>{
 const f=await fixture();try{
  const saved:Row[]=[];const json=JSON.stringify(emptyState()),now='2026-10-20T15:00:00.000Z';
  for(let revision=1;revision<=51;revision++){
   const id=randomUUID(),restore=revision===51;
   const payload=restore?{kind:'restore',expectedUserId:f.identity.subject,baseRevision:50,restoreRevision:1}:{kind:'save',expectedUserId:f.identity.subject,baseRevision:revision-1,snapshot:emptyState(),reason:'save'};
   const hash=createHash('sha256').update(JSON.stringify(payload)).digest('hex');
   f.db.sqlite.prepare('INSERT INTO cloud_history VALUES(?,?,?,?,?)').run(f.identity.subject,revision,json,now,restore?'restore':'save');
   f.db.sqlite.prepare('INSERT INTO cloud_mutations VALUES(?,?,?,?,?)').run(f.identity.subject,id,hash,revision,now);
   saved.push(restore?{expectedUserId:f.identity.subject,baseRevision:50,restoreRevision:1,mutationId:id}:{expectedUserId:f.identity.subject,baseRevision:revision-1,snapshot:emptyState(),reason:'save',mutationId:id});
   if(revision===51)f.db.sqlite.prepare('INSERT INTO cloud_current VALUES(?,?,?,?,?,?)').run(f.identity.subject,revision,json,now,id,hash);
  }
  const source=await migrationPreflight(f.db,f.identity,f.account);
  await migrateLegacy(f.db,f.identity,f.account,{accountId:f.account.accountId,manifestHash:source.hash,backupVerified:true});
  const v1Retry:Row={...saved[0],expectedAccountId:f.account.accountId};delete v1Retry.expectedUserId;
  const before=snapshot(f.db);
  assert.equal((await body(await f.call('snapshot','PUT',v1Retry))).revision,1);
  assert.equal((await f.call('snapshot','PUT',f.save(0))).status,409);assert.deepEqual(snapshot(f.db),before);
  await rollbackMigration(f.db,f.identity,f.account,f.audit());
  const afterRollback=snapshot(f.db);
  assert.equal((await body(await f.cloud('snapshot','PUT',saved[0]))).revision,1);
  assert.equal((await body(await f.cloud('restore','POST',saved[50]))).revision,51);
  assert.equal((await f.cloud('snapshot','PUT',f.legacy(f.save(0)))).status,409);assert.deepEqual(snapshot(f.db),afterRollback);
  await body(await f.cloud('snapshot','PUT',f.legacy(f.save(51))));
  assert.equal(f.db.sqlite.prepare('SELECT count(*) AS n FROM cloud_history').get()?.n,50);
  assert.equal(f.db.sqlite.prepare('SELECT count(*) AS n FROM account_history').get()?.n,51);
  assert.equal(f.db.sqlite.prepare('SELECT data_generation FROM migration_ledger').get()?.data_generation,1);
  const updated=await migrationPreflight(f.db,f.identity,f.account);
  await migrateLegacy(f.db,f.identity,f.account,{accountId:f.account.accountId,manifestHash:updated.hash,backupVerified:true});
  assert.equal(f.db.sqlite.prepare('SELECT count(*) AS n FROM account_history').get()?.n,50);
 }finally{f.db.close();}
});

test('legacy SQL authority assertion rolls back an in-batch suspension after current update',async()=>{
 const f=await fixture();try{
  await body(await f.call('snapshot','PUT',f.save(0)));await rollbackMigration(f.db,f.identity,f.account,f.audit());
  const baseline=snapshot(f.db);
  f.db.sqlite.exec(`CREATE TRIGGER suspend_during_legacy AFTER UPDATE ON cloud_current BEGIN UPDATE accounts SET status='suspended'; END`);
  const result=await f.cloud('snapshot','PUT',f.legacy(f.save(1)));assert.equal(result.status,503);
  assert.deepEqual(snapshot(f.db),baseline);assert.equal(f.db.sqlite.prepare('SELECT status FROM accounts').get()?.status,'active');
 }finally{f.db.close();}
});

for(const ledger of ['absent','rolled_back'] as const)for(const route of ['snapshot','history'])test(`legacy ${route} read rechecks suspension transactionally when ledger is ${ledger}`,async()=>{
 const f=await fixture();try{
  if(ledger==='rolled_back'){await body(await f.call('snapshot','PUT',f.save(0)));await rollbackMigration(f.db,f.identity,f.account,f.audit());}
  else await body(await f.cloud('snapshot','PUT',f.legacy(f.save(0))));
  let interrupted=false;
  const wrapped:CloudDatabase={prepare:f.db.prepare.bind(f.db),batch:async statements=>{
   if(!interrupted){interrupted=true;f.db.sqlite.prepare("UPDATE accounts SET status='suspended' WHERE id=?").run(f.account.accountId);}
   return f.db.batch(statements);
  }};
  const response=await handleCloudRequest(new Request(`https://shadow.fixture/api/cloud/${route}`),{db:wrapped,userId:f.identity.subject,saas:{...f.context,db:wrapped}});
  assert.equal(interrupted,true);assert.equal(response.status,503);assert.equal((await response.text()).includes('snapshot'),false);
 }finally{f.db.close();}
});
