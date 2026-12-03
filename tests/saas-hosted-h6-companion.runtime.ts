import assert from 'node:assert/strict';
import {readFile,open,statfs} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';

type Phase = 'C0'|'C0F'|'C1'|'C2';
type Sample = {rssBytes:number;disk:{bytes:number};id:number};
type Checkpoint = {summary:{financial:{tables:Record<string,{count:number;labels:Record<string,{count:number}>}>};authority:{generations:Record<string,number|null>}};digests:{financial:unknown;authority:unknown};invariants:{ledgerCount:number;authorityHash:string;quotaCount:number;quotaHits:number}};
const DELIVERY_STAGES=Object.freeze(['RPC_COMPLETE','SEMANTIC_VALIDATED','RETURN_DTO','AFTER_SAMPLE_REQUESTED','AFTER_SAMPLE_ACK'] as const);
type DeliveryStage=(typeof DELIVERY_STAGES)[number];
type Fixture = {info:{runDir:string};command(command:string):Promise<{ok:boolean;status:number}>;markDelivery(command:string,stage:DeliveryStage):void;boundary():Promise<unknown>;checkpoint():Promise<Checkpoint>;close(mode:'COMPLETE'|'ABORT',diskDrained:boolean):Promise<{closed:boolean;removed:boolean;cleanupComplete:boolean;failures:unknown[];steps?:unknown[]}>;counters():{bootstrap:{companionSessions:number;appSessions:number};rpc:{starts:number;completions:number;rejections:number};app:{starts:number;completions:number;statuses:Record<string,number>};boundaryFetches:number;egress:Record<string,{attempts:number;denied:number;canary:number}>;commands:unknown[];delivery:{command:string;stages:DeliveryStage[]}[]}};

const CLEANUP_STAGES=Object.freeze(['BOOT_DISK_DRAIN','BOOT_DISPOSE','BOOT_TEMP_REMOVE','BOOT_DISPOSE_BLOCKED_DISK_ACK','BOOT_DISPOSE_NO_HANDLE','BOOT_TEMP_REMOVE_UNKNOWN_PATH','BOOT_CLOSED_NOTIFY','ACTIVE_DRAIN','OBSERVER_DRAIN','OBSERVER_CLOSE','MINIFLARE_DISPOSE','FIXTURE_TEMP_REMOVE','DISK_ACK']);
const CLEANUP_STATUSES=Object.freeze(['DONE','FAILED','NO_ACK','NOT_CREATED','UNKNOWN_HANDLE','UNKNOWN_PATH','BLOCKED_RUNTIME_DISPOSE','BLOCKED_DISK_ACK']);
const CAUSE_CODES=Object.freeze(['EACCES','EPERM','ENOENT','EEXIST','EBADF','EROFS','EMFILE','ENFILE','EIO','ENOMEM','ENOSPC','ETIMEDOUT','ERR_ASSERTION','FINITE_OPERATION_FAILED']);
const own=(value:unknown,key:string):unknown=>{try{return value!==null&&(typeof value==='object'||typeof value==='function')?Object.getOwnPropertyDescriptor(value,key)?.value:undefined;}catch{return undefined;}};
const cleanupCause=(value:unknown)=>{const code=own(value,'causeCode'),errno=own(value,'errno');return {causeCode:typeof code==='string'&&CAUSE_CODES.includes(code)?code:'FINITE_OPERATION_FAILED',errno:Number.isSafeInteger(errno)?errno:null};};

