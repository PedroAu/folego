import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {createHostedProviderFixture} from './saas-hosted-provider-fixture.mjs';

export const SYNTHETIC_IDENTITIES=Object.freeze({A:'local_seedy',B:'local_seedy_b'});
const CATEGORIES=['admission','health','auth','read','mutation','restore'];
const FINANCIAL=['account_current','account_history','account_mutations','account_mutation_protocols','cloud_current','cloud_history','cloud_mutations'];
const AUTHORITY=['accounts','auth_identities','migration_ledger'];
const COOKIE='folego_qa_session';
// Literal schema/PK allowlist, pinned to drizzle 0000..0002. No caller supplies SQL, identifiers or cursors.
const CAPACITY_TABLES=Object.freeze([
 {name:'accounts',columns:['id','status','locale','currency','timezone','created_at','updated_at'],keys:['id'],owner:'id',group:'authority'},
 {name:'auth_identities',columns:['id','account_id','provider','subject','email_verified','created_at','updated_at'],keys:['id'],owner:'account_id',group:'authority'},
 {name:'account_current',columns:['account_id','revision','snapshot','updated_at','mutation_id','request_hash'],keys:['account_id'],owner:'account_id',revision:true,snapshot:true,group:'financial'},
 {name:'account_history',columns:['account_id','revision','snapshot','updated_at','reason'],keys:['account_id','revision'],owner:'account_id',revision:true,snapshot:true,group:'financial'},
 {name:'account_mutations',columns:['account_id','mutation_id','request_hash','revision','updated_at','hash_version'],keys:['account_id','mutation_id'],owner:'account_id',revision:true,group:'financial'},
 {name:'account_mutation_protocols',columns:['account_id','mutation_id','legacy_key','mapping_version','account_request_hash','legacy_request_hash','revision','updated_at'],keys:['account_id','mutation_id'],owner:'account_id',revision:true,legacyKey:true,group:'financial'},
 {name:'migration_ledger',columns:['migration_name','legacy_key','account_id','state','run_id','manifest','source_hash','target_hash','updated_at','rollback_audit','shadow_state','data_generation'],keys:['migration_name','legacy_key'],owner:'account_id',legacyKey:true,ledger:true,group:'authority'},
 {name:'rate_limit_buckets',columns:['bucket_key','hits','expires_at'],keys:['bucket_key'],group:'operational'},
 {name:'cloud_current',columns:['user_id','revision','snapshot','updated_at','mutation_id','request_hash'],keys:['user_id'],owner:'user_id',revision:true,snapshot:true,group:'financial'},
 {name:'cloud_history',columns:['user_id','revision','snapshot','updated_at','reason'],keys:['user_id','revision'],owner:'user_id',revision:true,snapshot:true,group:'financial'},
 {name:'cloud_mutations',columns:['user_id','mutation_id','request_hash','revision','updated_at'],keys:['user_id','mutation_id'],owner:'user_id',revision:true,group:'financial'},
]);
const CAPACITY_SCHEMA_SQL="SELECT name FROM sqlite_master WHERE type='table' AND name IN ('accounts','auth_identities','account_current','account_history','account_mutations','account_mutation_protocols','migration_ledger','rate_limit_buckets','cloud_current','cloud_history','cloud_mutations')";
const CAPACITY_MAX_ROWS=10000,CAPACITY_MAX_ROW_BYTES=8*1024*1024;
const LEDGER_STATES=['preparing','verified','rolling_back','rolled_back'],SHADOW_STATES=['consistent','unverified'];
const uint64=value=>{if(!Number.isSafeInteger(value)||value<0)throw new Error('Invalid H6 count');const bytes=Buffer.alloc(8);bytes.writeBigUInt64BE(BigInt(value));return bytes;};
function capacityTableHasher(name,count){const bytes=Buffer.from(name),length=Buffer.alloc(2);length.writeUInt16BE(bytes.length);return createHash('sha256').update('folego-h6-table-v1\0').update(length).update(bytes).update(uint64(count));}
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const plain=value=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.getPrototypeOf(value)===Object.prototype;
const clone=value=>value===undefined?undefined:structuredClone(value);
const bounded=value=>{if(value!==undefined&&JSON.stringify(value).length>8192)throw new Error('QA binding exceeds finite configuration limit');return clone(value);};
export function validateV1Setup({flags,policy,bank}){
 if(!plain(flags)||Object.keys(flags).sort().join(',')!=='read,shadow,write'||Object.values(flags).some(value=>typeof value!=='boolean')||(!flags.read&&(flags.write||flags.shadow))||(!flags.write&&flags.shadow))throw new Error('Explicit valid read/write/shadow flags required');
 if(!plain(policy)||Object.keys(policy).sort().join(',')!==[...CATEGORIES].sort().join(',')||CATEGORIES.some(key=>!plain(policy[key])||Object.keys(policy[key]).sort().join(',')!=='limit,windowMs'||!Number.isSafeInteger(policy[key].limit)||policy[key].limit<1||!Number.isSafeInteger(policy[key].windowMs)||policy[key].windowMs<1))throw new Error('Explicit finite six-category policy required');
 if(!['none','fixture-a'].includes(bank))throw new Error('Explicit synthetic bank preset required');
}

