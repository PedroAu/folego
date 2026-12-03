import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {access} from 'node:fs/promises';
import {join} from 'node:path';
import {emptyState,validateState,type State} from '../src/core.ts';

const {PACKAGE,RELEASE,PHASES,checkFreeDisk,LIMITS,childContext,persist,resources,sha,stopFixtureDiskSampling,systemErrorDescriptor,systemErrorFrames,observeRuntimeSocket,ATTEMPT_ID,ASSERTION_STAGES,assertionAttribution,assertionMarkerFrames}=await import(new URL('../qa/saas-01-h6-capacity-checkpoint/dev/run-phase.mjs',import.meta.url).href);
type Label='A'|'B';type Phase='P3';
type Scalar={count:number|null;minRevision?:number|null;maxRevision?:number|null;snapshotBytes?:number;maxDataGeneration?:number|null};
type Summary=Scalar&{present:boolean;labels?:Record<Label,Scalar>};
type Capacity={financial:{tables:Record<string,Summary>;labels:Record<Label,{tables:Record<string,Scalar>}>};authority:{tables:Record<string,Summary>;generations:Record<Label,number|null>};operational:{tables:Record<string,Summary&{hits?:number}>;counters:{requests:number;realNetwork:number;outboundDenied:number;outboundCanaryHits:number;statuses:Record<string,number>};provider:{total:number;followAttempts:number;stages:Record<string,number>};configuration:unknown};cost:{queryCount:number;durationMs:number}};
type Digests={financial:{labels:Record<Label,{digest:string}>;tables:unknown};authority:{tables:unknown};cost:{rowsRead:number;maxRowBytes:number;queryCount:number;durationMs:number}};
type Runtime={info:{runDir:string;runId:string;manifestHash:string;ephemeral:boolean;migrations:{count:number;reapplied:boolean}};issueSession(label:Label):{cookie:string};observeCapacity():Promise<Capacity>;digestCapacityRows():Promise<Digests>;close():Promise<void>};
type Envelope={accountId:string;revision:number;snapshot:State|null;updatedAt:string|null};
type Body={expectedAccountId:string;baseRevision:number;mutationId:string;snapshot:State;reason:'save'};


