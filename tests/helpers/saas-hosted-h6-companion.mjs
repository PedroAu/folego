import assert from 'node:assert/strict';
import {ReadableStream} from 'node:stream/web';
import {mkdtemp,cp,readFile,readdir,chmod,rm} from 'node:fs/promises';
import {join,resolve,relative} from 'node:path';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {drizzle} from 'drizzle-orm/d1';
import {migrate} from 'drizzle-orm/d1/migrator';
import {canonicalHash,canonicalJson} from '../../server/saas/storage.ts';
import {createV1FixtureState} from './saas-hosted-v1-fixtures.mjs';

const TABLES=Object.freeze(['accounts','auth_identities','account_current','account_history','account_mutations','account_mutation_protocols','migration_ledger','rate_limit_buckets','cloud_current','cloud_history','cloud_mutations']);
const PHASES=Object.freeze({C0:1,C0F:1,C1:3,C2:50});
const POLICY=Object.freeze(Object.fromEntries(['admission','health','read','mutation','restore','auth'].map(name=>[name,{limit:16,windowMs:4000000000000}])));
const FLAGS=Object.freeze({read:true,write:false,shadow:false});
const DELIVERY_STAGES=Object.freeze(['RPC_COMPLETE','SEMANTIC_VALIDATED','RETURN_DTO','AFTER_SAMPLE_REQUESTED','AFTER_SAMPLE_ACK']);
const ORIGIN='https://folego-h6-companion.invalid';
const hash=value=>createHash('sha256').update(value).digest('hex');
const finiteCause=error=>{let code,errno;try{code=Object.getOwnPropertyDescriptor(error,'code')?.value;errno=Object.getOwnPropertyDescriptor(error,'errno')?.value;}catch{/* no getters/raw errors */}return {causeCode:['EACCES','EPERM','ENOENT','EEXIST','EBADF','EROFS','EMFILE','ENFILE','EIO','ENOMEM','ENOSPC','ETIMEDOUT','ERR_ASSERTION'].includes(code)?code:'FINITE_OPERATION_FAILED',errno:Number.isSafeInteger(errno)?errno:null};};
// Fresh, already closed, zero chunks: forces Miniflare async transport on every call.
const emptyRpcEnvelope=()=>new ReadableStream({start(controller){controller.close();}});
const APP_ENTRY=main=>`import {WorkerEntrypoint,RpcTarget,withEnv,waitUntil} from 'cloudflare:workers';
import compiled from ${JSON.stringify('./'+main)};
async function cancelEnvelope(envelope){
  if(!(envelope instanceof ReadableStream)||envelope.locked)throw new Error('APP_ENVELOPE');
  await envelope.cancel();
}
async function consumeEmptyEnvelope(envelope,deadline){
  if(!(envelope instanceof ReadableStream)||envelope.locked)throw new Error('APP_ENVELOPE');
  const reader=envelope.getReader();let done=false;
  try{
    if(Date.now()>=deadline)throw new Error('APP_ENVELOPE');
    const result=await reader.read();done=result.done===true;
    if(!done||result.value!==undefined||Date.now()>=deadline)throw new Error('APP_ENVELOPE');
  }finally{try{if(!done)await reader.cancel();}finally{reader.releaseLock();}}
}
class AppSession extends RpcTarget {
  #env; #next=0; #active=false; #failed=false; #closed=false;
  constructor(env){super();this.#env=env;}
  async read(secret,command,envelope){
    if(!secret||secret!==this.#env.QA_RPC_TOKEN){await cancelEnvelope(envelope);return {ok:false,status:403,code:'APP_SECRET'};}
    if(this.#env.QA_PHASE!=='C0'||this.#active||this.#failed||this.#closed||command!==['APP_READ_BEFORE','APP_READ_AFTER'][this.#next]||Date.now()>=this.#env.QA_DEADLINE){await cancelEnvelope(envelope);return {ok:false,status:409,code:'APP_STATE'};}
    this.#active=true;
    const metrics={prepare:0,first:0,all:0,batch:0,limiterBatches:0,limiterWrites:0,limiterPrunes:0,prunedRows:0};
    try{
      await consumeEmptyEnvelope(envelope,this.#env.QA_DEADLINE);
      const original=new WeakMap(),sqls=new WeakMap();
      const db={prepare:sql=>{metrics.prepare++;const wrapSql=s=>{const w={bind:(...v)=>wrapSql(s.bind(...v)),first:async(...v)=>{metrics.first++;return s.first(...v)},all:async(...v)=>{metrics.all++;return s.all(...v)}};original.set(w,s);sqls.set(w,sql);return w};return wrapSql(this.#env.DB.prepare(sql));},batch:async values=>{metrics.batch++;const limiter=values.some(v=>/INSERT INTO rate_limit_buckets/.test(sqls.get(v)||''));if(limiter){metrics.limiterBatches++;metrics.limiterWrites+=values.filter(v=>/INSERT INTO rate_limit_buckets/.test(sqls.get(v)||'')).length;metrics.limiterPrunes+=values.filter(v=>/DELETE FROM rate_limit_buckets/.test(sqls.get(v)||'')).length;}const result=await this.#env.DB.batch(values.map(v=>original.get(v)));if(limiter)for(let i=0;i<values.length;i++)if(/DELETE FROM rate_limit_buckets/.test(sqls.get(values[i])||''))metrics.prunedRows+=Number(result[i].meta?.changes??0);return result;}};
      // Exact product-only bindings in BOTH the imported env scope and fetch argument.
      const product=Object.freeze({DB:db,ASSETS:this.#env.ASSETS,FOLEGO_SAAS_V2_READ_ENABLED:this.#env.FOLEGO_SAAS_V2_READ_ENABLED,FOLEGO_SAAS_V2_WRITE_ENABLED:this.#env.FOLEGO_SAAS_V2_WRITE_ENABLED,FOLEGO_SAAS_V2_SHADOW_WRITE_ENABLED:this.#env.FOLEGO_SAAS_V2_SHADOW_WRITE_ENABLED,FOLEGO_SAAS_RATE_LIMITS:this.#env.FOLEGO_SAAS_RATE_LIMITS});
      const request=new Request('${ORIGIN}/api/cloud/snapshot',{method:'GET',headers:{Origin:'${ORIGIN}','X-Finance-App':'1','Sec-Fetch-Site':'same-origin','Sec-Fetch-Mode':'cors','Sec-Fetch-Dest':'empty',Accept:'application/json','oai-authenticated-user-id':'local_seedy','oai-authenticated-user-email':'synthetic@example.invalid'}});
      return await withEnv(product,async()=>{
        // Public current-invocation waitUntil; no expired openSession ctx is retained.
        const response=await compiled.fetch(request,product,{waitUntil});
        const bytes=new Uint8Array(await response.arrayBuffer());
        this.#next++;this.#closed=this.#next===2;
        return {ok:true,status:response.status,headers:[...response.headers],bytes,metrics};
      });
    }catch{this.#failed=true;return {ok:false,status:500,code:'APP_OPERATION',metrics};}finally{this.#active=false;}
  }
}
let sessionIssued=false;
export default class extends WorkerEntrypoint {
  fetch(){return new Response('Private QA runtime',{status:403});}
  async openSession(secret,run,phase,closure,envelope){
    if(!secret||secret!==this.env.QA_RPC_TOKEN||sessionIssued||run!==this.env.QA_RUN||phase!==this.env.QA_PHASE||phase!=='C0'||closure!==this.env.QA_CLOSURE||Date.now()>=this.env.QA_DEADLINE){await cancelEnvelope(envelope);throw new Error('APP_SESSION_REFUSED');}
    sessionIssued=true;await consumeEmptyEnvelope(envelope,this.env.QA_DEADLINE);return new AppSession(this.env);
  }
}`;