/** Named Node-only QA operations; no arbitrary SQL, subject, path or environment name is accepted. */
export function createV1FixtureState({initial,getDb,getActive,isClosed,sessions,tables,counters,refreshRuntime,hasBoundaryBarrier,beginMaintenance,endMaintenance}){
 let settings=clone(initial),schemaFault=null,capacityMaintenance=false;
 const providerFixture=createHostedProviderFixture({isEnabled:()=>settings.bank==='fixture-a',isClosed,getActive});
 const handles=new Map();
 const assertLive=()=>{if(isClosed())throw new Error('Fixture is closed');};
 const assertIdle=()=>{assertLive();if(capacityMaintenance)throw new Error('H6 maintenance prevents fixture reconfiguration');if(getActive()||hasBoundaryBarrier()||providerFixture.hasBarriers())throw new Error('Active request or barrier prevents fixture reconfiguration');};
 const assertFaultAllowed=()=>{assertLive();if(capacityMaintenance)throw new Error('H6 maintenance prevents named faults');if(getActive()&&getActive()!==providerFixture.heldCount())throw new Error('Active request requires an entered provider barrier for named faults');};
 const label=value=>{if(!Object.hasOwn(SYNTHETIC_IDENTITIES,value))throw new Error('Only synthetic identities A/B are allowed');return value;};
 async function account(who){assertLive();const identity=label(who);return await getDb().prepare('SELECT a.id AS accountId,i.id AS identityId,a.status FROM auth_identities i JOIN accounts a ON a.id=i.account_id WHERE i.provider=? AND i.subject=?').bind('chatgpt-sites',SYNTHETIC_IDENTITIES[identity]).first();}
 async function tableState(){
  const db=getDb(),present=new Set((await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).results.map(row=>row.name));
  return Object.fromEntries(await Promise.all(tables.map(async table=>{
   if(!present.has(table))return [table,{count:null,hash:null}];
   const rows=(await db.prepare(`SELECT * FROM ${table}`).all()).results.map(row=>Object.fromEntries(Object.entries(row).sort(([a],[b])=>a.localeCompare(b))));rows.sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
   return [table,{count:rows.length,hash:digest(rows)}];
  })));
 }
 const provider=providerFixture.counts;
 async function observe(){
  assertLive();const state=await tableState(),group=names=>Object.fromEntries(names.map(name=>[name,state[name]]));
  const financial=group(FINANCIAL),authority=group(AUTHORITY),quotas=state.rate_limit_buckets.count===null?[]:(await getDb().prepare('SELECT bucket_key AS key,hits,expires_at AS expiresAt FROM rate_limit_buckets ORDER BY bucket_key').all()).results;
  const generations={A:null,B:null};
  if(state.migration_ledger.count!==null&&state.auth_identities.count!==null)for(const who of ['A','B']){const row=await getDb().prepare('SELECT l.data_generation AS n FROM migration_ledger l JOIN auth_identities i ON i.account_id=l.account_id WHERE i.provider=? AND i.subject=?').bind('chatgpt-sites',SYNTHETIC_IDENTITIES[who]).first();generations[who]=row?.n??null;}
  return {tables:state,financial:{tables:financial,hash:digest(financial)},authority:{tables:authority,hash:digest(authority),generations},quotas,counters:{...clone(counters),provider:clone(provider)},schemaFault,configuration:clone(settings)};
 }
 const capacityQuiescent=()=>{
  assertLive();if(getActive()||hasBoundaryBarrier()||providerFixture.hasBarriers())throw new Error('H6 observer requires quiescence without request or barrier');
  if(counters.realNetwork||counters.outboundDenied||counters.outboundCanaryHits)throw new Error('H6 observer detected egress');
 };
 const capacityConfiguration=()=>({
  flags:Object.fromEntries(['read','write','shadow'].map(key=>[key,typeof settings.flags?.[key]==='boolean'?settings.flags[key]:null])),
  policy:Object.fromEntries(CATEGORIES.map(key=>[key,{limit:Number.isSafeInteger(settings.policy?.[key]?.limit)?settings.policy[key].limit:null,windowMs:Number.isSafeInteger(settings.policy?.[key]?.windowMs)?settings.policy[key].windowMs:null}])),
  bank:['none','fixture-a'].includes(settings.bank)?settings.bank:'invalid',
 });
 const capacityOperational=()=>({
  counters:{requests:counters.requests,realNetwork:counters.realNetwork,outboundDenied:counters.outboundDenied,outboundCanaryHits:counters.outboundCanaryHits,statuses:Object.fromEntries(Object.entries(counters.statuses??{}).filter(([status,count])=>/^[1-5]\d\d$/.test(status)&&Number.isSafeInteger(count)))},
  provider:clone(provider),configuration:capacityConfiguration(),schemaFault,
 });
 async function capacityWindow(work){
  assertLive();if(capacityMaintenance)throw new Error('H6 observer maintenance is not reentrant');
  // Acquire before the first await; the owning boundary rejects admission while maintenance is held.
  beginMaintenance();capacityMaintenance=true;
  const started=performance.now(),cost={queryCount:0,rowsRead:0,maxRowBytes:0};
  try{
   capacityQuiescent();
   const query=async(sql,values=[],mode='first')=>{capacityQuiescent();cost.queryCount++;const statement=getDb().prepare(sql),bound=values.length?statement.bind(...values):statement;const result=await bound[mode]();capacityQuiescent();return result;};
   const present=new Set((await query(CAPACITY_SCHEMA_SQL,[],'all')).results.map(row=>row.name)),owners={A:null,B:null};
   if(present.has('accounts')&&present.has('auth_identities'))for(const who of ['A','B']){
    const found=await query('SELECT a.id AS accountId FROM accounts a JOIN auth_identities i ON i.account_id=a.id WHERE i.provider=? AND i.subject=?',['chatgpt-sites',SYNTHETIC_IDENTITIES[who]]);
    owners[who]=found?.accountId??null;if(owners[who]!==null&&typeof owners[who]!=='string')throw new Error('Invalid H6 owner mapping');
   }
   if(owners.A!==null&&owners.A===owners.B)throw new Error('H6 owner mappings must be distinct');
   const result=await work({query,present,owners,cost});capacityQuiescent();
   return {...result,cost:{...cost,durationMs:performance.now()-started}};
  }finally{capacityMaintenance=false;endMaintenance();}
 }
 function capacityOwner(table,who,owners){
  const values=[table.owner==='user_id'?SYNTHETIC_IDENTITIES[who]:owners[who]];let sql=`${table.owner}=?`;
  if(table.name==='auth_identities'){sql+=" AND provider='chatgpt-sites' AND subject=?";values.push(SYNTHETIC_IDENTITIES[who]);}
  if(table.legacyKey){sql+=' AND legacy_key=?';values.push(JSON.stringify(['chatgpt-sites',SYNTHETIC_IDENTITIES[who]]));}
  return {sql,values};
 }
 async function capacityAggregate(table,query,owners){
  const fields=['COUNT(*) AS count'],values=[];
  const metric=(prefix,condition)=>{
   const add=(expression,alias)=>{fields.push(`${expression} AS ${prefix}${alias}`);if(condition)values.push(...condition.values);};
   const when=column=>condition?`CASE WHEN ${condition.sql} THEN ${column} END`:column;
   if(condition)add(`COALESCE(SUM(CASE WHEN ${condition.sql} THEN 1 ELSE 0 END),0)`,'count');
   if(table.revision){add(`MIN(${when('revision')})`,'minRevision');add(`MAX(${when('revision')})`,'maxRevision');}
   if(table.snapshot)add(`COALESCE(SUM(${when('length(CAST(snapshot AS BLOB))')}),0)`,'snapshotBytes');
   if(table.ledger){
    add(`MIN(${when('data_generation')})`,'minDataGeneration');add(`MAX(${when('data_generation')})`,'maxDataGeneration');
    for(const [column,states]of [['state',LEDGER_STATES],['shadow_state',SHADOW_STATES]])for(const state of states)add(`COALESCE(SUM(CASE WHEN ${condition?condition.sql+' AND ':''}${column}='${state}' THEN 1 ELSE 0 END),0)`,column+'_'+state);
   }
  };
  metric('',null);if(table.owner)for(const who of ['A','B'])metric(who+'_',capacityOwner(table,who,owners));
  if(table.name==='rate_limit_buckets')fields.push('COALESCE(SUM(hits),0) AS hits');
  const row=await query(`SELECT ${fields.join(',')} FROM ${table.name}`,values);
  if(Object.values(row).some(value=>value!==null&&(!Number.isSafeInteger(value)||value<0)))throw new Error('H6 invalid aggregate scalar');
  if(!Number.isSafeInteger(row.count)||row.count<0||row.count>CAPACITY_MAX_ROWS)throw new Error('H6 finite row count exceeded');
  const extract=prefix=>{
   const result={};for(const [key,value]of Object.entries(row))if(prefix?key.startsWith(prefix):!key.startsWith('A_')&&!key.startsWith('B_'))result[prefix?key.slice(prefix.length):key]=value;
   if(table.ledger){result.states=Object.fromEntries(LEDGER_STATES.map(state=>[state,result['state_'+state]]));result.shadowStates=Object.fromEntries(SHADOW_STATES.map(state=>[state,result['shadow_state_'+state]]));for(const key of Object.keys(result))if(key.startsWith('state_')||key.startsWith('shadow_state_'))delete result[key];}
   return result;
  };
  const summary={present:true,...extract('')};if(table.owner){summary.labels={A:extract('A_'),B:extract('B_')};if(summary.labels.A.count+summary.labels.B.count!==summary.count)throw new Error('H6 foreign or unresolved owner row');}
  return summary;
 }
 async function observeCapacity(){
  return await capacityWindow(async({query,present,owners})=>{
   const groups={financial:{tables:{},labels:{A:{tables:{}},B:{tables:{}}}},authority:{tables:{},generations:{A:null,B:null}},operational:{tables:{}}};
   for(const table of CAPACITY_TABLES){
    const summary=present.has(table.name)?await capacityAggregate(table,query,owners):{present:false,count:null};groups[table.group].tables[table.name]=summary;
    if(table.group==='financial')for(const who of ['A','B'])groups.financial.labels[who].tables[table.name]=summary.labels?.[who]??{count:null};
    if(table.ledger)for(const who of ['A','B'])groups.authority.generations[who]=summary.labels?.[who]?.maxDataGeneration??null;
   }
   groups.operational={...groups.operational,...capacityOperational()};return groups;
  });
 }
 function capacityRowLabel(table,row,owners){
  if(!table.owner)return null;
  const matches=['A','B'].filter(who=>{
   if(owners[who]===null&&table.owner!=='user_id')return false;
   if(row[table.owner] !== (table.owner==='user_id'?SYNTHETIC_IDENTITIES[who]:owners[who]))return false;
   if(table.name==='auth_identities'&&(row.provider!=='chatgpt-sites'||row.subject!==SYNTHETIC_IDENTITIES[who]))return false;
   return !table.legacyKey||row.legacy_key===JSON.stringify(['chatgpt-sites',SYNTHETIC_IDENTITIES[who]]);
  });
  if(matches.length!==1)throw new Error('H6 foreign or unresolved owner row');return matches[0];
 }
 async function digestCapacityRows(){
  return await capacityWindow(async({query,present,owners,cost})=>{
   const groups={financial:{tables:{},labels:{A:{tables:{}},B:{tables:{}}}},authority:{tables:{}},operational:{tables:{}}};
   for(const table of CAPACITY_TABLES){
    if(!present.has(table.name)){groups[table.group].tables[table.name]={present:false,count:null,digest:null};if(table.group==='financial')for(const who of ['A','B'])groups.financial.labels[who].tables[table.name]={present:false,count:null,digest:null};continue;}
    const summary=await capacityAggregate(table,query,owners),hash=capacityTableHasher(table.name,summary.count),labelHashes=table.group==='financial'?Object.fromEntries(['A','B'].map(who=>[who,capacityTableHasher(table.name,summary.labels[who].count)])):null;
    let count=0,cursor=null;const labelCounts={A:0,B:0};
    while(true){
     const [first,second]=table.keys,where=cursor?(second?` WHERE ${first} > ? OR (${first} = ? AND ${second} > ?)`:` WHERE ${first} > ?`):'',values=cursor?(second?[cursor[0],cursor[0],cursor[1]]:[cursor[0]]):[];
     let row=await query(`SELECT ${table.columns.join(',')} FROM ${table.name}${where} ORDER BY ${table.keys.join(',')} LIMIT 1`,values);if(!row)break;
     if(++count>summary.count)throw new Error('H6 row count changed during digest');
     for(const column of table.columns)if(!(column in row)||(row[column]!==null&&typeof row[column]!=='string'&&!(typeof row[column]==='number'&&Number.isSafeInteger(row[column]))))throw new Error('H6 unsupported column value');
     cursor=table.keys.map(key=>row[key]);if(cursor.some((value,index)=>table.keys[index]==='revision'?typeof value!=='number':typeof value!=='string'))throw new Error('H6 invalid keyset cursor');
     const who=capacityRowLabel(table,row,owners),json=Buffer.from(JSON.stringify(Object.fromEntries(Object.entries(row).sort(([a],[b])=>a.localeCompare(b)))));row=null;
     if(json.length>CAPACITY_MAX_ROW_BYTES)throw new Error('H6 finite row byte budget exceeded');
     const rowHash=createHash('sha256').update('folego-h6-row-v1\0').update(uint64(json.length)).update(json).digest();hash.update(rowHash);if(labelHashes){labelCounts[who]++;labelHashes[who].update(rowHash);}cost.rowsRead++;cost.maxRowBytes=Math.max(cost.maxRowBytes,json.length);
    }
    const final=await query(`SELECT COUNT(*) AS count FROM ${table.name}`);if(count!==summary.count||final.count!==count)throw new Error('H6 row count changed during digest');
    const result={present:true,count,digest:hash.digest('hex')};if(labelHashes){result.labels={};for(const who of ['A','B']){if(labelCounts[who]!==summary.labels[who].count)throw new Error('H6 owner count changed during digest');const perLabel={present:true,count:labelCounts[who],digest:labelHashes[who].digest('hex')};result.labels[who]={count:perLabel.count,digest:perLabel.digest};groups.financial.labels[who].tables[table.name]=perLabel;}}
    groups[table.group].tables[table.name]=result;
   }
   for(const who of ['A','B'])groups.financial.labels[who].digest=digest(groups.financial.labels[who].tables);
   groups.operational={...groups.operational,...capacityOperational()};return groups;
  });
 }
 function bindings(){
  const flags=settings.flags??{},result={FOLEGO_SAAS_V2_READ_ENABLED:flags.read,FOLEGO_SAAS_V2_WRITE_ENABLED:flags.write,FOLEGO_SAAS_V2_SHADOW_WRITE_ENABLED:flags.shadow};
  for(const key of Object.keys(result))if(result[key]===undefined)delete result[key];
  if(settings.policy!==undefined)result.FOLEGO_SAAS_RATE_LIMITS=typeof settings.policy==='string'?settings.policy:JSON.stringify(settings.policy);
  // Transport fixtures are added in H3; credentials are never accepted from the caller.
  if(settings.bank==='fixture-a')Object.assign(result,{PLUGGY_CLIENT_ID:'qa-client',PLUGGY_CLIENT_SECRET:'qa-secret',PLUGGY_PERSONAL_ITEM_IDS:'11111111-1111-4111-8111-111111111111',PLUGGY_OWNER_USER_ID:SYNTHETIC_IDENTITIES.A});
  return result;
 }
 async function reconfigure(changes){
  assertIdle();if(!plain(changes)||Object.keys(changes).some(key=>!['flags','policy','bank'].includes(key)))throw new Error('Only flags/policy/bank bindings may change');
  if('flags'in changes&&(!plain(changes.flags)||Object.keys(changes.flags).some(key=>!['read','write','shadow'].includes(key))))throw new Error('Unknown QA flag binding');
  if('bank'in changes&&!['none','fixture-a'].includes(changes.bank))throw new Error('Unknown synthetic bank preset');
  beginMaintenance();try{const before=await tableState(),previous=settings;
  settings={...settings,...Object.fromEntries(Object.entries(changes).map(([key,value])=>[key,bounded(value)]))};
  try{await refreshRuntime();const after=await tableState();if(digest(before)!==digest(after))throw new Error('Miniflare reconfiguration did not retain D1 rows');}
  catch(error){settings=previous;throw error;}
  return {retained:true,configuration:clone(settings)};
  }finally{endMaintenance();}
 }
 function issueSession(who,{ttlMs=3600000}={}){
  assertLive();label(who);if(!Number.isSafeInteger(ttlMs)||ttlMs<1||ttlMs>3600000)throw new Error('Finite session ttlMs must be 1..3600000');
  const token=randomBytes(32).toString('hex'),handle=randomUUID();sessions.set(token,{identity:who,expires:Date.now()+ttlMs});handles.set(handle,token);return {cookie:`${COOKIE}=${token}`,handle};
 }
 function revokeSession(handle){assertLive();if(typeof handle!=='string'||!handles.has(handle))return false;const token=handles.get(handle);handles.delete(handle);return sessions.delete(token);}
 async function setAccountStatus(who,status){
  assertFaultAllowed();if(status!=='suspended')throw new Error('Only named suspended fault is supported');const found=await account(who);if(!found||found.status!=='active')throw new Error('Expected active synthetic account');
  const result=await getDb().prepare("UPDATE accounts SET status='suspended' WHERE id=? AND status='active'").bind(found.accountId).run();if(result.meta.changes!==1)throw new Error('Account status CAS failed');
 }
 async function setFence(who,mode){
  assertFaultAllowed();if(!['preparing','rolling_back','replace-run'].includes(mode))throw new Error('Unknown named authority fault');const found=await account(who);if(!found)throw new Error('Synthetic account missing');
  const key=JSON.stringify(['chatgpt-sites',SYNTHETIC_IDENTITIES[label(who)]]),row=await getDb().prepare('SELECT * FROM migration_ledger WHERE account_id=? AND legacy_key=?').bind(found.accountId,key).first();if(!row||row.state!=='verified')throw new Error('Expected real verified ledger');
  const sql=mode==='replace-run'?'UPDATE migration_ledger SET run_id=? WHERE account_id=? AND legacy_key=? AND run_id=? AND data_generation=?':'UPDATE migration_ledger SET state=? WHERE account_id=? AND legacy_key=? AND run_id=? AND data_generation=?';
  const result=await getDb().prepare(sql).bind(mode==='replace-run'?randomUUID():mode,found.accountId,key,row.run_id,row.data_generation).run();if(result.meta.changes!==1)throw new Error('Ledger fence CAS failed');
 }
 async function rebindIdentity(from,to){
  assertFaultAllowed();if(from!=='A'||to!=='B')throw new Error('Only named A-to-B binding fault is supported');const a=await account(from),b=await account(to);if(!a||!b||a.accountId===b.accountId)throw new Error('Distinct real A/B accounts required');
  const result=await getDb().prepare('UPDATE auth_identities SET account_id=? WHERE id=? AND account_id=? AND provider=? AND subject=?').bind(b.accountId,a.identityId,a.accountId,'chatgpt-sites',SYNTHETIC_IDENTITIES.A).run();if(result.meta.changes!==1)throw new Error('Identity binding CAS failed');
 }
 async function faultSchema(mode){
  assertIdle();if(schemaFault||!['absent-v2','missing-sidecar','missing-rate-table'].includes(mode))throw new Error('Unknown or repeated schema fault');
  beginMaintenance();try{const state=await tableState();if(Object.values(state).some(table=>table.count!==0))throw new Error('Schema fault requires fresh empty D1');
  const remove=mode==='absent-v2'?tables.filter(table=>!table.startsWith('cloud_')):mode==='missing-sidecar'?['account_mutation_protocols']:['rate_limit_buckets'];
  await getDb().batch(remove.map(table=>getDb().prepare(`DROP TABLE ${table}`)));schemaFault=mode;
  }finally{endMaintenance();}
 }
 return {bindings,account,reconfigure,issueSession,revokeSession,setAccountStatus,setFence,rebindIdentity,faultSchema,observe,observeCapacity,digestCapacityRows,
  providerCase:providerFixture.providerCase,holdProvider:providerFixture.holdProvider,transport:providerFixture.transport,close:providerFixture.close,
 };
}
