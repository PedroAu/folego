import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {drizzle} from 'drizzle-orm/d1';
import {migrate} from 'drizzle-orm/d1/migrator';
import {handleSaasRequest} from '../server/saas/api.ts';
import type {CloudDatabase,Row,SqlValue} from '../server/saas/types.ts';
import {emptyState} from '../src/core.ts';

const {createV1FixtureState,SYNTHETIC_IDENTITIES}=await import(new URL('./helpers/saas-hosted-v1-fixtures.mjs',import.meta.url).href);
// Independent reference schema: full column list and SQL PK order, not imported from the observer.
const REFERENCE=[
 {name:'accounts',columns:['id','status','locale','currency','timezone','created_at','updated_at'],pk:['id']},
 {name:'auth_identities',columns:['id','account_id','provider','subject','email_verified','created_at','updated_at'],pk:['id']},
 {name:'account_current',columns:['account_id','revision','snapshot','updated_at','mutation_id','request_hash'],pk:['account_id']},
 {name:'account_history',columns:['account_id','revision','snapshot','updated_at','reason'],pk:['account_id','revision']},
 {name:'account_mutations',columns:['account_id','mutation_id','request_hash','revision','updated_at','hash_version'],pk:['account_id','mutation_id']},
 {name:'account_mutation_protocols',columns:['account_id','mutation_id','legacy_key','mapping_version','account_request_hash','legacy_request_hash','revision','updated_at'],pk:['account_id','mutation_id']},
 {name:'migration_ledger',columns:['migration_name','legacy_key','account_id','state','run_id','manifest','source_hash','target_hash','updated_at','rollback_audit','shadow_state','data_generation'],pk:['migration_name','legacy_key']},
 {name:'rate_limit_buckets',columns:['bucket_key','hits','expires_at'],pk:['bucket_key']},
 {name:'cloud_current',columns:['user_id','revision','snapshot','updated_at','mutation_id','request_hash'],pk:['user_id']},
 {name:'cloud_history',columns:['user_id','revision','snapshot','updated_at','reason'],pk:['user_id','revision']},
 {name:'cloud_mutations',columns:['user_id','mutation_id','request_hash','revision','updated_at'],pk:['user_id','mutation_id']},
];
const FINANCIAL=['account_current','account_history','account_mutations','account_mutation_protocols','cloud_current','cloud_history','cloud_mutations'];
type Query={sql:string;values:SqlValue[]};
type TableDigest={count:number|null;digest:string|null;present:boolean;labels?:Record<string,{count:number;digest:string}>};
type DigestResult={financial:{tables:Record<string,TableDigest>;labels:Record<string,{tables:Record<string,TableDigest>;digest:string}>};authority:{tables:Record<string,TableDigest>};operational:{tables:Record<string,TableDigest>};cost:{queryCount:number;rowsRead:number;maxRowBytes:number}};
const digest=(bytes:Uint8Array|string)=>createHash('sha256').update(bytes).digest();
function referenceHash(table:string,rows:Row[]){
 const chunks:Buffer[]=[Buffer.from('folego-h6-table-v1\0')],name=Buffer.from(table),nameLength=Buffer.alloc(2),count=Buffer.alloc(8);nameLength.writeUInt16BE(name.length);count.writeBigUInt64BE(BigInt(rows.length));chunks.push(nameLength,name,count);
 for(const row of rows){const json=Buffer.from(JSON.stringify(Object.fromEntries(Object.entries(row).sort(([a],[b])=>a.localeCompare(b))))),length=Buffer.alloc(8);length.writeBigUInt64BE(BigInt(json.length));chunks.push(digest(Buffer.concat([Buffer.from('folego-h6-row-v1\0'),length,json])));}
 return digest(Buffer.concat(chunks)).toString('hex');
}
async function smallReference(db:CloudDatabase){
 const present=new Set((await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).results!.map(row=>row.name));
 let upperBound=2,first=true;
 // JSON objects/arrays, keys, colons, commas, null and numeric text are included BEFORE any full fetch.
 for(const table of REFERENCE.filter(table=>present.has(table.name))){
  const objectOverhead=2+table.columns.length-1+table.columns.reduce((sum,column)=>sum+Buffer.byteLength(JSON.stringify(column))+1,0);
  const values=table.columns.map(column=>`CASE WHEN ${column} IS NULL THEN 4 WHEN typeof(${column}) IN ('integer','real') THEN 32 ELSE 2+6*length(CAST(${column} AS BLOB)) END`).join('+');
  const summary=await db.prepare(`SELECT COUNT(*) AS n,COALESCE(SUM(${objectOverhead}+${values}),0) AS bytes FROM ${table.name}`).first<{n:number;bytes:number}>();
  upperBound+=(first?0:1)+Buffer.byteLength(JSON.stringify(table.name))+1+2+Math.max(0,summary!.n-1)+summary!.bytes;first=false;
 }
 assert.ok(Number.isSafeInteger(upperBound));if(upperBound>256*1024)throw new Error('Reference JSON budget exceeds 256 KiB');
 const rows:Record<string,Row[]>={};for(const table of REFERENCE.filter(table=>present.has(table.name)))rows[table.name]=(await db.prepare(`SELECT * FROM ${table.name} ORDER BY ${table.pk.join(',')}`).all()).results!;
 assert.ok(Buffer.byteLength(JSON.stringify(rows))<=upperBound);return {rows,upperBound};
}
async function fixture(){
 const directory=await mkdtemp(join(tmpdir(),'folego-h6-small-'));
 const mf=new Miniflare(convertV4MiniflareOptions({host:'127.0.0.1',port:0,inspectorPort:0,telemetry:{enabled:false},unsafeDevRegistryPath:join(directory,'registry'),resourcePersistencePath:join(directory,'state'),resourceTmpPath:join(directory,'tmp'),workers:[{name:'h6-small',unsafeRegisterWorker:false,modules:true,script:'export default {fetch(){return new Response("Private H6 test",{status:403})}}',compatibilityDate:'2026-10-01',d1Databases:{DB:'h6-small'},outboundService:()=>new Response('Denied',{status:403})}]}));
 const db=await mf.getD1Database('DB','h6-small');await migrate(drizzle(db),{migrationsFolder:'drizzle'});
 let active=0,barrier=false,closed=false,maintenance=false,ends=0;
 const queries:Query[]=[],counters={requests:0,outboundDenied:0,outboundCanaryHits:0,realNetwork:0,statuses:{}};
 let beforeQuery:((query:Query)=>Promise<void>)|undefined;
 const statement=(sql:string,values:SqlValue[]=[])=>({
  bind:(...bound:SqlValue[])=>statement(sql,bound),
  all:async()=>{const query={sql,values};queries.push(query);await beforeQuery?.(query);return await db.prepare(sql).bind(...values).all();},
  first:async()=>{const query={sql,values};queries.push(query);await beforeQuery?.(query);return await db.prepare(sql).bind(...values).first();},
 });
 const settings={flags:{read:true,write:true,shadow:true},policy:Object.fromEntries(['admission','health','auth','read','mutation','restore'].map(key=>[key,{limit:100,windowMs:1000000}])),bank:'none'};
 const observer=createV1FixtureState({initial:settings,getDb:()=>({prepare:statement}),getActive:()=>active,isClosed:()=>closed,sessions:new Map(),tables:REFERENCE.map(table=>table.name),counters,refreshRuntime:async()=>{},hasBoundaryBarrier:()=>barrier,beginMaintenance:()=>{if(maintenance||active)throw new Error('Maintenance unavailable');maintenance=true;},endMaintenance:()=>{assert.equal(maintenance,true);maintenance=false;ends++;}});
 const call=async(label:'A'|'B',path:string,method='GET',body?:Row)=>{
  if(maintenance)return new Response('Maintenance admission blocked',{status:503});active++;counters.requests++;
  try{return await handleSaasRequest(new Request(`https://h6-small.invalid/api/v1/${path}`,{method,headers:{Origin:'https://h6-small.invalid','X-Finance-App':'1','Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),{db:db as unknown as CloudDatabase,flags:{readEnabled:true,writeEnabled:true,shadowWriteEnabled:true},identityProvider:{verify:async()=>({provider:'chatgpt-sites',subject:SYNTHETIC_IDENTITIES[label]})},allowProvision:true,limiter:{consume:async()=>({allowed:true as const})}});}
  finally{active--;}
 };
 return {db:db as unknown as CloudDatabase,sqlDb:db,observer,queries,counters,call,get maintenance(){return maintenance;},get ends(){return ends;},setActive:(value:number)=>{active=value;},setBarrier:(value:boolean)=>{barrier=value;},setClosed:(value:boolean)=>{closed=value;},setBefore:(fn:typeof beforeQuery)=>{beforeQuery=fn;},close:async()=>{observer.close();await mf.dispose();await rm(directory,{recursive:true,force:true});}};
}
async function accepted(response:Response){const body=await response.json() as Row;assert.equal(response.status,200,JSON.stringify(body));return body;}
function flattened(result:DigestResult){return {...result.financial.tables,...result.authority.tables,...result.operational.tables};}

test('H6 bounded D1 observer: empty, A/B save/replay/restore equivalence and same-size fault',async()=>{
 const f=await fixture();try{
  assert.equal(typeof f.observer.observeCapacity,'function');assert.equal(typeof f.observer.digestCapacityRows,'function');
  const knownAccounts:Record<string,string>={};
  const compare=async()=>{
   const reference=await smallReference(f.db),full=await f.observer.observe(),offset=f.queries.length,capacity=await f.observer.observeCapacity(),capQueries=f.queries.slice(offset);assert.ok(capQueries.every(q=>!q.sql.includes('SELECT *')));assert.equal(capacity.cost.queryCount,capQueries.length);
   const start=f.queries.length,hashed=await f.observer.digestCapacityRows() as DigestResult,queries=f.queries.slice(start);assert.equal(hashed.cost.queryCount,queries.length);assert.ok(queries.filter(q=>q.sql.includes('ORDER BY')).every(q=>/LIMIT 1$/.test(q.sql)&&!q.sql.includes('SELECT *')));
   for(const table of REFERENCE){
    assert.equal(flattened(hashed)[table.name].digest,referenceHash(table.name,reference.rows[table.name]));const group=FINANCIAL.includes(table.name)?capacity.financial.tables:table.name==='rate_limit_buckets'?capacity.operational.tables:capacity.authority.tables,summary=group[table.name],rows=reference.rows[table.name];assert.equal(summary.count,full.tables[table.name].count);
    const scalarProof=(actual:Record<string,number|null>,subset:Row[])=>{assert.equal(actual.count,subset.length);if(table.columns.includes('revision')){const revisions=subset.map(row=>Number(row.revision));assert.equal(actual.minRevision,revisions.length?Math.min(...revisions):null);assert.equal(actual.maxRevision,revisions.length?Math.max(...revisions):null);}if(table.columns.includes('snapshot'))assert.equal(actual.snapshotBytes,subset.reduce((sum,row)=>sum+Buffer.byteLength(String(row.snapshot)),0));};
    scalarProof(summary,rows);if(table.name!=='rate_limit_buckets')for(const who of ['A','B']){const owner=table.name.startsWith('cloud_')?'user_id':table.name==='accounts'?'id':'account_id',id=owner==='user_id'?SYNTHETIC_IDENTITIES[who]:knownAccounts[who];scalarProof(summary.labels[who],rows.filter(row=>row[owner]===id));}
   }
   assert.equal(hashed.cost.rowsRead,Object.values(reference.rows).reduce((n,rows)=>n+rows.length,0));assert.equal(hashed.cost.queryCount,36+hashed.cost.rowsRead);assert.equal(hashed.cost.maxRowBytes,Math.max(0,...Object.values(reference.rows).flatMap(rows=>rows.map(row=>Buffer.byteLength(JSON.stringify(Object.fromEntries(Object.entries(row).sort(([a],[b])=>a.localeCompare(b)))))))));assert.deepEqual(capacity.authority.generations,full.authority.generations);return {capacity,hashed,reference,full};
  };
  const empty=await compare();assert.equal(empty.hashed.cost.rowsRead,0);assert.equal(empty.hashed.cost.maxRowBytes,0);assert.equal(empty.hashed.cost.queryCount,36);assert.equal(empty.capacity.cost.queryCount,14);
  const accounts={A:String((await accepted(await f.call('A','account'))).accountId),B:String((await accepted(await f.call('B','account'))).accountId)};
  Object.assign(knownAccounts,accounts);
  const operation=(label:'A'|'B',baseRevision:number,marker:string)=>({expectedAccountId:accounts[label],baseRevision,mutationId:randomUUID(),reason:'save',snapshot:{...emptyState(),transactions:[{id:randomUUID(),description:marker,amountCents:1234,type:'income',date:'2026-10-20',category:'Renda',source:'manual'}]}});
  await compare();await f.sqlDb.prepare('INSERT INTO rate_limit_buckets VALUES(?,?,?),(?,?,?)').bind('H6_BUCKET_A',2,1,'H6_BUCKET_B',3,1).run();const operational=await f.observer.observeCapacity();assert.equal(operational.operational.tables.rate_limit_buckets.count,2);assert.equal(operational.operational.tables.rate_limit_buckets.hits,5);assert.ok(!JSON.stringify(operational).includes('H6_BUCKET'));const a1=operation('A',0,'H6_A'),b1=operation('B',0,'H6_B'),a2=operation('A',1,'H6_A2');
  for(const[label,body]of [['A',a1],['B',b1],['A',a2]] as const)await accepted(await f.call(label,'finance/snapshot','PUT',body));
  const beforeReplay=await compare();assert.equal((await accepted(await f.call('A','finance/snapshot','PUT',a2))).revision,2);const afterReplay=await compare();assert.deepEqual(afterReplay.hashed.financial,beforeReplay.hashed.financial);assert.deepEqual(afterReplay.hashed.authority,beforeReplay.hashed.authority);
  const restored=await accepted(await f.call('A','finance/restore','POST',{expectedAccountId:accounts.A,baseRevision:2,restoreRevision:1,mutationId:randomUUID()}));assert.equal(restored.revision,3);assert.equal((restored.snapshot as ReturnType<typeof emptyState>).transactions[0].description,'H6_A');const state=await compare();assert.deepEqual(state.hashed.financial.labels.B,beforeReplay.hashed.financial.labels.B);assert.deepEqual(state.capacity.financial.labels.B,beforeReplay.capacity.financial.labels.B);
  for(const table of ['account_history','account_mutations','account_mutation_protocols','cloud_history','cloud_mutations']){assert.equal(state.capacity.financial.tables[table].count,4);assert.equal(state.capacity.financial.tables[table].labels.A.count,3);assert.equal(state.capacity.financial.tables[table].labels.B.count,1);}
  assert.equal(state.capacity.authority.generations.A,3);assert.equal(state.capacity.authority.generations.B,1);assert.equal(state.capacity.financial.tables.account_current.labels.A.maxRevision,3);assert.equal(state.capacity.financial.tables.account_current.labels.B.maxRevision,1);
  assert.equal(state.capacity.authority.tables.migration_ledger.states.verified,2);assert.equal(state.capacity.authority.tables.migration_ledger.shadowStates.unverified,2);assert.equal(state.capacity.authority.tables.migration_ledger.shadowStates.consistent,0);assert.equal(state.capacity.authority.tables.migration_ledger.minDataGeneration,1);assert.equal(state.capacity.authority.tables.migration_ledger.maxDataGeneration,3);assert.ok(state.reference.rows.account_mutations.every(row=>row.hash_version==='account-v1'));assert.ok(state.reference.rows.account_mutation_protocols.every(row=>row.mapping_version==='account-legacy-v1'));
  for(const label of ['A','B'])for(const table of FINANCIAL){const descriptor=REFERENCE.find(item=>item.name===table)!,owner=table.startsWith('cloud_')?'user_id':'account_id',value=owner==='user_id'?SYNTHETIC_IDENTITIES[label]:accounts[label as 'A'|'B'];const rows=state.reference.rows[table].filter(row=>row[owner]===value);assert.equal(state.hashed.financial.labels[label].tables[table].digest,referenceHash(descriptor.name,rows));}
  const original=await f.db.prepare('SELECT snapshot FROM account_current WHERE account_id=?').bind(accounts.A).first<{snapshot:string}>(),metadataBefore=await f.db.prepare('SELECT account_id,revision,updated_at,mutation_id,request_hash,length(CAST(snapshot AS BLOB)) AS bytes FROM account_current WHERE account_id=?').bind(accounts.A).first();await f.sqlDb.prepare('UPDATE account_current SET snapshot=? WHERE account_id=?').bind(original!.snapshot.replace('H6_A','H6_Z'),accounts.A).run();assert.deepEqual(await f.db.prepare('SELECT account_id,revision,updated_at,mutation_id,request_hash,length(CAST(snapshot AS BLOB)) AS bytes FROM account_current WHERE account_id=?').bind(accounts.A).first(),metadataBefore);const changed=await compare();assert.deepEqual(changed.capacity.financial,state.capacity.financial);assert.notEqual(changed.hashed.financial.tables.account_current.digest,state.hashed.financial.tables.account_current.digest);assert.notEqual(changed.hashed.financial.labels.A.digest,state.hashed.financial.labels.A.digest);assert.deepEqual(changed.hashed.financial.labels.B,state.hashed.financial.labels.B);
  for(const table of REFERENCE.filter(table=>table.name!=='account_current'))assert.deepEqual(flattened(changed.hashed)[table.name],flattened(state.hashed)[table.name]);
  const serialized=JSON.stringify(state.capacity);assert.ok(!serialized.includes(accounts.A)&&!serialized.includes(SYNTHETIC_IDENTITIES.A)&&!serialized.includes('H6_A'));
  const keyset=f.queries.filter(q=>q.sql.includes('WHERE account_id > ? OR (account_id = ? AND revision > ?)'));assert.ok(keyset.length>0);assert.ok(keyset.every(q=>q.values[0]===q.values[1]&&typeof q.values[2]==='number'));
 }finally{await f.close();}
});

test('H6 maintenance covers awaits, rejects reentrancy/admission/barriers and releases on error/close',async()=>{
 const f=await fixture();try{
  let entered!:()=>void,release!:()=>void;const gate=new Promise<void>(yes=>{release=yes;}),ready=new Promise<void>(yes=>{entered=yes;});let held=false;
  f.setBefore(async()=>{assert.equal(f.maintenance,true);if(!held){held=true;entered();await gate;}});
  const pending=f.observer.digestCapacityRows();await ready;assert.equal((await f.call('A','account')).status,503);await assert.rejects(f.observer.observeCapacity(),/maintenance|reentrant/i);await assert.rejects(f.observer.reconfigure({bank:'none'}),/maintenance/i);await assert.rejects(f.observer.setAccountStatus('A','suspended'),/maintenance/i);assert.equal(f.maintenance,true);assert.equal(f.ends,0);release();await pending;assert.equal(f.maintenance,false);assert.equal(f.ends,1);
  f.setBefore(async()=>{throw new Error('Injected query failure');});await assert.rejects(f.observer.observeCapacity());assert.equal(f.maintenance,false);assert.equal(f.ends,2);f.setBefore(undefined);
  f.setActive(1);await assert.rejects(f.observer.observeCapacity());f.setActive(0);f.setBarrier(true);await assert.rejects(f.observer.digestCapacityRows());assert.equal(f.maintenance,false);f.setBarrier(false);f.setClosed(true);await assert.rejects(f.observer.observeCapacity(),/closed/i);f.setClosed(false);
  f.counters.realNetwork=1;await assert.rejects(f.observer.digestCapacityRows(),/egress/i);assert.equal(f.maintenance,false);
 }finally{await f.close();}
});

test('H6 reference prechecks conservative JSON overhead before SELECT star and rejects foreign owners',async()=>{
 const f=await fixture();try{
  const reference=await smallReference(f.db);assert.equal(reference.upperBound,2+REFERENCE.reduce((sum,t,index)=>sum+(index?1:0)+Buffer.byteLength(JSON.stringify(t.name))+1+2,0));
  await f.sqlDb.prepare('INSERT INTO rate_limit_buckets(bucket_key,hits,expires_at) VALUES(?,?,?)').bind('\\'.repeat(44000),1,1).run();let fullFetches=0;
  const watched={prepare:(sql:string)=>{if(/SELECT \*/.test(sql))fullFetches++;return f.db.prepare(sql);},batch:f.db.batch.bind(f.db)};
  await assert.rejects(smallReference(watched),/256 KiB/);assert.equal(fullFetches,0);await f.sqlDb.prepare('DELETE FROM rate_limit_buckets').run();
  await f.sqlDb.prepare('INSERT INTO cloud_current VALUES(?,?,?,?,?,?)').bind('FOREIGN_SYNTHETIC_OWNER',1,JSON.stringify(emptyState()),'2026-10-20T00:00:00Z',randomUUID(),'0'.repeat(64)).run();await assert.rejects(f.observer.observeCapacity(),/owner/i);await assert.rejects(f.observer.digestCapacityRows(),/owner/i);assert.equal(f.maintenance,false);
 }finally{await f.close();}
});

test('H6 schema absence, count drift, provider barriers and closure during await fail finitely',async()=>{
 const f=await fixture();try{
  await f.sqlDb.prepare('DROP TABLE account_mutation_protocols').run();const capacity=await f.observer.observeCapacity(),digests=await f.observer.digestCapacityRows() as DigestResult;assert.deepEqual(capacity.financial.tables.account_mutation_protocols,{present:false,count:null});assert.deepEqual(digests.financial.tables.account_mutation_protocols,{present:false,count:null,digest:null});assert.equal(digests.cost.queryCount,33);
  const provider=f.observer.holdProvider('transactions:final');await assert.rejects(f.observer.observeCapacity(),/barrier/i);provider.release();
  let changed=false;f.setBefore(async query=>{if(!changed&&query.sql==='SELECT COUNT(*) AS count FROM accounts'){changed=true;await f.sqlDb.prepare('INSERT INTO accounts VALUES(?,?,?,?,?,?,?)').bind(randomUUID(),'active','pt-BR','BRL','America/Sao_Paulo','2026-10-20','2026-10-20').run();}});await assert.rejects(f.observer.digestCapacityRows(),/count changed/i);assert.equal(changed,true);assert.equal(f.maintenance,false);f.setBefore(undefined);await f.sqlDb.prepare('DELETE FROM accounts').run();
  f.setBefore(async()=>{f.setClosed(true);});await assert.rejects(f.observer.observeCapacity(),/closed/i);assert.equal(f.maintenance,false);f.setClosed(false);f.setBefore(undefined);
  f.setBefore(async()=>{f.setBarrier(true);});await assert.rejects(f.observer.digestCapacityRows(),/barrier/i);assert.equal(f.maintenance,false);f.setBarrier(false);f.setBefore(undefined);
 }finally{await f.close();}
});