const MAX=1048576,WINDOW=4000000000000,SEARCH_STEPS=16;
const POLICY=[110,107,2,105,1,1];
const RULES=['admission','auth','read','mutation','restore','health'];
const ROUTE='/api/v1/finance/snapshot';
const FINANCIAL=['account_current','account_history','account_mutations','account_mutation_protocols','cloud_current','cloud_history','cloud_mutations'];
const CHECKPOINTS=['BASELINE','SAVE_50','SAVE_51','PRE_REPLAY','POST_REPLAY','SAME_A_BASELINE','SAME_A_POST','CROSS_BASELINE','CROSS_POST','FINAL_QUIESCENT'];
type Scope={stage:string;operationIndex:number;assertionId:string;frames:string[]};
type Variant='S'|'X'|'Y'|'A'|'B';
type Recipe={mutationId:string;baseRevision:number;rows:number;variant:Variant;snapshotBytes:number;wireBytes:number;snapshotHash:string;wireHash:string;resultHash:string;revision:number;updatedAt:string};
type Expected={stage:string;operationIndex:number;label:Label|null;method:'GET'|'PUT';route:string;status:200|409|'SAME_A_PAIR'};
type Reply={slot:number;status:number;value:unknown;resultHash:string};
type Checkpoint={name:string;capacity:Capacity;digest:Digests|null;resources:unknown};
class PhaseFailure extends Error{
 detail:Record<string,unknown>;
 constructor(detail:Record<string,unknown>){super('H6 P3 contract failure');this.detail=detail;}
}
function scope(stage:string,operationIndex=0):Scope{return {stage,operationIndex,assertionId:'PHASE_CONTRACT',frames:[]};}
function tag(where:Scope,id:string){assert.ok(Object.hasOwn(ASSERTION_STAGES,id));where.assertionId=id;where.frames=assertionMarkerFrames(tag);}
function failure(error:unknown,where:Scope):Record<string,unknown>{
 if(error instanceof PhaseFailure)return error.detail;
 return {...assertionAttribution(where),code:error instanceof assert.AssertionError?'CONTRACT_ASSERTION':'PHASE_ERROR',systemError:systemErrorDescriptor(error),frames:systemErrorFrames(error,where.frames),frameOrigin:error instanceof assert.AssertionError?'ASSERTION_MARKER':'ERROR_STACK_DATA_PROPERTY'};
}
function filler(rows:number,variant:Variant):State{
 return {...emptyState(),transactions:Array.from({length:rows},(_,index)=>({id:`h6-maximum-${String(index).padStart(6,'0')}`,description:'x'.repeat(159)+variant,amountCents:1234,type:'income' as const,date:'2026-10-20',category:'Renda',source:'manual' as const}))};
}
function nearLimit(accountId:string,baseRevision:number,mutationId:string,variant:Variant){
 let low=0,high=10000,best:Body|null=null,iterations=0;
 while(low<=high){
  assert.ok(++iterations<=SEARCH_STEPS,'Finite filler search exhausted');
  const middle=Math.floor((low+high)/2),candidate:Body={expectedAccountId:accountId,baseRevision,mutationId,snapshot:filler(middle,variant),reason:'save'};
  if(Buffer.byteLength(JSON.stringify(candidate))<=MAX){best=candidate;low=middle+1;}else high=middle-1;
 }
 assert.ok(best,'No contractual mass');best.snapshot=validateState(best.snapshot);
 const snapshotBytes=Buffer.byteLength(JSON.stringify(best.snapshot)),wireBytes=Buffer.byteLength(JSON.stringify(best));
 assert.ok(snapshotBytes>=Math.ceil(MAX*0.99)&&snapshotBytes<=MAX&&wireBytes<=MAX,'CONTRACT_MASS_CONFLICT');
 return {body:best,rows:best.snapshot.transactions.length,snapshotBytes,wireBytes,iterations,variant};
}
function authorityLabel(capacity:Capacity,who:Label){
 return {generation:capacity.authority.generations[who],tables:Object.fromEntries(['accounts','auth_identities','migration_ledger'].map(name=>[name,capacity.authority.tables[name].labels?.[who]]))};
}
function financialAuthority(digest:Digests){return {financial:digest.financial,authority:digest.authority};}
function assertOperational(capacity:Capacity,http:number,buckets?:number){
 assert.equal(capacity.operational.counters.requests,http);
 assert.equal(capacity.operational.tables.rate_limit_buckets.hits,1+4*(http-1));
 if(buckets!==undefined)assert.equal(capacity.operational.tables.rate_limit_buckets.count,buckets);
 assert.equal(capacity.operational.counters.realNetwork,0);assert.equal(capacity.operational.counters.outboundDenied,0);assert.equal(capacity.operational.counters.outboundCanaryHits,0);
 assert.equal(capacity.operational.provider.total,0);assert.equal(capacity.operational.provider.followAttempts,0);assert.deepEqual(capacity.operational.provider.stages,{});
}
function assertFinancial(capacity:Capacity,baseline:Capacity,writes:Record<Label,number>,bytes:Record<Label,number[]>){
 for(const who of ['A','B'] as const){
  const count=writes[who],history=Math.min(count,50),minimum=count?Math.max(1,count-49):null;
  assert.equal(bytes[who].length,count);assert.equal(capacity.authority.generations[who],baseline.authority.generations[who]!+count);
  for(const name of ['accounts','auth_identities'])assert.deepEqual(capacity.authority.tables[name].labels?.[who],baseline.authority.tables[name].labels?.[who]);
  const ledger=capacity.authority.tables.migration_ledger.labels![who] as Scalar&{minDataGeneration:number;states:unknown;shadowStates:unknown};
  const initial=baseline.authority.tables.migration_ledger.labels![who] as typeof ledger;
  assert.equal(ledger.count,initial.count);assert.equal(ledger.minDataGeneration,count);assert.equal(ledger.maxDataGeneration,count);assert.deepEqual(ledger.states,initial.states);
  assert.deepEqual(ledger.shadowStates,count?{consistent:0,unverified:1}:initial.shadowStates);
  for(const name of ['account_current','cloud_current']){
   const table=capacity.financial.tables[name].labels![who];assert.equal(table.count,count?1:0);assert.equal(table.minRevision,count||null);assert.equal(table.maxRevision,count||null);assert.equal(table.snapshotBytes,count?bytes[who].at(-1):0);
  }
  for(const name of ['account_history','cloud_history']){
   const table=capacity.financial.tables[name].labels![who];assert.equal(table.count,history);assert.equal(table.minRevision,minimum);assert.equal(table.maxRevision,count||null);assert.equal(table.snapshotBytes,bytes[who].slice(-50).reduce((sum,n)=>sum+n,0));
  }
  for(const name of ['account_mutations','cloud_mutations','account_mutation_protocols']){
   const table=capacity.financial.tables[name].labels![who];assert.equal(table.count,count);assert.equal(table.minRevision,count?1:null);assert.equal(table.maxRevision,count||null);
  }
 }
 for(const name of FINANCIAL){const table=capacity.financial.tables[name];assert.equal(table.count,table.labels!.A.count!+table.labels!.B.count!);}
 for(const [main,shadow]of [['account_current','cloud_current'],['account_history','cloud_history']])for(const who of ['A','B'] as const)assert.deepEqual(capacity.financial.tables[main].labels![who],capacity.financial.tables[shadow].labels![who]);
}

