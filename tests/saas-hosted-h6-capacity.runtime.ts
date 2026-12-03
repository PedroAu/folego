import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {access} from 'node:fs/promises';
import {join} from 'node:path';
import {emptyState,validateState,type State} from '../src/core.ts';

const {PACKAGE,RELEASE,PHASES,LIMITS,childContext,persist,resources,sha,stopFixtureDiskSampling,systemErrorDescriptor,systemErrorFrames,observeRuntimeSocket,ATTEMPT_ID,ASSERTION_STAGES,assertionAttribution,assertionMarkerFrames}=await import(new URL('../qa/saas-01-h6-capacity-checkpoint/dev/run-phase.mjs',import.meta.url).href);
type Label='A'|'B';type Phase='P0'|'P1'|'P2';
type Scalar={count:number|null;minRevision?:number|null;maxRevision?:number|null;snapshotBytes?:number;maxDataGeneration?:number|null};
type Summary=Scalar&{present:boolean;labels?:Record<Label,Scalar>};
type Capacity={financial:{tables:Record<string,Summary>;labels:Record<Label,{tables:Record<string,Scalar>}>};authority:{tables:Record<string,Summary>;generations:Record<Label,number|null>};operational:{tables:Record<string,Summary&{hits?:number}>;counters:{requests:number;realNetwork:number;outboundDenied:number;outboundCanaryHits:number;statuses:Record<string,number>};provider:{total:number;followAttempts:number;stages:Record<string,number>};configuration:unknown};cost:{queryCount:number;durationMs:number}};
type Digests={financial:{labels:Record<Label,{digest:string}>;tables:unknown};authority:{tables:unknown};cost:{rowsRead:number;maxRowBytes:number;queryCount:number;durationMs:number}};
type Runtime={info:{runDir:string;runId:string;manifestHash:string;ephemeral:boolean;migrations:{count:number;reapplied:boolean}};issueSession(label:Label):{cookie:string};observeCapacity():Promise<Capacity>;digestCapacityRows():Promise<Digests>;close():Promise<void>};
type Envelope={accountId:string;revision:number;snapshot:State|null;updatedAt:string|null};
type Body={expectedAccountId:string;baseRevision:number;mutationId:string;snapshot:State;reason:'save'};
type Call={phase:Phase;label:Label|null;method:'GET'|'PUT';route:string;status:number;wireBytes:number;responseBytes:number;latencyMs:number;cacheControlTokens:string[];contentTypeKind:'JSON'|'OTHER'|'MISSING'};
const MAX=1024*1024,WINDOW=4000000000000,SEARCH_STEPS=16;
const FINANCIAL=['account_current','account_history','account_mutations','account_mutation_protocols','cloud_current','cloud_history','cloud_mutations'];
const RULES=['admission','auth','read','mutation','restore','health'];
const CONTRACT={P0:{saves:10,http:15,policy:[14,12,2,10,1,1],buckets:10,hits:57},P1:{saves:1,http:7,policy:[6,4,2,2,1,1],buckets:10,hits:25},P2:{saves:3,http:8,policy:[7,5,2,3,1,1],buckets:10,hits:29}};
const snapshotRoute='/api/v1/finance/snapshot';
const identity=(capacity:Capacity,label:Label)=>({generation:capacity.authority.generations[label],tables:Object.fromEntries(['accounts','auth_identities','migration_ledger'].map(table=>[table,capacity.authority.tables[table].labels?.[label]]))});
const stateDigests=(digests:Digests)=>({financial:digests.financial,authority:digests.authority});
function checkOperational(capacity:Capacity,http:number,expectedBuckets?:number){
 assert.equal(capacity.operational.counters.requests,http);assert.equal(capacity.operational.tables.rate_limit_buckets.hits,1+4*(http-1));if(expectedBuckets!==undefined)assert.equal(capacity.operational.tables.rate_limit_buckets.count,expectedBuckets);
 assert.equal(capacity.operational.counters.realNetwork,0);assert.equal(capacity.operational.counters.outboundDenied,0);assert.equal(capacity.operational.counters.outboundCanaryHits,0);assert.equal(capacity.operational.provider.total,0);assert.equal(capacity.operational.provider.followAttempts,0);assert.deepEqual(capacity.operational.provider.stages,{});
}
function checkWrites(before:Capacity,after:Capacity,count:number){
 assert.equal(after.financial.tables.account_current.labels!.A.count,1);assert.equal(after.financial.tables.cloud_current.labels!.A.count,1);
 for(const table of ['account_current','cloud_current'])assert.equal(after.financial.tables[table].labels!.A.maxRevision,count);
 for(const table of FINANCIAL.filter(table=>!table.endsWith('_current'))){assert.equal(after.financial.tables[table].labels!.A.count,before.financial.tables[table].labels!.A.count!+count);assert.equal(after.financial.tables[table].labels!.A.minRevision,1);assert.equal(after.financial.tables[table].labels!.A.maxRevision,count);}
 assert.equal(after.authority.generations.A,before.authority.generations.A!+count);assert.deepEqual(after.financial.labels.B,before.financial.labels.B);assert.deepEqual(identity(after,'B'),identity(before,'B'));
 for(const table of ['account_current','account_history']){const shadow=table.replace('account_','cloud_');assert.equal(after.financial.tables[table].labels!.A.snapshotBytes,after.financial.tables[shadow].labels!.A.snapshotBytes);assert.equal(after.financial.tables[table].labels!.A.maxRevision,after.financial.tables[shadow].labels!.A.maxRevision);}
}
function filler(rows:number):State{
 return {...emptyState(),transactions:Array.from({length:rows},(_,index)=>({id:`h6-capacity-${String(index).padStart(6,'0')}`,description:'x'.repeat(160),amountCents:1234,type:'income' as const,date:'2026-10-20',category:'Renda',source:'manual' as const}))};
}
function nearLimit(accountId:string,baseRevision:number){
 const mutationId=randomUUID();let low=0,high=10000,best:Body|null=null,iterations=0;
 while(low<=high){assert.ok(++iterations<=SEARCH_STEPS,'Finite filler search exhausted');const middle=Math.floor((low+high)/2),candidate:Body={expectedAccountId:accountId,baseRevision,mutationId,snapshot:filler(middle),reason:'save'},wireBytes=Buffer.byteLength(JSON.stringify(candidate));if(wireBytes<=MAX){best=candidate;low=middle+1;}else high=middle-1;}
 assert.ok(best,'No contractual mass');best.snapshot=validateState(best.snapshot);const snapshotBytes=Buffer.byteLength(JSON.stringify(best.snapshot)),wireBytes=Buffer.byteLength(JSON.stringify(best));assert.ok(snapshotBytes>=Math.ceil(MAX*0.99)&&snapshotBytes<=MAX&&wireBytes<=MAX,'CONTRACT_MASS_CONFLICT');return {body:best,snapshotBytes,wireBytes,iterations,rows:best.snapshot.transactions.length};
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
 const args=process.argv.slice(2);assert.equal(args.length,4);assert.equal(args[0],'--phase');assert.equal(args[2],'--attempt');assert.equal(args[3],ATTEMPT_ID);assert.ok(PHASES.includes(args[1]));const phase=args[1] as Phase,context=await childContext(phase),contract=CONTRACT[phase];
 const path=(name:string)=>join(context.output,name);let fixture:Runtime|undefined,stage='STARTUP',failed=false,closed=false;
 const measurements:{phase:Phase;attemptId:string;socket?:unknown;configuration:unknown;window?:unknown;startup?:unknown;checkpoints:unknown[];requests:Call[];attempts:unknown[];preparedOperations:unknown[];operations:unknown[];digests:unknown[];observerCosts:unknown[];observations:unknown[];p3BudgetProposal?:unknown;limits:unknown}={phase,attemptId:ATTEMPT_ID,configuration:{policy:Object.fromEntries(RULES.map((key,index)=>[key,{limit:contract.policy[index],windowMs:WINDOW}])),flags:{read:true,write:true,shadow:true},bank:'none',port:5290,artifactManifest:RELEASE},checkpoints:[],requests:[],attempts:[],preparedOperations:[],operations:[],digests:[],observerCosts:[],observations:[],limits:LIMITS};
 let firstFailure:unknown=null,assertionId='PHASE_CONTRACT',assertionFrames:string[]=[];
 const tag=(id:string)=>{assert.ok(Object.hasOwn(ASSERTION_STAGES,id));assertionId=id;assertionFrames=assertionMarkerFrames(tag);};
 try{
  tag('PHASE_CONTRACT');
  const {createHostedFixture}=await import(new URL('./helpers/saas-hosted-runtime.mjs',import.meta.url).href);fixture=await createHostedFixture({artifact:join(PACKAGE,'dist'),port:5290,phase:'v1',flags:{read:true,write:true,shadow:true},policy:Object.fromEntries(RULES.map((key,index)=>[key,{limit:contract.policy[index],windowMs:WINDOW}])),bank:'none'}) as Runtime;
  assert.equal(fixture.info.manifestHash,RELEASE);assert.equal(fixture.info.ephemeral,true);assert.deepEqual(fixture.info.migrations,{count:3,reapplied:false});assert.equal(typeof fixture.observeCapacity,'function');assert.equal(typeof fixture.digestCapacityRows,'function');
  measurements.socket=await observeRuntimeSocket(context,fixture.info.runDir);
  await persist(path('runtime-ownership.json'),{pid:process.pid,runDir:fixture.info.runDir,runId:fixture.info.runId,ephemeral:true,manifestHash:fixture.info.manifestHash});measurements.startup=await resources(context,fixture.info.runDir);
  const cookies={A:fixture.issueSession('A').cookie,B:fixture.issueSession('B').cookie},origin='http://127.0.0.1:5290',accounts={A:'',B:''};
  const observe=async()=>{const value=await fixture!.observeCapacity();measurements.observerCosts.push({kind:'summary',stage,...value.cost});measurements.observations.push({kind:'summary',stage,value});return value;},digest=async()=>{const value=await fixture!.digestCapacityRows();measurements.observerCosts.push({kind:'digest',stage,...value.cost});measurements.observations.push({kind:'digest',stage,value});return value;};
  const window=Math.floor(Date.now()/WINDOW),headroomMs=(window+1)*WINDOW-Date.now();tag('WINDOW_HEADROOM');assert.ok(headroomMs>=210000);measurements.window={index:window,windowMs:WINDOW,preRequestHeadroomMs:headroomMs};
  const expected:{label:Label|null;method:'GET'|'PUT';route:string;status:number}[]=[{label:null,method:'GET',route:'/api/v1/health',status:200},...(['A','B'] as const).flatMap(label=>[{label,method:'GET' as const,route:'/api/v1/account',status:200},{label,method:'GET' as const,route:snapshotRoute,status:200}]),...Array.from({length:contract.saves+(phase==='P1'?1:0)},(_,index)=>({label:'A' as const,method:'PUT' as const,route:snapshotRoute,status:phase==='P1'&&index===1?413:200}))];
  const request=async(label:Label|null,method:'GET'|'PUT',route:string,body?:Body)=>{
   tag('REQUEST_DEADLINE');assert.ok(Date.now()<context.workDeadlineAt);tag('WINDOW_REQUEST');assert.equal(Math.floor(Date.now()/WINDOW),window);const next=expected[measurements.attempts.length];tag('REQUEST_SEQUENCE_NEXT');assert.ok(next,'Unexpected extra HTTP request');tag('REQUEST_SEQUENCE_MATCH');assert.deepEqual({label,method,route},{label:next.label,method:next.method,route:next.route});
   const text=body?JSON.stringify(body):undefined,wireBytes=text?Buffer.byteLength(text):0;tag('REQUEST_WIRE_BYTES');if(next.status===413)assert.ok(wireBytes>MAX&&wireBytes<2*MAX);else if(body)assert.ok(wireBytes<=MAX);
   measurements.attempts.push({phase,label,method,route,wireBytes,startedAt:Date.now()});const started=performance.now(),response=await fetch(origin+route,{method,redirect:'manual',headers:{Origin:origin,'X-Finance-App':'1','Content-Type':'application/json',...(label?{cookie:cookies[label]}:{})},...(text?{body:text}:{}),signal:AbortSignal.timeout(Math.max(1,context.workDeadlineAt-Date.now()))}),bytes=Buffer.from(await response.arrayBuffer()),latencyMs=performance.now()-started;
   const cache=cacheDirectives(response.headers.get('cache-control')),contentType=response.headers.get('content-type');
   measurements.requests.push({phase,label,method,route,status:response.status,wireBytes,responseBytes:bytes.length,latencyMs,cacheControlTokens:cache.tokens,contentTypeKind:contentType===null?'MISSING':/^application\/json/.test(contentType)?'JSON':'OTHER'});
   tag('HTTP_STATUS');assert.equal(response.status,next.status);tag('HTTP_CONTENT_TYPE');assert.match(contentType??'',/^application\/json/);
   tag('HTTP_CACHE_SYNTAX');assert.equal(cache.valid,true);tag('HTTP_CACHE_PROTECTION');assert.ok(cache.tokens.includes('private')&&cache.tokens.includes('no-store')&&!cache.tokens.includes('public')&&!cache.tokens.includes('public-with-value'));
   tag('HTTP_JSON_DECODE');const value=JSON.parse(bytes.toString());return value;
  };
  stage='BOOTSTRAP';const health=await request(null,'GET','/api/v1/health');tag('BODY_HEALTH');assert.deepEqual(health,{ready:true});for(const who of ['A','B'] as const){const account=await request(who,'GET','/api/v1/account');tag('BODY_ACCOUNT');assert.match(account.accountId,/^[a-f\d-]{36}$/i);accounts[who]=account.accountId;const snapshot=await request(who,'GET',snapshotRoute) as Envelope;tag('BODY_SNAPSHOT_INITIAL');assert.equal(snapshot.accountId,accounts[who]);assert.equal(snapshot.revision,0);assert.equal(snapshot.snapshot,null);}tag('BODY_ACCOUNT_DISTINCT');assert.notEqual(accounts.A,accounts.B);
  const baseline=await observe(),initialDigest=await digest();tag('OPERATIONAL_INTEGRITY');checkOperational(baseline,5);measurements.checkpoints.push({at:0,capacity:baseline});measurements.digests.push({at:0,financial:initialDigest.financial,authority:initialDigest.authority,cost:initialDigest.cost});
  for(let index=1;index<=contract.saves;index++){
   stage=`SAVE_${index}`;tag('RESOURCE_OBSERVATION');const before=await resources(context,fixture.info.runDir);
   tag('REQUEST_WIRE_BYTES');const mass=phase==='P0'?null:nearLimit(accounts.A,index-1),body:Body=mass?.body??{expectedAccountId:accounts.A,baseRevision:index-1,mutationId:randomUUID(),snapshot:{...emptyState(),transactions:[{id:`h6-small-${index}`,description:`H6 small ${index}`,amountCents:1234,type:'income',date:'2026-10-20',category:'Renda',source:'manual'}]},reason:'save'};
   measurements.preparedOperations.push({index,snapshotBytes:Buffer.byteLength(JSON.stringify(body.snapshot)),wireBytes:Buffer.byteLength(JSON.stringify(body)),fillerRows:body.snapshot.transactions.length,searchIterations:mass?.iterations??0,expectedStatus:200});
   const accepted=await request('A','PUT',snapshotRoute,body) as Envelope;tag('BODY_SAVE_RESPONSE');assert.equal(accepted.accountId,accounts.A);assert.equal(accepted.revision,index);assert.equal(sha(JSON.stringify(accepted.snapshot)),sha(JSON.stringify(body.snapshot)));assert.ok(typeof accepted.updatedAt==='string'&&Number.isFinite(Date.parse(accepted.updatedAt)));
   tag('RESOURCE_OBSERVATION');const after=await resources(context,fixture.info.runDir);measurements.operations.push({index,requestSnapshotBytes:Buffer.byteLength(JSON.stringify(body.snapshot)),requestWireBytes:Buffer.byteLength(JSON.stringify(body)),fillerRows:body.snapshot.transactions.length,searchIterations:mass?.iterations??0,acceptedRevision:accepted.revision,mutationFingerprint:sha(body.mutationId),before,after});
   if(phase!=='P0'||[1,5,10].includes(index)){const checkpoint=await observe();tag('FINANCIAL_INTEGRITY');checkWrites(baseline,checkpoint,index);tag('OPERATIONAL_INTEGRITY');checkOperational(checkpoint,5+index);measurements.checkpoints.push({at:index,capacity:checkpoint});}
  }
  stage='FINAL_INTEGRITY';const saved=await observe(),savedDigest=await digest();tag('FINANCIAL_INTEGRITY');checkWrites(baseline,saved,contract.saves);assert.equal(savedDigest.financial.labels.B.digest,initialDigest.financial.labels.B.digest);assert.deepEqual(identity(saved,'B'),identity(baseline,'B'));measurements.digests.push({at:'accepted-final',financial:savedDigest.financial,authority:savedDigest.authority,cost:savedDigest.cost});
  if(phase==='P1'){
   stage='OVERSIZED_413';tag('REQUEST_WIRE_BYTES');const near=nearLimit(accounts.A,1),oversized:Body={...near.body,snapshot:validateState(filler(near.rows+4))};measurements.preparedOperations.push({type:'oversized-413',snapshotBytes:Buffer.byteLength(JSON.stringify(oversized.snapshot)),wireBytes:Buffer.byteLength(JSON.stringify(oversized)),searchIterations:near.iterations,expectedStatus:413});assert.ok(Buffer.byteLength(JSON.stringify(oversized.snapshot))>MAX);const denied=await request('A','PUT',snapshotRoute,oversized);tag('BODY_OVERSIZED_RESPONSE');assert.equal(denied.error?.code,'PAYLOAD_TOO_LARGE');
   const rejected=await observe(),rejectedDigest=await digest();tag('FINANCIAL_INTEGRITY');assert.deepEqual(stateDigests(rejectedDigest),stateDigests(savedDigest));assert.deepEqual(rejected.financial,saved.financial);assert.deepEqual(rejected.authority,saved.authority);assert.equal(rejected.operational.counters.requests-saved.operational.counters.requests,1);assert.equal(rejected.operational.tables.rate_limit_buckets.hits!-saved.operational.tables.rate_limit_buckets.hits!,4);assert.equal(rejected.operational.tables.rate_limit_buckets.count,saved.operational.tables.rate_limit_buckets.count);assert.equal(rejected.operational.counters.statuses['413']??0,(saved.operational.counters.statuses['413']??0)+1);
   measurements.operations.push({type:'rejected-413',snapshotBytes:Buffer.byteLength(JSON.stringify(oversized.snapshot)),wireBytes:Buffer.byteLength(JSON.stringify(oversized)),operationalDelta:{http:1,quotaHits:4},financialAuthorityUnchanged:true});measurements.checkpoints.push({at:'after-413',capacity:rejected});measurements.digests.push({at:'after-413',financial:rejectedDigest.financial,authority:rejectedDigest.authority,cost:rejectedDigest.cost});
  }
  const final=await observe();tag('OPERATIONAL_INTEGRITY');checkOperational(final,contract.http,contract.buckets);assert.equal(final.operational.tables.rate_limit_buckets.hits,contract.hits);tag('REQUEST_COUNT_FINAL');assert.equal(measurements.requests.length,expected.length);assert.equal(measurements.attempts.length,expected.length);assert.equal(expected.length,contract.http);tag('REQUEST_SEQUENCE_FINAL');assert.deepEqual(measurements.requests.map(({label,method,route,status})=>({label,method,route,status})),expected);tag('WINDOW_FINAL');assert.equal(Math.floor(Date.now()/WINDOW),window);
  tag('RESOURCE_OBSERVATION');const quiescent=await resources(context,fixture.info.runDir);measurements.checkpoints.push({at:'final-quiescent',capacity:final,resources:quiescent});
  if(phase==='P2'){
   assert.equal(contract.saves,3);measurements.p3BudgetProposal={status:'AWAITING_RUNNER_MERGED_SAMPLES',observedPilotSaves:3,artifact:'budget-proposal.json',P3Authorized:false};
  }
 }catch(error){failed=true;firstFailure={...assertionAttribution({stage,assertionId}),code:error instanceof assert.AssertionError?'CONTRACT_ASSERTION':'PHASE_ERROR',systemError:systemErrorDescriptor(error),frames:systemErrorFrames(error,assertionFrames),frameOrigin:error instanceof assert.AssertionError?'ASSERTION_MARKER':'ERROR_STACK_DATA_PROPERTY'};}
 finally{
  stage='CLEANUP';tag('FIXTURE_CLEANUP');if(fixture){try{await stopFixtureDiskSampling(context,fixture.info.runDir);await fixture.close();closed=await access(fixture.info.runDir).then(()=>false,error=>(error as NodeJS.ErrnoException).code==='ENOENT');if(closed)process.send?.({type:'fixture-closed'});}catch(error){failed=true;firstFailure??={...assertionAttribution({stage,assertionId}),code:'FIXTURE_CLEANUP_FAILED',systemError:systemErrorDescriptor(error)};}}
  if(!closed){failed=true;firstFailure??={...assertionAttribution({stage,assertionId}),code:'FIXTURE_DIRECTORY_NOT_REMOVED'};}
  await persist(path('measurements.json'),measurements);await persist(path('result.json'),{phase,attemptId:ATTEMPT_ID,g0ReviewSha256:context.g0Sha256,freezeSha256:context.freezeSha256,status:failed?'RED':'PASS',firstFailure,uniqueResult:1,retries:0,skip:0,todo:0,cancel:0,fixtureClosed:closed,scope:'Local compiled Worker + disposable D1, synthetic only; no P3 or production claim'});if(failed)process.exitCode=1;
 }
}
main().catch(()=>{process.stderr.write('H6 phase blocked before fixture initialization; inspect the runner gate/context.\n');process.exitCode=1;});