/** Explicit CLI driver, deliberately outside npm's *.test.ts glob; no test registered on import. */
export async function main(contextPath:string){
 const runner=await import(new URL('../qa/saas-01-h6-companion-checkpoint/dev/run-companion.mjs',import.meta.url).href);
 const context=JSON.parse(await readFile(contextPath,'utf8')),phase=context.phase as Phase;
 assert.equal(context.runnerPid,process.ppid);assert.equal(typeof process.send,'function');assert.ok(Date.now()<context.workDeadlineAt);
 const release=await runner.checkedRelease(context.authorizationPath,phase);assert.equal(release.digest,context.gateSha256);assert.equal(release.value.sourceFreezeSha256,context.sourceFreezeSha256);
 const persist=async(name:string,value:unknown)=>{const handle=await open(join(context.output,name),'wx',0o600);let writeFailure:unknown;try{await handle.writeFile(JSON.stringify(value,null,2)+'\n');await handle.sync();}catch(error){writeFailure=error;}finally{try{await handle.close();}catch(error){writeFailure??=error;}}if(writeFailure)throw writeFailure;};
 const freeBeforeSeeds:{command:string;freeBytes:number}[]=[];
 const checkpoints:string[]=[],resources:{stage:string;value:Sample}[]=[],commandResources:{command:string;before:Sample;after:Sample}[]=[],observations:{name:string;value:Checkpoint}[]=[];
 const finalizationFailures:{stage:string;code:string;descriptor:unknown}[]=[],cleanupRecords:Record<string,unknown>[]=[];
 const retainedFailureKeys=new Set<string>();let bootSteps:readonly string[]=[];
 let finalizationComplete=true;
 let nextMessage=0,fixture:Fixture|undefined,stage='BOOT',firstFailure:unknown=null,startup:Sample|null=null,complete=false,closing=false;
 const ipc=<T>(type:string,ack:string,extra:Record<string,unknown>={}):Promise<T>=>new Promise((yes,no)=>{
  const id=++nextMessage,token=randomUUID();const timer=setTimeout(()=>finish(new Error('IPC_DEADLINE')),Math.max(1,(closing?context.hardDeadlineAt-500:context.workDeadlineAt)-Date.now()));
  const finish=(error?:Error,value?:T)=>{clearTimeout(timer);process.off('message',listener);process.off('disconnect',disconnect);if(error)no(error);else yes(value!);};
  const listener=(message:unknown)=>{const value=message as {type?:string;id?:number;token?:string;value?:T};if(value?.type===ack&&(ack==='SAMPLE_ACK'?value.id===id:value.token===token))finish(undefined,value.value);};
  const disconnect=()=>finish(new Error('IPC_DISCONNECTED'));process.on('message',listener);process.once('disconnect',disconnect);process.send!({type,id,token,...extra},error=>{if(error)finish(new Error('IPC_SEND'));});
 });
 const bootFailure=(value:unknown)=>{const step=own(value,'bootStep'),completed=own(value,'lastCompletedBootStep');return {stage:'BOOT',bootStep:typeof step==='string'&&bootSteps.includes(step)?step:'UNKNOWN_BOOT_STEP',lastCompletedBootStep:typeof completed==='string'&&bootSteps.includes(completed)?completed:null,code:'COMPANION_BOOT_FAILED',descriptor:cleanupCause(own(value,'descriptor'))};};
 const retainFailures=(value:unknown)=>{
  if(!Array.isArray(value))return;
  for(const item of value.slice(0,16)){
   const rawStage=own(item,'stage'),stage=typeof rawStage==='string'&&CLEANUP_STAGES.includes(rawStage)?rawStage:'UNKNOWN_CLEANUP_STEP';
   const failure={stage,code:own(item,'code')==='FIXTURE_CLEANUP_STEP_FAILED'?'FIXTURE_CLEANUP_STEP_FAILED':'UNKNOWN_CLEANUP_FAILURE',descriptor:cleanupCause(own(item,'cause'))};
   const key=JSON.stringify(failure);if(!retainedFailureKeys.has(key)){retainedFailureKeys.add(key);finalizationFailures.push(failure);}finalizationComplete=false;
  }
  if(value.length>16){finalizationComplete=false;finalizationFailures.push({stage:'CLEANUP_RECORDS_BOUND',code:'DRIVER_FINALIZATION_STEP_FAILED',descriptor:cleanupCause(null)});}
 };
 const sanitizedSteps=(value:unknown)=>Array.isArray(value)?value.slice(0,16).map(item=>{const stage=own(item,'stage'),status=own(item,'status');return {stage:typeof stage==='string'&&CLEANUP_STAGES.includes(stage)?stage:'UNKNOWN_CLEANUP_STEP',status:typeof status==='string'&&CLEANUP_STATUSES.includes(status)?status:'UNKNOWN_CLEANUP_STATUS'};}):[];
 const retainCleanup=(kind:'BOOT'|'FIXTURE',result:{closed:boolean;removed:boolean;cleanupComplete:boolean;failures:unknown[];steps?:unknown[]})=>{
  retainFailures(result.failures);cleanupRecords.push({kind,closed:result.closed===true,removed:result.removed===true,cleanupComplete:result.cleanupComplete===true,steps:sanitizedSteps(result.steps)});
  if(result.cleanupComplete!==true){finalizationComplete=false;if(!result.failures?.length)finalizationFailures.push({stage:kind==='BOOT'?'BOOT_CLEANUP_RESULT':'FIXTURE_CLOSE',code:'FIXTURE_CLOSE_INCOMPLETE',descriptor:cleanupCause(null)});}
 };
 const sample=async(label:string)=>{assert.equal(closing,false);const value=await ipc<Sample>('SAMPLE','SAMPLE_ACK');resources.push({stage:label,value});return value;};
 const checkpoint=async(name:string)=>{
  assert.equal(name,context.checkpoints[checkpoints.length]);stage=name;const value=await fixture!.checkpoint();observations.push({name,value});checkpoints.push(name);await sample(name);return value;
 };
 const same=(before:Checkpoint,after:Checkpoint)=>{assert.deepEqual(after.digests.financial,before.digests.financial);assert.deepEqual(after.digests.authority,before.digests.authority);assert.equal(after.invariants.authorityHash,before.invariants.authorityHash);assert.equal(after.invariants.quotaCount,before.invariants.quotaCount);assert.equal(after.invariants.quotaHits,before.invariants.quotaHits);};
 try{
  await ipc('READY','READY_ACK');
  const {createCompanionFixture,companionGraph,COMPANION_BOOT_STEPS}=await import(new URL('./helpers/saas-hosted-h6-companion.mjs',import.meta.url).href);
  bootSteps=COMPANION_BOOT_STEPS;
  fixture=await createCompanionFixture({artifact:context.appDirectory,companion:context.companionDirectory,parent:context.parent,phase,workDeadlineAt:context.workDeadlineAt,expectedAppFiles:context.appFiles,expectedCompanionFiles:context.companionFiles,closureHash:context.closureHash,compatibility:context.compatibility,drizzleDirectory:context.drizzleDirectory,beforeBootFailureCleanup:async()=>{closing=true;await ipc('CLOSING','DISK_DRAINED');return true;},afterBootFailureCleanup:async(result:{closed:boolean;removed:boolean;cleanupComplete:boolean;firstFailure:unknown;failures:unknown[];steps?:unknown[]})=>{firstFailure??=bootFailure(result.firstFailure);retainCleanup('BOOT',result);await new Promise<void>((yes,no)=>process.send!({type:result.cleanupComplete?'CLOSED':'FINALIZATION_INCOMPLETE',failure:firstFailure},error=>error?no(error):yes()));}}) as Fixture;
  startup=await sample('STARTUP');const graph:string[]=companionGraph(phase);let previous:Checkpoint|undefined,preflight:Checkpoint|undefined;
  for(const command of graph){
   stage=command;assert.ok(Date.now()<context.workDeadlineAt);
   if(command==='SEED_B'||command==='SEED_A_NEXT'){const free=await statfs(context.parent),freeBytes=Number(free.bavail)*Number(free.bsize);freeBeforeSeeds.push({command,freeBytes});assert.ok(freeBytes>=context.caps.freeBytes);}
   if(command==='CLOSE')await checkpoint('FINAL');
   const before=await sample('BEFORE_'+command),reply=await fixture.command(command);fixture.markDelivery(command,'AFTER_SAMPLE_REQUESTED');const after=await sample('AFTER_'+command);fixture.markDelivery(command,'AFTER_SAMPLE_ACK');commandResources.push({command,before,after});
   if(!['SECRET_MISSING','SECRET_WRONG','UNKNOWN_COMMAND'].includes(command)){assert.equal(reply.ok,true);assert.equal(reply.status,200);}
   if(command==='PROVISION_PAIR'){
    previous=await checkpoint('BASELINE');assert.equal(previous.invariants.ledgerCount,0);assert.equal(previous.invariants.quotaCount,0);
    if(phase==='C0'){await fixture.boundary();const boundary=await checkpoint('BOUNDARY');same(previous,boundary);previous=boundary;}
   }else if(command==='APP_READ_BEFORE'){const observed=await checkpoint('APP_BEFORE');same(previous!,observed);previous=observed;}
   else if(command==='PREFLIGHT_A'){preflight=await checkpoint('PREFLIGHT');same(previous!,preflight);previous=preflight;}
   else if(['SECRET_MISSING','SECRET_WRONG','UNKNOWN_COMMAND','VERIFY_BEFORE_MIGRATE','MIGRATE_WITHOUT_BACKUP_CONFIRMATION','PREFLIGHT_ACCOUNT_MISMATCH','VERIFY_WHILE_PREPARING','MIGRATE_WITHOUT_RESUME'].includes(command)){const observed=await checkpoint(command);same(previous!,observed);previous=observed;}
   else if(command==='MIGRATE_FAULT_AFTER_COPY'){previous=await checkpoint('FAULT_COPIED');assert.equal(previous.invariants.ledgerCount,1);}
   else if(command==='MIGRATE_A'||command==='RESUME_CONFIRMED_A'){
    previous=await checkpoint('MIGRATED');assert.equal(previous.invariants.ledgerCount,1);assert.equal(previous.summary.authority.generations.A,0);assert.equal(previous.summary.authority.generations.B,null);
    assert.ok(preflight);for(const [table,count]of [['account_current',1],['account_history',phase==='C2'?50:phase==='C1'?3:1],['account_mutations',phase==='C2'?50:phase==='C1'?3:1],['account_mutation_protocols',0]] as const){assert.equal(previous.summary.financial.tables[table].labels.A.count,count);assert.equal(previous.summary.financial.tables[table].labels.B.count,0);}
   }else if(command==='APP_READ_AFTER'){
    const observed=await checkpoint('APP_AFTER');assert.deepEqual(observed.digests.financial,previous!.digests.financial);assert.deepEqual(observed.digests.authority,previous!.digests.authority);assert.equal(observed.invariants.authorityHash,previous!.invariants.authorityHash);assert.equal(observed.invariants.quotaCount,4);assert.equal(observed.invariants.quotaHits,4);previous=observed;
   }else if(command==='VERIFY_A'||command==='MIGRATE_VERIFIED_A'){
    const observed=await checkpoint(command==='VERIFY_A'?'VERIFIED':'REPEATED');assert.deepEqual(observed.digests.financial,previous!.digests.financial);assert.equal(observed.invariants.authorityHash,previous!.invariants.authorityHash);assert.equal(observed.invariants.quotaHits,previous!.invariants.quotaHits);previous=observed;
   }
  }
  assert.deepEqual(checkpoints,context.checkpoints);
  const counters=fixture.counters();assert.deepEqual(counters.bootstrap,{companionSessions:1,appSessions:phase==='C0'?1:0});const expected={C0:16,C0F:13,C1:12,C2:59}[phase];assert.equal(counters.rpc.starts,expected);assert.equal(counters.rpc.completions,expected);assert.equal(counters.rpc.rejections,phase==='C0'?3:0);assert.equal(counters.app.starts,phase==='C0'?2:0);assert.equal(counters.app.completions,phase==='C0'?2:0);assert.deepEqual(counters.app.statuses,phase==='C0'?{'200':2}:{});assert.equal(counters.boundaryFetches,phase==='C0'?4:0);for(const value of Object.values(counters.egress))assert.deepEqual(value,{attempts:0,denied:0,canary:0});assert.deepEqual(counters.delivery,graph.map(command=>({command,stages:[...DELIVERY_STAGES]})));
  complete=true;
 }catch(error){const originalBoot=own(error,'qaBootFailure');if(originalBoot)firstFailure??=bootFailure(originalBoot);retainFailures(own(error,'cleanupFailures'));const trailingSteps=own(error,'cleanupSteps');if(trailingSteps)cleanupRecords.push({kind:'BOOT_ERROR_TRAILING_STEPS',steps:sanitizedSteps(trailingSteps)});firstFailure??={stage,code:'FINITE_DRIVER_ASSERTION',descriptor:runner.descriptor(error)};}
 finally{
  const best=async<T>(cleanupStage:string,operation:()=>Promise<T>):Promise<T|null>=>{
   try{return await operation();}catch(error){const failure={stage:cleanupStage,code:'DRIVER_FINALIZATION_STEP_FAILED',descriptor:runner.descriptor(error)};finalizationFailures.push(failure);firstFailure??=failure;finalizationComplete=false;return null;}
  };
  // Mandatory evidence failures cannot prevent the independent lifecycle/cleanup steps.
  if(fixture)await best('COMMAND_LEDGER_WRITE',()=>persist('command-ledger.json',fixture!.counters()));
  await best('MEASUREMENTS_WRITE',()=>persist('measurements.json',{phase,startup,resources,commandResources,observations,freeBeforeSeeds}));
  if(fixture){
   closing=true;
   const diskDrained=await best('DISK_DRAIN_HANDSHAKE',async()=>{await ipc('CLOSING','DISK_DRAINED');return true;})===true;
   const cleanup=await best('FIXTURE_CLOSE',()=>fixture!.close(complete?'COMPLETE':'ABORT',diskDrained));
   if(cleanup)retainCleanup('FIXTURE',cleanup);
   if(cleanup?.cleanupComplete){await best('CLOSED_NOTIFY',async()=>{await new Promise<void>((yes,no)=>process.send!({type:'CLOSED'},error=>error?no(error):yes()));});}
   else {finalizationComplete=false;firstFailure??={stage:'CLEANUP',code:'FIXTURE_CLOSE_INCOMPLETE'};}
  }
  if(!finalizationComplete)await best('INCOMPLETE_NOTIFY',async()=>{await new Promise<void>((yes,no)=>process.send!({type:'FINALIZATION_INCOMPLETE',failure:firstFailure},error=>error?no(error):yes()));});
  const result=()=>({status:firstFailure?'RED':'PASS',phase,attemptId:context.attemptId,gateSha256:context.gateSha256,sourceFreezeSha256:context.sourceFreezeSha256,checkpoints,firstFailure,finalizationComplete,finalizationFailures,cleanupRecords,retry:0,skip:0,todo:0,cancel:0,localSyntheticOnly:true,workerHeapMeasured:false});
  const written=await best('RESULT_WRITE',async()=>{await persist('result.json',result());return true;});
  if(!written){await best('RESULT_FALLBACK_WRITE',()=>persist('result-finalization-failed.json',result()));await best('RESULT_FAILURE_NOTIFY',async()=>{await new Promise<void>((yes,no)=>process.send!({type:'FINALIZATION_INCOMPLETE',failure:firstFailure},error=>error?no(error):yes()));});}
 }
 return firstFailure?1:0;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const args=process.argv.slice(2);if(args.length!==2||args[0]!=='--context'){process.stderr.write('OWNING_RUNNER_REQUIRED\n');process.exitCode=1;}else main(args[1]).then(code=>{process.exitCode=code;},()=>{process.stderr.write('COMPANION_DRIVER_BLOCKED\n');process.exitCode=1;});
}