export function companionGraph(phase){
 assert.ok(Object.hasOwn(PHASES,phase));
 return ['HELLO','SEED_B',...Array(PHASES[phase]).fill('SEED_A_NEXT'),'PROVISION_PAIR',...(phase==='C0'?['APP_READ_BEFORE']:[]),'PREFLIGHT_A',...(phase==='C0'?['SECRET_MISSING','SECRET_WRONG','UNKNOWN_COMMAND','VERIFY_BEFORE_MIGRATE','MIGRATE_WITHOUT_BACKUP_CONFIRMATION','PREFLIGHT_ACCOUNT_MISMATCH']:[]),'CONFIRM_A',...(phase==='C0F'?['MIGRATE_FAULT_AFTER_COPY','VERIFY_WHILE_PREPARING','MIGRATE_WITHOUT_RESUME','RESUME_CONFIRMED_A']:['MIGRATE_A']),...(phase==='C0'?['APP_READ_AFTER']:[]),'VERIFY_A','MIGRATE_VERIFIED_A','CLOSE'];
}

async function files(root,directory=root,result={}){
 for(const entry of await readdir(directory,{withFileTypes:true})){
  const path=join(directory,entry.name);assert.equal(entry.isSymbolicLink(),false);
  if(entry.isDirectory())await files(root,path,result);else {assert.equal(entry.isFile(),true);result[relative(root,path)]=hash(await readFile(path));}
 }
 return Object.fromEntries(Object.entries(result).sort(([a],[b])=>a.localeCompare(b)));
}

// Diagnostics are a closed QA vocabulary, never caller-selected paths/SQL/error text.
export const COMPANION_BOOT_STEPS=Object.freeze([
 'VALIDATE_ARGUMENTS','INVENTORY_APP_SOURCE','VERIFY_APP_SOURCE','INVENTORY_COMPANION_SOURCE','VERIFY_COMPANION_SOURCE',
 'CREATE_FIXTURE_TEMP','CHMOD_FIXTURE_TEMP','IDENTITIES_AND_GRAPH','COPY_APP_SERVER','COPY_APP_CLIENT','COPY_DRIZZLE','COPY_COMPANION',
 'INVENTORY_COPIED_SERVER','INVENTORY_COPIED_CLIENT','VERIFY_COPIED_APP','READ_APP_CONFIG','VERIFY_APP_CONFIG','ASSEMBLE_APP_MODULES','VALIDATE_COMPANION_MODULE',
 'MINIFLARE_OPTIONS','MINIFLARE_CONSTRUCT','GET_APP_WORKER','GET_COMPANION_WORKER','GET_D1_BINDING','OPEN_COMPANION_SESSION','OPEN_APP_SESSION',
 'CREATE_DRIZZLE_ADAPTER','APPLY_DRIZZLE_FIRST','READ_JOURNAL_FIRST','APPLY_DRIZZLE_SECOND','VERIFY_JOURNAL_COUNT','READ_JOURNAL_SECOND','VERIFY_JOURNAL_REPLAY',
 'READ_SCHEMA','VERIFY_SCHEMA','READ_FOREIGN_KEYS','VERIFY_FOREIGN_KEYS','CREATE_OBSERVER','HASH_JOURNAL','HASH_SCHEMA','ASSEMBLE_PRIVATE_OPERATIONS','RETURN_FIXTURE',
]);