function cacheDirectives(header:string|null):{tokens:string[];valid:boolean}{
 if(header===null)return {tokens:['missing'],valid:false};
 if(header.length>8192||[...header].some(char=>{const code=char.charCodeAt(0);return (code<32&&code!==9)||code===127;}))return {tokens:['invalid'],valid:false};
 const parts:string[]=[];let start=0,quoted=false,escaped=false;
 for(let index=0;index<header.length;index++){
  const char=header[index];if(escaped){escaped=false;continue;}if(quoted&&char==='\\'){escaped=true;continue;}if(char==='"'){quoted=!quoted;continue;}if(char===','&&!quoted){parts.push(header.slice(start,index));start=index+1;}
 }
 if(quoted||escaped)return {tokens:['invalid'],valid:false};parts.push(header.slice(start));if(parts.length>64)return {tokens:['invalid'],valid:false};
 const token=/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/,quotedValue=/^"(?:[^"\\]|\\[\t -~])*"$/;const tokens:string[]=[];let valid=true;
 for(const raw of parts){
  const part=raw.replace(/^[ \t]+|[ \t]+$/g,''),equal=part.indexOf('='),name=(equal===-1?part:part.slice(0,equal)).replace(/[ \t]+$/g,''),value=equal===-1?null:part.slice(equal+1).replace(/^[ \t]+|[ \t]+$/g,'');
  if(!token.test(name)||(value!==null&&!token.test(value)&&!quotedValue.test(value))){valid=false;tokens.push('invalid');continue;}
  const lower=name.toLowerCase();tokens.push(['private','no-store','public'].includes(lower)?lower+(value===null?'':'-with-value'):'other');
 }
 return {tokens:[...new Set(tokens)].sort(),valid};
}

