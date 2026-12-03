import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {createHostedProviderFixture} from './saas-hosted-provider-fixture.mjs';

export const SYNTHETIC_IDENTITIES=Object.freeze({A:'local_seedy',B:'local_seedy_b'});
const CATEGORIES=['admission','health','auth','read','mutation','restore'];
const FINANCIAL=['account_current','account_history','account_mutations','account_mutation_protocols','cloud_current','cloud_history','cloud_mutations'];
const AUTHORITY=['accounts','auth_identities','migration_ledger'];
const COOKIE='folego_qa_session';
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
 let settings=clone(initial),schemaFault=null;
 const providerFixture=createHostedProviderFixture({isEnabled:()=>settings.bank==='fixture-a',isClosed,getActive});
 const handles=new Map();
 const assertLive=()=>{if(isClosed())throw new Error('Fixture is closed');};
 const assertIdle=()=>{assertLive();if(getActive()||hasBoundaryBarrier()||providerFixture.hasBarriers())throw new Error('Active request or barrier prevents fixture reconfiguration');};
 const assertFaultAllowed=()=>{assertLive();if(getActive()&&getActive()!==providerFixture.heldCount())throw new Error('Active request requires an entered provider barrier for named faults');};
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
 return {bindings,account,reconfigure,issueSession,revokeSession,setAccountStatus,setFence,rebindIdentity,faultSchema,observe,
  providerCase:providerFixture.providerCase,holdProvider:providerFixture.holdProvider,transport:providerFixture.transport,close:providerFixture.close,
 };
}