/** New factory, same native D1. Only finite operations and bounded observations escape its closure. */
export async function createCompanionFixture({artifact,companion,parent,phase,workDeadlineAt,expectedAppFiles,expectedCompanionFiles,closureHash,compatibility,drizzleDirectory,beforeBootFailureCleanup,afterBootFailureCleanup}){
 let bootStep='VALIDATE_ARGUMENTS',lastCompletedBootStep=null,runDir,secret,run,databaseId,sequence,tempCreationStarted=false,runtimeCreationStarted=false;
 const beginBootStep=step=>{if(bootStep!==step)lastCompletedBootStep=bootStep;bootStep=step;};
 const counters={requests:0,realNetwork:0,outboundDenied:0,outboundCanaryHits:0,statuses:{}};
 const egress=Object.fromEntries(['qa-ingress-denied','qa-app','qa-h6-companion'].map(name=>[name,{attempts:0,denied:0,canary:0}]));
 let runtime,app,worker,appSession,companionSession,db,observer,busy=null,activePromise=null,observationPromise=null,checkpointing=false,closing=false,closed=false,cursor=0,boundaries=0,baseline=null,lastAudit=null;
 const bootstrap={companionSessions:0,appSessions:0};
 const ledger=[],deliveryDiagnostics=[],appCounters={starts:0,completions:0,statuses:{}},rpc={starts:0,completions:0,rejections:0};
 const seedHashes={};
 const deadline=()=>assert.ok(Date.now()<workDeadlineAt,'WORK_DEADLINE');
 const enter=kind=>{deadline();assert.equal(closing,false);assert.equal(closed,false);assert.equal(busy,null);if(checkpointing)assert.ok(['OBSERVE','AUDIT'].includes(kind));busy=kind;};
 const leave=()=>{busy=null;};
 const operation=(kind,work)=>{
  enter(kind);
  const value=(async()=>{try{return await work();}finally{leave();activePromise=null;}})();activePromise=value;return value;
 };
 const deny=name=>request=>{egress[name].attempts++;egress[name].denied++;counters.outboundDenied++;if(new URL(request.url).pathname==='/__qa_outbound_canary_absent'){egress[name].canary++;counters.outboundCanaryHits++;}return new Response('QA outbound denied',{status:403});};
 try{
  beginBootStep('VALIDATE_ARGUMENTS');
  assert.equal(typeof beforeBootFailureCleanup,'function');assert.equal(typeof afterBootFailureCleanup,'function');assert.ok(Object.hasOwn(PHASES,phase));assert.ok(Date.now()<workDeadlineAt);assert.ok(Date.now()>=0&&Date.now()<4000000000000);
  beginBootStep('INVENTORY_APP_SOURCE');const sourceAppFiles=await files(artifact);
  beginBootStep('VERIFY_APP_SOURCE');assert.equal(hash(JSON.stringify(sourceAppFiles)),hash(JSON.stringify(expectedAppFiles)));
  beginBootStep('INVENTORY_COMPANION_SOURCE');const sourceCompanionFiles=await files(companion);
  beginBootStep('VERIFY_COMPANION_SOURCE');assert.deepEqual(sourceCompanionFiles,expectedCompanionFiles);
  beginBootStep('CREATE_FIXTURE_TEMP');tempCreationStarted=true;runDir=await mkdtemp(join(parent,'companion-'));
  beginBootStep('CHMOD_FIXTURE_TEMP');await chmod(runDir,0o700);
  beginBootStep('IDENTITIES_AND_GRAPH');secret=randomBytes(32).toString('hex');run=randomUUID();databaseId='h6-companion-'+randomUUID();sequence=companionGraph(phase);
  beginBootStep('COPY_APP_SERVER');await cp(join(artifact,'server'),join(runDir,'server'),{recursive:true,dereference:false});
  beginBootStep('COPY_APP_CLIENT');await cp(join(artifact,'client'),join(runDir,'client'),{recursive:true,dereference:false});
  beginBootStep('COPY_DRIZZLE');await cp(drizzleDirectory,join(runDir,'drizzle'),{recursive:true,dereference:false});
  beginBootStep('COPY_COMPANION');await cp(companion,join(runDir,'companion'),{recursive:true,dereference:false});
  beginBootStep('INVENTORY_COPIED_SERVER');const copied=await files(join(runDir,'server'));
  beginBootStep('INVENTORY_COPIED_CLIENT');const clientFiles=await files(join(runDir,'client'));
  beginBootStep('VERIFY_COPIED_APP');assert.deepEqual({...Object.fromEntries(Object.entries(copied).map(([name,digest])=>['server/'+name,digest])),...Object.fromEntries(Object.entries(clientFiles).map(([name,digest])=>['client/'+name,digest]))},expectedAppFiles);
  beginBootStep('READ_APP_CONFIG');const configBytes=await readFile(join(runDir,'server/wrangler.json'),'utf8');
  beginBootStep('VERIFY_APP_CONFIG');const config=JSON.parse(configBytes);assert.deepEqual({date:config.compatibility_date,flags:config.compatibility_flags},compatibility);
  beginBootStep('ASSEMBLE_APP_MODULES');const main=relative(join(runDir,'server'),resolve(runDir,'server',config.main));assert.ok(!main.startsWith('..')&&Object.hasOwn(copied,main));
  const appModules=Object.keys(copied).filter(name=>/\.(js|mjs)$/.test(name)).map(name=>({type:'ESModule',path:join(runDir,'server',name)}));
  beginBootStep('VALIDATE_COMPANION_MODULE');const companionRoot=join(runDir,'companion'),companionModule=join(companionRoot,'companion.mjs'),companionRelative=relative(companionRoot,companionModule);assert.equal(companionRelative,'companion.mjs');assert.ok(Object.hasOwn(sourceCompanionFiles,companionRelative));
  const common={unsafeRegisterWorker:false,compatibilityDate:compatibility.date,compatibilityFlags:compatibility.flags};
  beginBootStep('MINIFLARE_OPTIONS');const runtimeOptions=convertV4MiniflareOptions({host:'127.0.0.1',port:0,inspectorPort:0,telemetry:{enabled:false},unsafeDevRegistryPath:join(runDir,'registry'),resourcePersistencePath:join(runDir,'state'),resourceTmpPath:join(runDir,'runtime-tmp'),workers:[
   {...common,name:'qa-ingress-denied',modules:true,script:'export default {fetch(){return new Response("Private QA runtime",{status:403})}}',outboundService:deny('qa-ingress-denied')},
   {...common,name:'qa-app',modulesRoot:join(runDir,'server'),modules:[{type:'ESModule',path:join(runDir,'server/qa-companion-entry.mjs'),contents:APP_ENTRY(main)},...appModules],d1Databases:{DB:databaseId},bindings:{QA_RPC_TOKEN:secret,QA_RUN:run,QA_PHASE:phase,QA_CLOSURE:closureHash,QA_DEADLINE:workDeadlineAt,FOLEGO_SAAS_V2_READ_ENABLED:'true',FOLEGO_SAAS_V2_WRITE_ENABLED:'false',FOLEGO_SAAS_V2_SHADOW_WRITE_ENABLED:'false',FOLEGO_SAAS_RATE_LIMITS:JSON.stringify(POLICY)},assets:{directory:join(runDir,'client'),binding:'ASSETS',run_worker_first:true,routerConfig:{has_user_worker:true}},outboundService:deny('qa-app')},
   {...common,name:'qa-h6-companion',modulesRoot:companionRoot,modules:[{type:'ESModule',path:companionModule}],d1Databases:{DB:databaseId},bindings:{QA_RPC_TOKEN:secret,QA_PHASE:phase,QA_RUN:run,QA_CLOSURE:closureHash,QA_DEADLINE:workDeadlineAt},outboundService:deny('qa-h6-companion')},
  ]});
  beginBootStep('MINIFLARE_CONSTRUCT');runtimeCreationStarted=true;runtime=new Miniflare(runtimeOptions);
  beginBootStep('GET_APP_WORKER');app=await runtime.getWorker('qa-app');
  beginBootStep('GET_COMPANION_WORKER');worker=await runtime.getWorker('qa-h6-companion');
  beginBootStep('GET_D1_BINDING');db=await runtime.getD1Database('DB','qa-h6-companion');
  // Strong references to returned RpcTargets retain session identity across every command.
  beginBootStep('OPEN_COMPANION_SESSION');companionSession=await worker.openSession(secret,run,phase,closureHash,emptyRpcEnvelope());bootstrap.companionSessions++;
  if(phase==='C0'){beginBootStep('OPEN_APP_SESSION');appSession=await app.openSession(secret,run,phase,closureHash,emptyRpcEnvelope());bootstrap.appSessions++;}
  beginBootStep('CREATE_DRIZZLE_ADAPTER');const orm=drizzle(db),apply=()=>migrate(orm,{migrationsFolder:join(runDir,'drizzle')});
  beginBootStep('APPLY_DRIZZLE_FIRST');await apply();
  beginBootStep('READ_JOURNAL_FIRST');const journal=(await db.prepare('SELECT * FROM __drizzle_migrations ORDER BY id').all()).results;
  beginBootStep('APPLY_DRIZZLE_SECOND');await apply();
  beginBootStep('VERIFY_JOURNAL_COUNT');assert.equal(journal.length,3);
  beginBootStep('READ_JOURNAL_SECOND');const secondJournal=(await db.prepare('SELECT * FROM __drizzle_migrations ORDER BY id').all()).results;
  beginBootStep('VERIFY_JOURNAL_REPLAY');assert.deepEqual(secondJournal,journal);
  beginBootStep('READ_SCHEMA');const schema=(await db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all()).results;
  beginBootStep('VERIFY_SCHEMA');assert.ok(TABLES.every(table=>schema.some(row=>row.name===table)));
  beginBootStep('READ_FOREIGN_KEYS');const foreignKeys=(await db.prepare('PRAGMA foreign_key_check').all()).results;
  beginBootStep('VERIFY_FOREIGN_KEYS');assert.equal(foreignKeys.length,0);
  beginBootStep('CREATE_OBSERVER');observer=createV1FixtureState({initial:{flags:FLAGS,policy:POLICY,bank:'none'},getDb:()=>{assert.equal(busy,'OBSERVE');deadline();return db;},getActive:()=>busy==='RPC'||busy==='APP'||busy==='BOUNDARY'?1:0,isClosed:()=>closed,sessions:new Map(),tables:TABLES,counters,refreshRuntime:()=>{throw new Error('RECONFIGURE_DISABLED');},hasBoundaryBarrier:()=>false,beginMaintenance:()=>enter('OBSERVE'),endMaintenance:leave});
  beginBootStep('HASH_JOURNAL');const expectedJournalHash=await canonicalHash(journal);
  beginBootStep('HASH_SCHEMA');const expectedSchemaHash=await canonicalHash(schema);
  beginBootStep('ASSEMBLE_PRIVATE_OPERATIONS');
  const audit=async()=>operation('AUDIT',async()=>{
   const started=performance.now(),cost={queryCount:0,rowsRead:0,maxRowBytes:0};
   const query=async(sql,values=[])=>{assert.equal(busy,'AUDIT');deadline();cost.queryCount++;const s=db.prepare(sql),result=await (values.length?s.bind(...values):s).all();assert.equal(busy,'AUDIT');deadline();cost.rowsRead+=result.results.length;for(const row of result.results)cost.maxRowBytes=Math.max(cost.maxRowBytes,Buffer.byteLength(JSON.stringify(row)));return result;};
   const owners={};for(const label of ['A','B']){const rows=(await query("SELECT a.id AS accountId,i.id AS identityId FROM accounts a JOIN auth_identities i ON i.account_id=a.id WHERE i.provider='chatgpt-sites' AND i.subject=?",[label==='A'?'local_seedy':'local_seedy_b'])).results;assert.equal(rows.length,1);owners[label]=rows[0];}assert.notEqual(owners.A.accountId,owners.B.accountId);
   assert.equal((await query('PRAGMA foreign_key_check')).results.length,0);assert.deepEqual((await query('SELECT * FROM __drizzle_migrations ORDER BY id')).results,journal);
   const rows=(await query('SELECT * FROM migration_ledger ORDER BY migration_name,legacy_key')).results;assert.ok(rows.length<=1);
   const quotas=(await query('SELECT bucket_key,hits,expires_at FROM rate_limit_buckets ORDER BY bucket_key')).results;assert.ok(quotas.length<=4);
   const after=phase==='C0'&&appCounters.completions===2;
   const expected=[];if(after)for(const [category,dimension] of [['admission',['global']],['auth',['identity','chatgpt-sites','local_seedy']],['read',['identity','chatgpt-sites','local_seedy']],['read',['account',owners.A.accountId]]])expected.push({bucket_key:await canonicalHash(['rate-v2',category,dimension,0]),hits:1,expires_at:4000000000000});
   assert.deepEqual(quotas,expected.sort((a,b)=>a.bucket_key.localeCompare(b.bucket_key)));
   if(rows.length){const row=rows[0];assert.match(row.run_id,/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i);assert.equal(row.account_id,owners.A.accountId);assert.equal(row.legacy_key,canonicalJson(['chatgpt-sites','local_seedy']));assert.equal(row.migration_name,'saas-account-identity-v1');assert.equal(row.data_generation,0);
    if(row.state==='verified'){assert.equal(row.shadow_state,'consistent');assert.equal(row.source_hash,row.target_hash);const proof=JSON.parse(row.manifest);assert.equal(proof.hash,row.source_hash);assert.equal(proof.algorithm,'canonical-shadow-v1');assert.equal(proof.accountHash,ledger.find(item=>item.command==='MIGRATE_A'||item.command==='RESUME_CONFIRMED_A')?.reply?.result?.manifest.accountHash);}
    else {assert.equal(phase,'C0F');assert.equal(row.state,'preparing');assert.equal(row.shadow_state,'unverified');assert.equal(row.manifest,null);assert.equal(row.source_hash,null);assert.equal(row.target_hash,null);}
    if(lastAudit?.[0]?.state==='preparing'){
     if(ledger.at(-1)?.command==='RESUME_CONFIRMED_A'){assert.notEqual(row.run_id,lastAudit[0].run_id);for(const key of ['migration_name','legacy_key','account_id','data_generation'])assert.equal(row[key],lastAudit[0][key]);}
     else assert.deepEqual(row,lastAudit[0]);
    }
    if(lastAudit&&lastAudit.length&&lastAudit[0].state==='verified'){const permitted=['VERIFY_A','MIGRATE_VERIFIED_A'].includes(ledger.at(-1)?.command);assert.deepEqual({...row,updated_at:null},{...lastAudit[0],updated_at:null});if(!permitted)assert.equal(row.updated_at,lastAudit[0].updated_at);}
    assert.ok(Number.isFinite(Date.parse(row.updated_at)));
    const count=(await query("SELECT (SELECT count(*) FROM account_current WHERE account_id=?) AS current,(SELECT count(*) FROM account_history WHERE account_id=?) AS history,(SELECT count(*) FROM account_mutations WHERE account_id=?) AS mutations,(SELECT count(*) FROM account_mutation_protocols) AS protocols",[owners.A.accountId,owners.A.accountId,owners.A.accountId])).results[0];assert.deepEqual(count,{current:1,history:PHASES[phase],mutations:PHASES[phase],protocols:0});
    const covered=(await query(`SELECT count(*) AS invalid FROM account_mutations m LEFT JOIN cloud_mutations c ON c.user_id='local_seedy' AND c.mutation_id=m.mutation_id WHERE m.account_id=? AND (c.mutation_id IS NULL OR c.request_hash<>m.request_hash OR c.revision<>m.revision OR c.updated_at<>m.updated_at OR m.hash_version<>'legacy-user-v1')`,[owners.A.accountId])).results[0];assert.equal(covered.invalid,0);
    for(const kind of ['current','history']){const invalid=(await query(`SELECT count(*) AS invalid FROM account_${kind} a WHERE a.account_id=? AND NOT EXISTS(SELECT 1 FROM cloud_${kind} c WHERE c.user_id='local_seedy' AND c.revision=a.revision AND c.snapshot=a.snapshot AND c.updated_at=a.updated_at ${kind==='history'?"AND c.reason=a.reason":"AND c.mutation_id=a.mutation_id AND c.request_hash=a.request_hash"})`,[owners.A.accountId])).results[0];assert.equal(invalid.invalid,0);}
   }
   lastAudit=rows;return {journalMatched:true,foreignKeys:true,ledgerCount:rows.length,quotaCount:quotas.length,quotaHits:quotas.reduce((n,row)=>n+row.hits,0),ledgerState:rows[0]?.state??null,authorityHash:await canonicalHash(rows.map(row=>({...row,updated_at:null}))),cost:{...cost,durationMs:performance.now()-started},coverage:rows.length===1};
  });
  const boundary=()=>operation('BOUNDARY',async()=>{
   assert.equal(phase,'C0');assert.equal(cursor,4);assert.equal(boundaries,0);
   const before={...rpc};const responses=[await runtime.dispatchFetch(ORIGIN+'/'),await worker.fetch(ORIGIN+'/'),await app.fetch(ORIGIN+'/'),await runtime.dispatchFetch(ORIGIN+'/',{headers:{'MF-Route-Override':'qa-h6-companion'}})];
   for(const response of responses){assert.equal(response.status,403);await response.arrayBuffer();}assert.deepEqual(rpc,before);boundaries=4;return {fetches:4,statuses:[403,403,403,403],rpcDelta:0};
  });
  const markDelivery=(command,stage)=>{
   assert.ok(DELIVERY_STAGES.includes(stage));
   const current=deliveryDiagnostics.at(-1);
   if(stage==='RPC_COMPLETE'){
    assert.ok(deliveryDiagnostics.length<sequence.length);assert.equal(deliveryDiagnostics.length,cursor);assert.equal(command,sequence[cursor]);
    if(current)assert.deepEqual(current.stages,DELIVERY_STAGES);
    deliveryDiagnostics.push({command,stages:[stage]});return;
   }
   assert.ok(current);assert.equal(current.command,command);assert.ok(current.stages.length<DELIVERY_STAGES.length);assert.equal(stage,DELIVERY_STAGES[current.stages.length]);current.stages.push(stage);
  };
  const command=command=>operation(command.startsWith('APP_')?'APP':'RPC',async()=>{
   assert.equal(command,sequence[cursor]);if(phase==='C0'&&command==='APP_READ_BEFORE')assert.equal(boundaries,4);
   const start=performance.now();let reply,validated=false;
   try{
   if(command.startsWith('APP_')){
    appCounters.starts++;reply=await appSession.read(secret,command,emptyRpcEnvelope());markDelivery(command,'RPC_COMPLETE');appCounters.completions++;appCounters.statuses[reply.status]=(appCounters.statuses[reply.status]??0)+1;
    assert.equal(reply.ok,true);assert.equal(reply.status,200);const headers=new Headers(reply.headers);assert.match(headers.get('content-type')??'',/^application\/json/);assert.equal(headers.get('cache-control'),'no-store');assert.ok((headers.get('vary')??'').split(',').some(value=>value.trim().toLowerCase()==='cookie'));assert.equal(headers.get('x-content-type-options'),'nosniff');if(command==='APP_READ_AFTER')assert.match(headers.get('x-correlation-id')??'',/^[a-f0-9-]{36}$/i);
    const body=JSON.parse(Buffer.from(reply.bytes).toString());assert.deepEqual(Object.keys(body).sort(),['revision','snapshot','updatedAt','userId']);assert.equal(body.userId,'local_seedy');assert.equal(body.revision,1);assert.equal(await canonicalHash({revision:body.revision,snapshot:body.snapshot,updatedAt:body.updatedAt}),seedHashes.A);
    const after=command==='APP_READ_AFTER';assert.equal(reply.metrics.limiterBatches,after?3:0);assert.equal(reply.metrics.limiterWrites,after?4:0);assert.equal(reply.metrics.limiterPrunes,after?3:0);assert.equal(reply.metrics.prunedRows,0);
    reply={ok:true,status:200,result:{projectionHash:seedHashes.A,responseBytes:reply.bytes.byteLength,headersValid:true},metrics:reply.metrics};
   }else{
    rpc.starts++;const token=command==='SECRET_MISSING'?'':command==='SECRET_WRONG'?'invalid-local-token':secret;
    const actual=['SECRET_MISSING','SECRET_WRONG'].includes(command)?'HELLO':command;
    reply=await companionSession.execute(token,actual,emptyRpcEnvelope());markDelivery(command,'RPC_COMPLETE');rpc.completions++;
    if(['SECRET_MISSING','SECRET_WRONG','UNKNOWN_COMMAND'].includes(command)){rpc.rejections++;assert.equal(reply.ok,false);assert.equal(reply.status,command==='UNKNOWN_COMMAND'?400:403);assert.equal(reply.dbTouched,false);assert.equal(reply.code,command==='UNKNOWN_COMMAND'?'RPC_COMMAND':'RPC_SECRET');}
    else {assert.equal(reply.ok,true);assert.equal(reply.status,200);assert.equal(reply.transportRejects,rpc.rejections);assert.equal(reply.completed,rpc.completions-rpc.rejections);if(command==='HELLO'){assert.equal(reply.result.journalHash,expectedJournalHash);assert.equal(reply.result.schemaHash,expectedSchemaHash);assert.equal(reply.result.closure,closureHash);assert.equal(reply.result.phase,phase);assert.equal(reply.result.run,run);delete reply.result.run;}
     if(command==='SEED_A_NEXT'||command==='SEED_B')seedHashes[reply.result.label]=reply.result.projectionHash;
    }
   }
   validated=true;markDelivery(command,'SEMANTIC_VALIDATED');cursor++;
   const dto={ok:reply.ok,status:reply.status};assert.equal(Object.getPrototypeOf(dto),Object.prototype);assert.deepEqual(Object.keys(dto),['ok','status']);assert.equal(typeof dto.ok,'boolean');assert.equal(Number.isSafeInteger(dto.status),true);markDelivery(command,'RETURN_DTO');return dto;
   }finally{
    const result=reply?.result?structuredClone(reply.result):undefined;if(result)delete result.run;
    const retained=command.startsWith('APP_')?{ok:reply?.ok??false,status:reply?.status??null,result:reply?.result??{responseBytes:reply?.bytes?.byteLength??0},metrics:reply?.metrics}:reply?{ok:reply.ok,status:reply.status,code:reply.code,result,cost:reply.cost,stages:reply.stages,durationMs:reply.durationMs,dbTouched:reply.dbTouched}:null;
    ledger.push({command,started:true,completed:Boolean(reply),validated,durationMs:performance.now()-start,reply:retained});
   }
  });
  const checkpoint=()=>{
   deadline();assert.equal(closing,false);assert.equal(checkpointing,false);assert.equal(busy,null);checkpointing=true;
   observationPromise=(async()=>{try{
   const summary=await observer.observeCapacity(),digests=await observer.digestCapacityRows(),invariants=await audit();
   assert.equal(summary.operational.counters.outboundDenied,0);assert.equal(summary.operational.provider.total,0);
   for(const table of TABLES)assert.equal((summary.financial.tables[table]??summary.authority.tables[table]??summary.operational.tables[table]).present,true);
   if(!baseline){baseline={summary,digests};assert.equal(invariants.ledgerCount,0);for(const table of ['account_current','account_history','account_mutations','account_mutation_protocols'])assert.equal(summary.financial.tables[table].count,0);assert.equal(summary.authority.tables.accounts.count,2);assert.equal(summary.authority.tables.auth_identities.count,2);}
   else {
    for(const table of ['cloud_current','cloud_history','cloud_mutations'])assert.deepEqual(digests.financial.tables[table],baseline.digests.financial.tables[table]);
    for(const table of ['accounts','auth_identities'])assert.deepEqual(digests.authority.tables[table],baseline.digests.authority.tables[table]);
    assert.deepEqual(digests.financial.labels.B,baseline.digests.financial.labels.B);assert.equal(summary.authority.tables.migration_ledger.labels.B.count,0);
   }
   const n=PHASES[phase];for(const table of ['cloud_current','cloud_history','cloud_mutations']){assert.equal(summary.financial.tables[table].labels.A.count,table==='cloud_current'?1:n);assert.equal(summary.financial.tables[table].labels.B.count,1);}
   return {summary,digests,invariants};
   }finally{checkpointing=false;observationPromise=null;}})();return observationPromise;
  };
  const disposeOwned=async(diskDrained)=>{
   const failures=[],steps=[];let disposed=false,removed=false;
   const attempt=async(stage,work)=>{try{const value=await work();steps.push({stage,status:'DONE'});return value;}catch(error){failures.push({stage,code:'FIXTURE_CLEANUP_STEP_FAILED',cause:finiteCause(error)});steps.push({stage,status:'FAILED'});return null;}};
   // Each independent stage is attempted even when an earlier drain/hook failed.
   await attempt('ACTIVE_DRAIN',async()=>{if(activePromise)await activePromise;});
   await attempt('OBSERVER_DRAIN',async()=>{if(observationPromise)await observationPromise;});
   await attempt('OBSERVER_CLOSE',async()=>{assert.equal(busy,null);observer?.close();});
   if(diskDrained===true){
    await attempt('MINIFLARE_DISPOSE',async()=>{if(runtime)await runtime.dispose();disposed=true;closed=true;companionSession=undefined;appSession=undefined;});
    // Never remove files while a live runtime or an undrained disk scan might touch them.
    if(disposed)await attempt('FIXTURE_TEMP_REMOVE',async()=>{await rm(runDir,{recursive:true,force:true});removed=true;});
    else steps.push({stage:'FIXTURE_TEMP_REMOVE',status:'BLOCKED_RUNTIME_DISPOSE'});
   }else {failures.push({stage:'DISK_ACK',code:'FIXTURE_CLEANUP_STEP_FAILED'});steps.push({stage:'MINIFLARE_DISPOSE',status:'BLOCKED_DISK_ACK'},{stage:'FIXTURE_TEMP_REMOVE',status:'BLOCKED_DISK_ACK'});}
   return {closed:disposed,removed,cleanupComplete:disposed&&removed&&failures.length===0,steps,failures};
  };
  const close=(mode,diskDrained)=>{
   assert.ok(['COMPLETE','ABORT'].includes(mode));assert.equal(closing,false);if(mode==='COMPLETE'){assert.equal(cursor,sequence.length);assert.equal(checkpointing,false);assert.equal(busy,null);}
   closing=true;return disposeOwned(diskDrained);
  };
  beginBootStep('RETURN_FIXTURE');
  return {info:{runDir,ephemeral:true,migrations:{count:3,reapplied:false},phase,compatibility,closureHash},command,markDelivery,boundary,checkpoint,close,counters:()=>({bootstrap:{...bootstrap},rpc:{...rpc},app:structuredClone(appCounters),boundaryFetches:boundaries,egress:structuredClone(egress),commands:structuredClone(ledger),delivery:structuredClone(deliveryDiagnostics),closed})};
 }catch(error){
  // Capture the original finite step once; cleanup never replaces this attribution.
  const firstFailure={stage:'BOOT',bootStep,lastCompletedBootStep,code:'COMPANION_BOOT_FAILED',descriptor:finiteCause(error)};
  closing=true;const cleanupFailures=[],cleanupSteps=[];let diskDrained=false,disposed=false,removed=false;
  try{diskDrained=await beforeBootFailureCleanup()===true;cleanupSteps.push({stage:'BOOT_DISK_DRAIN',status:diskDrained?'DONE':'NO_ACK'});}catch(cleanupError){cleanupFailures.push({stage:'BOOT_DISK_DRAIN',code:'FIXTURE_CLEANUP_STEP_FAILED',cause:finiteCause(cleanupError)});cleanupSteps.push({stage:'BOOT_DISK_DRAIN',status:'FAILED'});}
  if(diskDrained){
   if(runtime||!runtimeCreationStarted){
    try{if(runtime)await runtime.dispose();disposed=true;closed=true;companionSession=undefined;appSession=undefined;cleanupSteps.push({stage:'BOOT_DISPOSE',status:runtime?'DONE':'NOT_CREATED'});}catch(cleanupError){cleanupFailures.push({stage:'BOOT_DISPOSE',code:'FIXTURE_CLEANUP_STEP_FAILED',cause:finiteCause(cleanupError)});cleanupSteps.push({stage:'BOOT_DISPOSE',status:'FAILED'});}
   }else {cleanupFailures.push({stage:'BOOT_DISPOSE_NO_HANDLE',code:'FIXTURE_CLEANUP_STEP_FAILED'});cleanupSteps.push({stage:'BOOT_DISPOSE',status:'UNKNOWN_HANDLE'});}
   if(disposed){
    if(runDir||!tempCreationStarted){try{if(runDir)await rm(runDir,{recursive:true,force:true});removed=true;cleanupSteps.push({stage:'BOOT_TEMP_REMOVE',status:runDir?'DONE':'NOT_CREATED'});}catch(cleanupError){cleanupFailures.push({stage:'BOOT_TEMP_REMOVE',code:'FIXTURE_CLEANUP_STEP_FAILED',cause:finiteCause(cleanupError)});cleanupSteps.push({stage:'BOOT_TEMP_REMOVE',status:'FAILED'});}}
    else {cleanupFailures.push({stage:'BOOT_TEMP_REMOVE_UNKNOWN_PATH',code:'FIXTURE_CLEANUP_STEP_FAILED'});cleanupSteps.push({stage:'BOOT_TEMP_REMOVE',status:'UNKNOWN_PATH'});}
   }else cleanupSteps.push({stage:'BOOT_TEMP_REMOVE',status:'BLOCKED_RUNTIME_DISPOSE'});
  }else {cleanupFailures.push({stage:'BOOT_DISPOSE_BLOCKED_DISK_ACK',code:'FIXTURE_CLEANUP_STEP_FAILED'});cleanupSteps.push({stage:'BOOT_DISPOSE',status:'BLOCKED_DISK_ACK'},{stage:'BOOT_TEMP_REMOVE',status:'BLOCKED_DISK_ACK'});}
  // A dispose rejection remains a semantic failure even if the runtime removed its files.
  try{await afterBootFailureCleanup({firstFailure,closed:disposed,removed,cleanupComplete:disposed&&removed&&cleanupFailures.length===0,failures:cleanupFailures,steps:cleanupSteps});}
  catch(cleanupError){cleanupFailures.push({stage:'BOOT_CLOSED_NOTIFY',code:'FIXTURE_CLEANUP_STEP_FAILED',cause:finiteCause(cleanupError)});cleanupSteps.push({stage:'BOOT_CLOSED_NOTIFY',status:'FAILED'});}
  throw Object.assign(new Error('COMPANION_BOOT_FAILED'),{code:'COMPANION_BOOT_FAILED',qaCauseCode:firstFailure.descriptor.causeCode,qaBootFailure:firstFailure,cleanupFailures,cleanupSteps});
 }
}