async function main(){
 const args=process.argv.slice(2);assert.equal(args.length,4);assert.equal(args[0],'--phase');assert.equal(args[1],'P3');assert.equal(args[2],'--attempt');assert.equal(args[3],ATTEMPT_ID);assert.deepEqual(PHASES,['P3']);
 const phase:Phase='P3',context=await childContext(phase),output=(name:string)=>join(context.output,name);
 let fixture:Runtime|undefined,closed=false,where=scope('STARTUP'),firstFailure:Record<string,unknown>|null=null;
 const measurements:{phase:Phase;attemptId:string;configuration:unknown;socket?:unknown;freeDisk?:unknown;window?:unknown;startup?:unknown;issuance:unknown[];completion:unknown[];operations:unknown[];resourceSamples:{kind:string;sample:unknown}[];checkpoints:Checkpoint[];observerCosts:unknown[];acceptedExpected:unknown[];concurrency:unknown[];finalLedger?:unknown;limits:unknown}={phase,attemptId:ATTEMPT_ID,configuration:{policy:Object.fromEntries(RULES.map((rule,index)=>[rule,{limit:POLICY[index],windowMs:WINDOW}])),flags:{read:true,write:true,shadow:true},bank:'none',port:5290,artifactManifest:RELEASE,checkpointSchedule:CHECKPOINTS},issuance:[],completion:[],operations:[],resourceSamples:[],checkpoints:[],observerCosts:[],acceptedExpected:[],concurrency:[],limits:LIMITS};
 const issued:Expected[]=[],completed:{slot:number;stage:string;operationIndex:number;label:Label|null;method:string;route:string;status:number}[]=[],newIds=new Set<string>(),original:Recipe[]=[],snapshotSizes:Record<Label,number[]>={A:[],B:[]};
 const writes:Record<Label,number>={A:0,B:0};let inFlight=0,observedInFlightMax=0;
 const expected:Expected[]=[
  {stage:'BOOTSTRAP',operationIndex:0,label:null,method:'GET',route:'/api/v1/health',status:200},
  ...(['A','B'] as const).flatMap(label=>[{stage:'BOOTSTRAP',operationIndex:0,label,method:'GET' as const,route:'/api/v1/account',status:200 as const},{stage:'BOOTSTRAP',operationIndex:0,label,method:'GET' as const,route:ROUTE,status:200 as const}]),
  ...Array.from({length:51},(_,i)=>({stage:'SEQUENTIAL',operationIndex:i+1,label:'A' as const,method:'PUT' as const,route:ROUTE,status:200 as const})),
  ...Array.from({length:51},(_,i)=>({stage:'REPLAY',operationIndex:i+1,label:'A' as const,method:'PUT' as const,route:ROUTE,status:i===0?409 as const:200 as const})),
  {stage:'SAME_A',operationIndex:1,label:'A',method:'PUT',route:ROUTE,status:'SAME_A_PAIR'},
  {stage:'SAME_A',operationIndex:2,label:'A',method:'PUT',route:ROUTE,status:'SAME_A_PAIR'},
  {stage:'CROSS_ACCOUNT',operationIndex:1,label:'A',method:'PUT',route:ROUTE,status:200},
  {stage:'CROSS_ACCOUNT',operationIndex:2,label:'B',method:'PUT',route:ROUTE,status:200}
 ];
 const sample=async(kind:string)=>{
  tag(where,'RESOURCE_OBSERVATION');assert.ok(fixture);const value=await resources(context,fixture.info.runDir);
  assert.ok(measurements.resourceSamples.length<256);measurements.resourceSamples.push({kind,sample:value});return value;
 };
 const freshId=()=>{const value=randomUUID();assert.equal(newIds.has(value),false);newIds.add(value);assert.ok(newIds.size<=55);return value;};
 try{
  tag(where,'PHASE_CONTRACT');assert.equal(expected.length,111);
  const {createHostedFixture}=await import(new URL('./helpers/saas-hosted-runtime.mjs',import.meta.url).href);
  fixture=await createHostedFixture({artifact:join(PACKAGE,'dist'),port:5290,phase:'v1',flags:{read:true,write:true,shadow:true},policy:Object.fromEntries(RULES.map((rule,index)=>[rule,{limit:POLICY[index],windowMs:WINDOW}])),bank:'none'}) as Runtime;
  assert.equal(fixture.info.manifestHash,RELEASE);assert.equal(fixture.info.ephemeral,true);assert.deepEqual(fixture.info.migrations,{count:3,reapplied:false});assert.equal(typeof fixture.observeCapacity,'function');assert.equal(typeof fixture.digestCapacityRows,'function');
  measurements.socket=await observeRuntimeSocket(context,fixture.info.runDir);
  await persist(output('runtime-ownership.json'),{pid:process.pid,runDir:fixture.info.runDir,runId:fixture.info.runId,ephemeral:true,manifestHash:fixture.info.manifestHash});
  measurements.startup=await sample('STARTUP');
  const cookies={A:fixture.issueSession('A').cookie,B:fixture.issueSession('B').cookie},accounts={A:'',B:''},origin='http://127.0.0.1:5290';
  tag(where,'RESOURCE_BUDGET');measurements.freeDisk=await checkFreeDisk(context);
  const window=Math.floor(Date.now()/WINDOW),headroomMs=(window+1)*WINDOW-Date.now();tag(where,'WINDOW_HEADROOM');assert.ok(headroomMs>=210000);measurements.window={index:window,windowMs:WINDOW,preRequestHeadroomMs:headroomMs};
  const request=async(label:Label|null,method:'GET'|'PUT',route:string,body?:Body,recipe?:Recipe):Promise<Reply>=>{
   // No await precedes slot reservation. Both calls in a pair issue distinct closed-ledger slots.
   const local=scope(where.stage,where.operationIndex),slot=issued.length;let sent=false;
   try{
    tag(local,'REQUEST_DEADLINE');assert.ok(Date.now()<context.workDeadlineAt);tag(local,'WINDOW_REQUEST');assert.equal(Math.floor(Date.now()/WINDOW),window);
    const next=expected[slot];tag(local,'REQUEST_SEQUENCE_NEXT');assert.ok(next);tag(local,'REQUEST_SEQUENCE_MATCH');assert.deepEqual({stage:local.stage,operationIndex:local.operationIndex,label,method,route},{stage:next.stage,operationIndex:next.operationIndex,label:next.label,method:next.method,route:next.route});
    const text=body?JSON.stringify(body):undefined,wireBytes=text?Buffer.byteLength(text):0;
    tag(local,'REQUEST_WIRE_BYTES');if(body){const size=Buffer.byteLength(JSON.stringify(body.snapshot));assert.ok(size>=Math.ceil(MAX*0.99)&&size<=MAX&&wireBytes<=MAX);}
    if(recipe){tag(local,'REPLAY_BODY_EXACT');assert.equal(sha(text!),recipe.wireHash);assert.equal(sha(JSON.stringify(body!.snapshot)),recipe.snapshotHash);assert.equal(body!.mutationId,recipe.mutationId);assert.equal(body!.baseRevision,recipe.baseRevision);}
    issued.push(next);sent=true;inFlight++;observedInFlightMax=Math.max(observedInFlightMax,inFlight);assert.ok(inFlight<=2);measurements.issuance.push({slot,phase,stage:local.stage,operationIndex:local.operationIndex,label,method,route,wireBytes,startedAt:Date.now()});
    const started=performance.now(),response=await fetch(origin+route,{method,redirect:'manual',headers:{Origin:origin,'X-Finance-App':'1','Content-Type':'application/json',...(label?{cookie:cookies[label]}:{})},...(text?{body:text}:{}),signal:AbortSignal.timeout(Math.max(1,context.workDeadlineAt-Date.now()))});
    const bytes=Buffer.from(await response.arrayBuffer()),latencyMs=performance.now()-started,cache=cacheDirectives(response.headers.get('cache-control')),contentType=response.headers.get('content-type');
    completed.push({slot,stage:local.stage,operationIndex:local.operationIndex,label,method,route,status:response.status});measurements.completion.push({slot,phase,stage:local.stage,operationIndex:local.operationIndex,label,method,route,status:response.status,wireBytes,responseBytes:bytes.length,latencyMs,completedAt:Date.now(),cacheControlTokens:cache.tokens,contentTypeKind:contentType===null?'MISSING':/^application\/json/.test(contentType)?'JSON':'OTHER'});
    tag(local,'HTTP_STATUS');if(next.status==='SAME_A_PAIR')assert.ok(response.status===200||response.status===409);else assert.equal(response.status,next.status);
    tag(local,'HTTP_CONTENT_TYPE');assert.match(contentType??'',/^application\/json/);tag(local,'HTTP_CACHE_SYNTAX');assert.equal(cache.valid,true);tag(local,'HTTP_CACHE_PROTECTION');assert.ok(cache.tokens.includes('private')&&cache.tokens.includes('no-store')&&!cache.tokens.includes('public')&&!cache.tokens.includes('public-with-value'));
    tag(local,'HTTP_JSON_DECODE');const value=JSON.parse(bytes.toString());
    if(response.status===409){tag(local,'BODY_CONFLICT');assert.equal(value.error?.code,local.stage==='REPLAY'?'MUTATION_RESULT_PRUNED':'REVISION_CONFLICT');}
    else if(body){
     const accepted=value as Envelope;tag(local,recipe?'BODY_REPLAY':'BODY_SAVE_RESPONSE');assert.equal(accepted.accountId,accounts[label!]);assert.equal(accepted.revision,recipe?.revision??body.baseRevision+1);assert.equal(sha(JSON.stringify(accepted.snapshot)),recipe?.snapshotHash??sha(JSON.stringify(body.snapshot)));assert.ok(typeof accepted.updatedAt==='string'&&Number.isFinite(Date.parse(accepted.updatedAt)));
     if(recipe){assert.equal(accepted.updatedAt,recipe.updatedAt);assert.equal(sha(JSON.stringify(value)),recipe.resultHash);}
    }
    return {slot,status:response.status,value,resultHash:sha(JSON.stringify(value))};
   }catch(error){const detail=failure(error,local);firstFailure??=detail;throw new PhaseFailure(detail);}finally{if(sent)inFlight--;}
  };
  where=scope('BOOTSTRAP');const health=await request(null,'GET','/api/v1/health');tag(where,'BODY_HEALTH');assert.deepEqual(health.value,{ready:true});
  for(const who of ['A','B'] as const){
   const account=(await request(who,'GET','/api/v1/account')).value as {accountId:string};tag(where,'BODY_ACCOUNT');assert.match(account.accountId,/^[a-f\d-]{36}$/i);accounts[who]=account.accountId;
   const initial=(await request(who,'GET',ROUTE)).value as Envelope;tag(where,'BODY_SNAPSHOT_INITIAL');assert.equal(initial.accountId,accounts[who]);assert.equal(initial.revision,0);assert.equal(initial.snapshot,null);
  }
  tag(where,'BODY_ACCOUNT_DISTINCT');assert.notEqual(accounts.A,accounts.B);
  const checkpoint=async(name:string,wantDigest=true):Promise<Checkpoint>=>{
   assert.equal(name,CHECKPOINTS[measurements.checkpoints.length]);tag(where,'PHASE_CONTRACT');assert.ok(fixture);
   const capacity=await fixture.observeCapacity();measurements.observerCosts.push({checkpoint:name,kind:'summary',...capacity.cost});
   const digest=wantDigest?await fixture.digestCapacityRows():null;if(digest)measurements.observerCosts.push({checkpoint:name,kind:'digest',...digest.cost});
   const resource=await sample('CHECKPOINT_'+name),value={name,capacity,digest,resources:resource};measurements.checkpoints.push(value);
   tag(where,'OPERATIONAL_INTEGRITY');assertOperational(capacity,completed.length);return value;
  };
  const baseline=await checkpoint('BASELINE');tag(where,'FRESH_BASELINE');assertFinancial(baseline.capacity,baseline.capacity,writes,snapshotSizes);
  for(const name of FINANCIAL)assert.equal(baseline.capacity.financial.tables[name].count,0);
  const record=(body:Body,mass:ReturnType<typeof nearLimit>,reply:Reply):Recipe=>{
   const accepted=reply.value as Envelope;
   return {mutationId:body.mutationId,baseRevision:body.baseRevision,rows:mass.rows,variant:mass.variant,snapshotBytes:mass.snapshotBytes,wireBytes:mass.wireBytes,snapshotHash:sha(JSON.stringify(body.snapshot)),wireHash:sha(JSON.stringify(body)),resultHash:reply.resultHash,revision:accepted.revision,updatedAt:accepted.updatedAt!};
  };
  for(let index=1;index<=51;index++){
   where=scope('SEQUENTIAL',index);const before=await sample('SAVE_BEFORE');tag(where,'REQUEST_WIRE_BYTES');const mass=nearLimit(accounts.A,index-1,freshId(),'S');
   const reply=await request('A','PUT',ROUTE,mass.body),accepted=record(mass.body,mass,reply);original.push(accepted);writes.A++;snapshotSizes.A.push(mass.snapshotBytes);
   const after=await sample('SAVE_AFTER');measurements.operations.push({stage:'SEQUENTIAL',operationIndex:index,snapshotBytes:mass.snapshotBytes,wireBytes:mass.wireBytes,rows:mass.rows,searchIterations:mass.iterations,revision:accepted.revision,before,after});
   const {mutationId,...safe}=accepted;measurements.acceptedExpected.push({operationIndex:index,mutationFingerprint:sha(mutationId),...safe});
   if(index===50||index===51){const boundary=await checkpoint(index===50?'SAVE_50':'SAVE_51',index===51);tag(where,'RETENTION');assertFinancial(boundary.capacity,baseline.capacity,writes,snapshotSizes);tag(where,'ISOLATION');assert.deepEqual(boundary.capacity.financial.labels.B,baseline.capacity.financial.labels.B);assert.deepEqual(authorityLabel(boundary.capacity,'B'),authorityLabel(baseline.capacity,'B'));if(boundary.digest)assert.equal(boundary.digest.financial.labels.B.digest,baseline.digest!.financial.labels.B.digest);}
  }
  tag(where,'RETENTION');assert.equal(original.length,51);assert.equal(newIds.size,51);assert.equal(writes.A,51);
  where=scope('REPLAY');const preReplay=await checkpoint('PRE_REPLAY');
  for(let index=1;index<=51;index++){
   where=scope('REPLAY',index);const before=await sample('REPLAY_BEFORE'),recipe=original[index-1];
   tag(where,'REPLAY_BODY_EXACT');const body:Body={expectedAccountId:accounts.A,baseRevision:recipe.baseRevision,mutationId:recipe.mutationId,snapshot:validateState(filler(recipe.rows,recipe.variant)),reason:'save'};
   const reply=await request('A','PUT',ROUTE,body,recipe);const after=await sample('REPLAY_AFTER');measurements.operations.push({stage:'REPLAY',operationIndex:index,status:reply.status,originalRevision:recipe.revision,originalResultHash:recipe.resultHash,responseResultHash:reply.resultHash,before,after});
  }
  const postReplay=await checkpoint('POST_REPLAY');tag(where,'REPLAY_NO_WRITE');assert.deepEqual(preReplay.capacity.financial,postReplay.capacity.financial);assert.deepEqual(preReplay.capacity.authority,postReplay.capacity.authority);assert.deepEqual(financialAuthority(preReplay.digest!),financialAuthority(postReplay.digest!));
  assert.equal(postReplay.capacity.operational.counters.requests-preReplay.capacity.operational.counters.requests,51);assert.equal(postReplay.capacity.operational.tables.rate_limit_buckets.hits!-preReplay.capacity.operational.tables.rate_limit_buckets.hits!,204);
  where=scope('SAME_A');const sameBase=await checkpoint('SAME_A_BASELINE');tag(where,'REPLAY_NO_WRITE');assert.deepEqual(financialAuthority(postReplay.digest!),financialAuthority(sameBase.digest!));
  const beforeSame=await sample('SAME_A_PAIR_BEFORE');tag(where,'REQUEST_WIRE_BYTES');const left=nearLimit(accounts.A,51,freshId(),'X'),right=nearLimit(accounts.A,51,freshId(),'Y');
  const launch=async(cohort:'SAME_A'|'CROSS_ACCOUNT',bodies:[{who:Label;body:Body},{who:Label;body:Body}]):Promise<[Reply,Reply]>=>{
   where=scope(cohort,1);const first=request(bodies[0].who,'PUT',ROUTE,bodies[0].body);where=scope(cohort,2);const second=request(bodies[1].who,'PUT',ROUTE,bodies[1].body);
   const settled=await Promise.allSettled([first,second]);if(settled.some(entry=>entry.status==='rejected'))throw new PhaseFailure(firstFailure??failure(new Error(),where));
   return [(settled[0] as PromiseFulfilledResult<Reply>).value,(settled[1] as PromiseFulfilledResult<Reply>).value];
  };
  const sameReplies=await launch('SAME_A',[{who:'A',body:left.body},{who:'A',body:right.body}]);where=scope('SAME_A');tag(where,'PAIR_RESULTS');assert.deepEqual(sameReplies.map(reply=>reply.status).sort(),[200,409]);
  const winner=sameReplies[0].status===200?0:1,winnerMass=winner===0?left:right;writes.A++;snapshotSizes.A.push(winnerMass.snapshotBytes);
  const afterSame=await sample('SAME_A_PAIR_AFTER');measurements.concurrency.push({cohort:'SAME_A',slots:sameReplies.map(reply=>reply.slot),statuses:sameReplies.map(reply=>reply.status),winnerInput:winner,revision:52,requests:[left,right].map((mass,index)=>({mutationFingerprint:sha(mass.body.mutationId),baseRevision:mass.body.baseRevision,snapshotHash:sha(JSON.stringify(mass.body.snapshot)),wireHash:sha(JSON.stringify(mass.body)),resultHash:sameReplies[index].resultHash,status:sameReplies[index].status,revision:sameReplies[index].status===200?52:null,updatedAt:sameReplies[index].status===200?(sameReplies[index].value as Envelope).updatedAt:null})),before:beforeSame,after:afterSame});
  const samePost=await checkpoint('SAME_A_POST');tag(where,'RETENTION');assertFinancial(samePost.capacity,baseline.capacity,writes,snapshotSizes);tag(where,'ISOLATION');assert.deepEqual(samePost.capacity.financial.labels.B,sameBase.capacity.financial.labels.B);assert.equal(samePost.digest!.financial.labels.B.digest,sameBase.digest!.financial.labels.B.digest);assert.deepEqual(authorityLabel(samePost.capacity,'B'),authorityLabel(sameBase.capacity,'B'));
  where=scope('CROSS_ACCOUNT');const crossBase=await checkpoint('CROSS_BASELINE');tag(where,'REPLAY_NO_WRITE');assert.deepEqual(financialAuthority(crossBase.digest!),financialAuthority(samePost.digest!));
  const beforeCross=await sample('CROSS_PAIR_BEFORE');tag(where,'REQUEST_WIRE_BYTES');const crossA=nearLimit(accounts.A,52,freshId(),'A'),crossB=nearLimit(accounts.B,0,freshId(),'B');
  const crossReplies=await launch('CROSS_ACCOUNT',[{who:'A',body:crossA.body},{who:'B',body:crossB.body}]);where=scope('CROSS_ACCOUNT');tag(where,'PAIR_RESULTS');assert.deepEqual(crossReplies.map(reply=>reply.status),[200,200]);writes.A++;writes.B++;snapshotSizes.A.push(crossA.snapshotBytes);snapshotSizes.B.push(crossB.snapshotBytes);
  const afterCross=await sample('CROSS_PAIR_AFTER');measurements.concurrency.push({cohort:'CROSS_ACCOUNT',slots:crossReplies.map(reply=>reply.slot),statuses:crossReplies.map(reply=>reply.status),revisions:{A:53,B:1},requests:[crossA,crossB].map((mass,index)=>({label:index===0?'A':'B',mutationFingerprint:sha(mass.body.mutationId),baseRevision:mass.body.baseRevision,snapshotHash:sha(JSON.stringify(mass.body.snapshot)),wireHash:sha(JSON.stringify(mass.body)),resultHash:crossReplies[index].resultHash,revision:(crossReplies[index].value as Envelope).revision,updatedAt:(crossReplies[index].value as Envelope).updatedAt})),before:beforeCross,after:afterCross});
  const crossPost=await checkpoint('CROSS_POST');tag(where,'RETENTION');assertFinancial(crossPost.capacity,baseline.capacity,writes,snapshotSizes);tag(where,'ISOLATION');assert.notEqual(crossPost.digest!.financial.labels.B.digest,crossBase.digest!.financial.labels.B.digest);assert.equal(crossPost.capacity.authority.generations.B,crossBase.capacity.authority.generations.B!+1);
  where=scope('FINAL_INTEGRITY');const final=await checkpoint('FINAL_QUIESCENT');tag(where,'REPLAY_NO_WRITE');assert.deepEqual(financialAuthority(final.digest!),financialAuthority(crossPost.digest!));tag(where,'RETENTION');assertFinancial(final.capacity,baseline.capacity,writes,snapshotSizes);assert.deepEqual(writes,{A:53,B:1});assert.equal(newIds.size,55);assert.equal(writes.A+writes.B,54);
  for(const name of ['account_mutations','cloud_mutations','account_mutation_protocols'])assert.equal(final.capacity.financial.tables[name].count,54);
  tag(where,'OPERATIONAL_INTEGRITY');assertOperational(final.capacity,111,12);assert.deepEqual(final.capacity.operational.counters.statuses,{'200':109,'409':2});assert.equal(final.capacity.operational.tables.rate_limit_buckets.hits,441);
  tag(where,'REQUEST_COUNT_FINAL');assert.equal(issued.length,111);assert.equal(completed.length,111);assert.equal(new Set(completed.map(entry=>entry.slot)).size,111);assert.equal(measurements.resourceSamples.length,219);assert.equal(inFlight,0);assert.equal(observedInFlightMax,2);
  tag(where,'REQUEST_SEQUENCE_FINAL');assert.deepEqual(issued,expected);assert.deepEqual([...completed].sort((a,b)=>a.slot-b.slot).map(({stage,operationIndex,label,method,route})=>({stage,operationIndex,label,method,route})),expected.map(({stage,operationIndex,label,method,route})=>({stage,operationIndex,label,method,route})));
  assert.deepEqual(measurements.checkpoints.map(checkpoint=>checkpoint.name),CHECKPOINTS);assert.deepEqual(completed.reduce<Record<string,number>>((counts,row)=>{counts[String(row.status)]=(counts[String(row.status)]??0)+1;return counts;},{}),{'200':109,'409':2});
  tag(where,'WINDOW_FINAL');assert.equal(Math.floor(Date.now()/WINDOW),window);
  measurements.finalLedger={HTTP:111,reads:4,mutations:106,A_mutations:105,B_mutations:1,successfulWrites:54,finalRevisions:writes,quotaBuckets:12,quotaHits:441,completionOrder:completed.map(entry=>entry.slot),inFlightMaximum:observedInFlightMax};
 }catch(error){firstFailure??=failure(error,where);}
 finally{
  where=scope('CLEANUP');tag(where,'FIXTURE_CLEANUP');if(fixture){try{await stopFixtureDiskSampling(context,fixture.info.runDir);await fixture.close();closed=await access(fixture.info.runDir).then(()=>false,error=>(error as NodeJS.ErrnoException).code==='ENOENT');if(closed)process.send?.({type:'fixture-closed'});}catch(error){firstFailure??=failure(error,where);}}
  if(!closed)firstFailure??={...assertionAttribution(where),code:'FIXTURE_DIRECTORY_NOT_REMOVED'};
  await persist(output('measurements.json'),measurements);await persist(output('result.json'),{phase,attemptId:ATTEMPT_ID,g3ReviewSha256:context.g3Sha256,freezeSha256:context.freezeSha256,status:firstFailure?'RED':'PASS',firstFailure,uniqueResult:1,retries:0,skip:0,todo:0,cancel:0,fixtureClosed:closed,scope:'Local compiled Worker and disposable D1, synthetic only; no production/SLO claim'});if(firstFailure)process.exitCode=1;
 }
}
main().catch(()=>{process.stderr.write('H6 P3 blocked before fixture initialization; inspect the runner G3 gate/context.\n');process.exitCode=1;});
