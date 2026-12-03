import assert from 'node:assert/strict';
import {spawn,execFile,execFileSync} from 'node:child_process';
import {mkdir,mkdtemp,chmod,readFile,writeFile,open,rm,lstat,statfs,readdir,realpath} from 'node:fs/promises';
import {writeFileSync,lstatSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {PACKAGE,BASE,authorization,json,sha,persist,verifyHashes,local,inventory} from './build-companion.mjs';

export const LIMITS=Object.freeze({totalMs:180000,workMs:165000,termMs:10000,cleanupMs:5000,sampleMs:250,maxSamples:800,maxDiskEntries:20000});
const SMALL=Object.freeze({diskBytes:536870912,rssBytes:2147483648,freeBytes:1073741824});
const PHASES=['C0','C0F','C1','C2'];
const HARNESS=['tests/helpers/saas-hosted-h6-companion.worker.ts','tests/helpers/saas-hosted-h6-companion.mjs','tests/saas-hosted-h6-companion.runtime.ts','qa/saas-01-h6-companion-checkpoint/dev/build-companion.mjs','qa/saas-01-h6-companion-checkpoint/dev/run-companion.mjs','tests/helpers/saas-hosted-v1-fixtures.mjs','tests/helpers/saas-hosted-provider-fixture.mjs'];
const PS=['-axo','pid=,ppid=,pgid=,rss=,lstart=,stat='];
export function descriptor(error){
 const own=name=>{try{return error!==null&&(typeof error==='object'||typeof error==='function')?Object.getOwnPropertyDescriptor(error,name)?.value:undefined;}catch{return undefined;}};
 const code=own('code'),errno=own('errno'),allowed=['EACCES','EPERM','ENOENT','EEXIST','EBADF','EROFS','EMFILE','ENFILE','EIO','ENOMEM','ENOSPC','ETIMEDOUT','ERR_ASSERTION','ERR_CHILD_PROCESS_STDIO_MAXBUFFER','PS_EXECUTION','PS_PARSE','PID_RECYCLED','CHILD_CONTINUITY_UNKNOWN','ROOT_CONTINUITY_UNKNOWN','COMPANION_BOOT_FAILED'];
 return {causeCode:allowed.includes(code)?code:'FINITE_OPERATION_FAILED',nestedCauseCode:allowed.includes(own('qaCauseCode'))?own('qaCauseCode'):null,errno:Number.isSafeInteger(errno)?errno:null};
}
const BOOT_STEPS=Object.freeze([
 'VALIDATE_ARGUMENTS','INVENTORY_APP_SOURCE','VERIFY_APP_SOURCE','INVENTORY_COMPANION_SOURCE','VERIFY_COMPANION_SOURCE',
 'CREATE_FIXTURE_TEMP','CHMOD_FIXTURE_TEMP','IDENTITIES_AND_GRAPH','COPY_APP_SERVER','COPY_APP_CLIENT','COPY_DRIZZLE','COPY_COMPANION',
 'INVENTORY_COPIED_SERVER','INVENTORY_COPIED_CLIENT','VERIFY_COPIED_APP','READ_APP_CONFIG','VERIFY_APP_CONFIG','ASSEMBLE_APP_MODULES','VALIDATE_COMPANION_MODULE',
 'MINIFLARE_OPTIONS','MINIFLARE_CONSTRUCT','GET_APP_WORKER','GET_COMPANION_WORKER','GET_D1_BINDING','OPEN_COMPANION_SESSION','OPEN_APP_SESSION',
 'CREATE_DRIZZLE_ADAPTER','APPLY_DRIZZLE_FIRST','READ_JOURNAL_FIRST','APPLY_DRIZZLE_SECOND','VERIFY_JOURNAL_COUNT','READ_JOURNAL_SECOND','VERIFY_JOURNAL_REPLAY',
 'READ_SCHEMA','VERIFY_SCHEMA','READ_FOREIGN_KEYS','VERIFY_FOREIGN_KEYS','CREATE_OBSERVER','HASH_JOURNAL','HASH_SCHEMA','ASSEMBLE_PRIVATE_OPERATIONS','RETURN_FIXTURE',
]);
const CLEANUP_STAGES=Object.freeze(['BOOT_DISK_DRAIN','BOOT_DISPOSE','BOOT_TEMP_REMOVE','BOOT_DISPOSE_BLOCKED_DISK_ACK','BOOT_DISPOSE_NO_HANDLE','BOOT_TEMP_REMOVE_UNKNOWN_PATH','BOOT_CLOSED_NOTIFY','ACTIVE_DRAIN','OBSERVER_DRAIN','OBSERVER_CLOSE','MINIFLARE_DISPOSE','FIXTURE_TEMP_REMOVE','DISK_ACK','CLEANUP_RECORDS_BOUND','BOOT_CLEANUP_RESULT','FIXTURE_CLOSE','COMMAND_LEDGER_WRITE','MEASUREMENTS_WRITE','DISK_DRAIN_HANDSHAKE','CLOSED_NOTIFY','INCOMPLETE_NOTIFY','RESULT_WRITE','RESULT_FALLBACK_WRITE','RESULT_FAILURE_NOTIFY']);
const CLEANUP_STATUSES=Object.freeze(['DONE','FAILED','NO_ACK','NOT_CREATED','UNKNOWN_HANDLE','UNKNOWN_PATH','BLOCKED_RUNTIME_DISPOSE','BLOCKED_DISK_ACK']);
const own=(value,key)=>{try{return value!==null&&(typeof value==='object'||typeof value==='function')?Object.getOwnPropertyDescriptor(value,key)?.value:undefined;}catch{return undefined;}};
const cleanCause=value=>descriptor({code:own(value,'causeCode'),qaCauseCode:own(value,'nestedCauseCode'),errno:own(value,'errno')});
const pause=ms=>new Promise(yes=>setTimeout(yes,ms));
const childFailure=value=>{const stage=own(value,'stage'),step=own(value,'bootStep'),completed=own(value,'lastCompletedBootStep'),code=own(value,'code');return {stage:typeof stage==='string'&&/^[A-Z0-9_]{1,64}$/.test(stage)?stage:'UNKNOWN',code:['FINITE_DRIVER_ASSERTION','DRIVER_FINALIZATION_STEP_FAILED','FIXTURE_CLOSE_INCOMPLETE','COMPANION_BOOT_FAILED'].includes(code)?code:'UNKNOWN',...(stage==='BOOT'?{bootStep:BOOT_STEPS.includes(step)?step:'UNKNOWN_BOOT_STEP',lastCompletedBootStep:BOOT_STEPS.includes(completed)?completed:null}:{}),cause:cleanCause(own(value,'descriptor'))};};
function parsePs(text){return text.trim().split('\n').filter(Boolean).map(line=>{const m=/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\S+\s+\S+\s+\d+\s+[\d:]+\s+\d+)\s+(\S+)\s*$/.exec(line);assert.ok(m);return {pid:Number(m[1]),ppid:Number(m[2]),pgid:Number(m[3]),rssBytes:Number(m[4])*1024,birth:m[5].replace(/\s+/g,' '),state:m[6]};});}
async function processRows(){
 let probePid;
 const stdout=await new Promise((yes,no)=>{const child=execFile('ps',PS,{encoding:'utf8',timeout:1000,maxBuffer:4*1024*1024},(error,stdout)=>error?no(Object.assign(new Error(),{code:'PS_EXECUTION'})):yes(stdout));probePid=child.pid;});
 let rows;try{rows=parsePs(stdout);}catch{throw Object.assign(new Error(),{code:'PS_PARSE'});}
 const removed=new Set([probePid]);let changed=true;
 while(changed){changed=false;for(const row of rows)if(removed.has(row.ppid)&&!removed.has(row.pid)){removed.add(row.pid);changed=true;}}
 const probeRow=rows.find(row=>row.pid===probePid),excludedRows=rows.filter(row=>removed.has(row.pid));
 const probe=Object.freeze({pid:probePid,present:Boolean(probeRow),excluded:Boolean(probeRow),filterApplied:true,excludedCount:excludedRows.length,descendantsExcludedCount:excludedRows.filter(row=>row.pid!==probePid).length,process:probeRow?Object.freeze({...probeRow}):null,excludedRows:Object.freeze(excludedRows.map(row=>Object.freeze({...row})))});
 return {rows:rows.filter(row=>!removed.has(row.pid)),probe};
}
async function disk(root){
 let apparentBytes=0,allocatedBytes=0,entries=0;const pending=[root];
 while(pending.length){const path=pending.pop(),stat=await lstat(path);assert.ok(++entries<=LIMITS.maxDiskEntries);assert.equal(stat.isSymbolicLink(),false);allocatedBytes+=Number(stat.blocks)*512;if(stat.isDirectory())for(const name of await readdir(path))pending.push(join(path,name));else{assert.equal(stat.isFile(),true);apparentBytes+=stat.size;}}
 return {apparentBytes,allocatedBytes,entries,bytes:Math.max(apparentBytes,allocatedBytes),nonAtomic:true};
}
export async function checkedRelease(path,phase){
 assert.ok(PHASES.includes(phase));const gate=await authorization(path,'PHASE_ONLY'),g=gate.value;
 assert.equal(g.buildOrCompilationAuthorized,false);assert.equal(g.workerRuntimeAuthorized,true);assert.equal(g.browserAuthorized,false);assert.ok(g.buildManifest.startsWith('qa/saas-01-h6-companion-checkpoint/dev/builds/'));assert.ok(g.companionDirectory.startsWith('qa/saas-01-h6-companion-checkpoint/dev/builds/')&&g.companionDirectory.endsWith('/artifact'));
 assert.equal(g.phase,phase);assert.deepEqual(g.allowedPhases,[phase]);assert.equal(g.maxExecutionPhase,phase);assert.equal(g.sourceReview,'APPROVED');assert.equal(g.observerEquivalenceReview,'APPROVED');assert.equal(g.compilerClosureReview,'APPROVED');
 await verifyHashes(g.sourceHashes);await verifyHashes(g.dependencyHashes);await verifyHashes({[g.sourceFreezePath]:g.sourceFreezeSha256});const freeze=await json(local(g.sourceFreezePath));assert.deepEqual(freeze.sourceHashes,g.sourceHashes);assert.deepEqual(freeze.dependencyHashes,g.dependencyHashes);assert.equal(freeze.designSha256,g.designSha256);assert.equal(freeze.appManifest,g.appManifest);assert.equal(freeze.buildManifestSha256,g.buildManifestSha256);for(const name of HARNESS)assert.ok(Object.hasOwn(g.sourceHashes,name));
 assert.ok(Object.hasOwn(g.dependencyHashes,'package.json')&&Object.hasOwn(g.dependencyHashes,'package-lock.json'));
 for(const packageName of ['miniflare','drizzle-orm','@cloudflare/workerd-darwin-arm64'])assert.ok(Object.keys(g.dependencyHashes).some(name=>name.startsWith('node_modules/'+packageName+'/')));
 for(const kind of ['source','observerEquivalence','compilerClosure']){const reference=g.reviewArtifacts[kind];await verifyHashes({[reference.path]:reference.sha256});const review=await json(local(reference.path));assert.equal(review.verdict,'APPROVED');assert.equal(review.sourceFreezeSha256,g.sourceFreezeSha256);assert.equal(review.designSha256,g.designSha256);}
 const build=await json(local(g.buildManifest));assert.equal(sha(await readFile(local(g.buildManifest))),g.buildManifestSha256);assert.equal(build.kind,'QA_COMPANION_ONLY');assert.ok(build.inputs.every(name=>g.sourceHashes[name]===build.sourceHashes[name]));
 assert.deepEqual(await inventory(local(g.companionDirectory)),build.artifactFiles);assert.deepEqual(await inventory(local(g.appDirectory)),g.appFiles);assert.match(g.appManifest,/^[a-f0-9]{64}$/);assert.equal(sha(JSON.stringify(g.appFiles)),g.appManifest);
 assert.match(g.compatibility.date,/^\d{4}-\d{2}-\d{2}$/);assert.deepEqual(g.compatibility.flags,['nodejs_compat']);
 assert.deepEqual(g.checkpoints,phase==='C0'?['BASELINE','BOUNDARY','APP_BEFORE','PREFLIGHT','SECRET_MISSING','SECRET_WRONG','UNKNOWN_COMMAND','VERIFY_BEFORE_MIGRATE','MIGRATE_WITHOUT_BACKUP_CONFIRMATION','PREFLIGHT_ACCOUNT_MISMATCH','MIGRATED','APP_AFTER','VERIFIED','REPEATED','FINAL']:phase==='C0F'?['BASELINE','PREFLIGHT','FAULT_COPIED','VERIFY_WHILE_PREPARING','MIGRATE_WITHOUT_RESUME','MIGRATED','VERIFIED','REPEATED','FINAL']:['BASELINE','PREFLIGHT','MIGRATED','VERIFIED','REPEATED','FINAL']);
 const predecessors={C0:[],C0F:['C0'],C1:['C0','C0F'],C2:['C0','C0F','C1']}[phase];assert.deepEqual(Object.keys(g.predecessors).sort(),predecessors.sort());
 for(const previous of predecessors){const reference=g.predecessors[previous];await verifyHashes({[reference.review]:reference.sha256});const review=await json(local(reference.review));assert.equal(review.verdict,'APPROVED');assert.equal(review.phase,previous);assert.equal(review.sourceFreezeSha256,g.sourceFreezeSha256);const terminal=await json(local(review.terminal));assert.equal(sha(await readFile(local(review.terminal))),review.terminalSha256);assert.equal(terminal.status,'PASS');assert.equal(terminal.inventoryVerification,'VERIFIED');assert.deepEqual(terminal.remainingOwned,[]);assert.equal(terminal.cleanupComplete,true);assert.equal(terminal.sourceFreezeSha256,g.sourceFreezeSha256);await verifyHashes({[review.result]:review.resultSha256});const result=await json(local(review.result));assert.equal(result.status,'PASS');assert.equal(result.phase,previous);assert.equal(result.sourceFreezeSha256,g.sourceFreezeSha256);for(const key of ['retry','skip','todo','cancel'])assert.equal(result[key],0);}
 if(phase==='C2'){
  assert.equal(g.budgetReview.verdict,'APPROVED');assert.equal(g.budgetReview.qaApproved,true);assert.equal(g.budgetReview.architectApproved,true);assert.equal(g.budgetReview.coordinationApproved,true);assert.equal(g.budgetReview.pilotPhase,'C1');
  await verifyHashes({[g.budgetReview.path]:g.budgetReview.sha256});const review=await json(local(g.budgetReview.path));assert.equal(review.verdict,'APPROVED');assert.equal(review.qaApproved,true);assert.equal(review.architectApproved,true);assert.equal(review.coordinationApproved,true);const pilotReview=await json(local(g.predecessors.C1.review));assert.equal(review.pilotResultSha256,pilotReview.resultSha256);await verifyHashes({[review.proposalPath]:review.proposalSha256});const proposal=await json(local(review.proposalPath));assert.equal(proposal.status,'PROPOSAL_ONLY_C2_BLOCKED');assert.equal(g.caps.diskBytes,proposal.diskCandidate);assert.equal(g.caps.rssBytes,proposal.rssCandidate);assert.deepEqual(review.caps,g.caps);assert.ok(Number.isSafeInteger(g.caps.diskBytes)&&g.caps.diskBytes>0&&Number.isSafeInteger(g.caps.rssBytes)&&g.caps.rssBytes>0);assert.equal(g.caps.freeBytes,2*g.caps.diskBytes);
 }else assert.deepEqual(g.caps,SMALL);
 return {...gate,build};
}

/** No Worker, process, disk inventory, gate IO or test starts merely by importing this module. */
export async function runCompanion(authorizationPath,phase){
 let gate,g,output,outputOwned=false,mutexIdentity,parent,child,root,childClosed,childFirstFailure=null,mutexOwned=false,claimOwned=false,inventoryStarted=false,closed=false,childCode=null,firstFailure=null,unknown=false,remainingOwned=null,temporaryDirectoryRemoved=false,diskStopped=false,timer,sampling=null,queue=Promise.resolve(),sampleId=0,finalizationComplete=true,terminalWritten=false,mustTerminate=false;
 const mutexPath=join(BASE,'dev/global-mutex.json'),known=new Map(),samples=[],events=[],sampleFailures=[],finalizationFailures=[],childFinalizationFailures=[],cleanupRecords=[],suppressed={bytes:0,sha:createHash('sha256')};
 const fail=(stage,code,metadata={})=>{if(code!=='CHILD_FINALIZATION_INCOMPLETE')mustTerminate=true;firstFailure??={stage,code,details:{...metadata}};};
 // Installed before the first awaited gate/hash/mkdir, with one absolute clock.
 const startedAt=Date.now(),workDeadlineAt=startedAt+LIMITS.workMs,hardDeadlineAt=startedAt+LIMITS.totalMs;
 const emergency=setTimeout(()=>hardStop(),LIMITS.totalMs-500);
 function terminal(){return {status:firstFailure?'RED':'PASS',phase:PHASES.includes(phase)?phase:'INVALID',attemptId:g?.attemptId??null,gateSha256:gate?.digest??null,sourceFreezeSha256:g?.sourceFreezeSha256??null,firstFailure,childFirstFailure,childCode,retry:0,skip:0,todo:0,cancel:0,claimOwned,mutexOwned,inventoryVerification:inventoryStarted?(unknown?'UNKNOWN':'VERIFIED'):'NOT_STARTED',remainingOwned:inventoryStarted&&!unknown?remainingOwned:null,temporaryDirectoryRemoved,cleanupComplete:inventoryStarted&&!unknown&&remainingOwned?.length===0&&temporaryDirectoryRemoved,finalizationComplete,finalizationFailures,childFinalizationFailures,cleanupRecords,elapsedMs:Date.now()-startedAt,lifecycle:events,limits:LIMITS};}
 function hardStop(){
  fail('HARD_DEADLINE','CLEANUP_INCOMPLETE');finalizationComplete=false;if(inventoryStarted)unknown=true;remainingOwned=null;
  if(known.size)try{const rows=parsePs(execFileSync('ps',PS,{encoding:'utf8',timeout:150,maxBuffer:4*1024*1024}));for(const row of rows)if(row.pid!==process.pid&&known.get(row.pid)?.birth===row.birth)try{process.kill(row.pid,'SIGKILL');}catch{/* birth-matched owners only */}}catch{/* UNKNOWN is retained */}
  if(mutexOwned&&mutexIdentity)try{const current=lstatSync(mutexPath);assert.equal(current.isSymbolicLink(),false);assert.equal(current.dev,mutexIdentity.dev);assert.equal(current.ino,mutexIdentity.ino);writeFileSync(mutexPath,JSON.stringify({state:'BLOCKED',phase:g?.phase??null,attemptId:g?.attemptId??null,reason:'HARD_DEADLINE'})+'\n',{mode:0o600});}catch{/* owned lock is never removed */}
  const path=outputOwned?join(output,'terminal-emergency.json'):join(BASE,'dev',`preclaim-emergency-${process.pid}-${startedAt}.json`);
  try{writeFileSync(path,JSON.stringify(terminal())+'\n',{flag:'wx',mode:0o600});}catch{/* independent emergency best effort */}
  process.exit(124);
 }
 const guardWork=admission=>{if(Date.now()>=workDeadlineAt){fail('WORK_DEADLINE','WORK_BUDGET_EXHAUSTED_BEFORE_ADMISSION',{admission});throw Object.assign(new Error(),{code:'ETIMEDOUT'});}};
 const retainChildFinalization=result=>{
  const failures=own(result,'finalizationFailures'),records=own(result,'cleanupRecords');
  assert.ok(Array.isArray(failures)&&failures.length<=32);assert.ok(Array.isArray(records)&&records.length<=8);
  for(const item of failures){const stage=own(item,'stage'),code=own(item,'code');childFinalizationFailures.push({stage:CLEANUP_STAGES.includes(stage)?stage:'UNKNOWN_CLEANUP_STEP',code:['FIXTURE_CLEANUP_STEP_FAILED','UNKNOWN_CLEANUP_FAILURE','DRIVER_FINALIZATION_STEP_FAILED','FIXTURE_CLOSE_INCOMPLETE'].includes(code)?code:'UNKNOWN_CLEANUP_FAILURE',cause:cleanCause(own(item,'descriptor'))});}
  for(const item of records){const kind=own(item,'kind'),steps=own(item,'steps');assert.ok(Array.isArray(steps)&&steps.length<=16);cleanupRecords.push({kind:['BOOT','FIXTURE','BOOT_ERROR_TRAILING_STEPS'].includes(kind)?kind:'UNKNOWN_CLEANUP_KIND',closed:own(item,'closed')===true,removed:own(item,'removed')===true,cleanupComplete:own(item,'cleanupComplete')===true,steps:steps.map(step=>({stage:CLEANUP_STAGES.includes(own(step,'stage'))?own(step,'stage'):'UNKNOWN_CLEANUP_STEP',status:CLEANUP_STATUSES.includes(own(step,'status'))?own(step,'status'):'UNKNOWN_CLEANUP_STATUS'}))});}
  if(failures.length||own(result,'finalizationComplete')!==true)finalizationComplete=false;
 };
 const best=async(stage,operation)=>{try{return await operation();}catch(error){const detail={stage,cause:descriptor(error)};finalizationFailures.push(detail);finalizationComplete=false;fail('FINALIZATION','FINALIZATION_STEP_FAILED',detail);return null;}};
 const serialize=fn=>{const value=queue.then(fn);queue=value.catch(()=>{});return value;};
 const register=async()=>{
  inventoryStarted=true;
  try{
   const {rows,probe}=await processRows(),own=rows.find(row=>row.pid===process.pid);assert.ok(own);if(!root)root=own;assert.equal(own.birth,root.birth);
   for(const [pid,owner]of known){const current=rows.find(row=>row.pid===pid);if(current&&current.birth!==owner.birth){unknown=true;throw Object.assign(new Error(),{code:'PID_RECYCLED'});}}
   const selected=new Map([[own.pid,own]]);for(const row of rows)if(known.get(row.pid)?.birth===row.birth)selected.set(row.pid,row);
   let changed=true;while(changed){changed=false;for(const row of rows)if(!selected.has(row.pid)&&(selected.has(row.ppid)||(child&&row.pgid===child.pid&&rows.some(anchor=>anchor.pgid===child.pid&&known.has(anchor.pid)&&known.get(anchor.pid).birth===anchor.birth)))){selected.set(row.pid,row);changed=true;}}
   if(child&&!closed&&!selected.has(child.pid)){unknown=true;throw Object.assign(new Error(),{code:'CHILD_CONTINUITY_UNKNOWN'});}
   for(const row of selected.values())if(row.pid!==process.pid)known.set(row.pid,row);
   remainingOwned=unknown?null:[...selected.values()].filter(row=>row.pid!==process.pid);return {selected:[...selected.values()],probe};
  }catch(error){unknown=true;remainingOwned=null;throw error;}
 };
 const sample=stage=>serialize(async()=>{
  let substage='SAMPLE_BOUND';const id=++sampleId;
  try{
   assert.ok(id<=LIMITS.maxSamples);substage='PROCESS_INVENTORY';const {selected,probe}=await register();substage='RSS_BOUND';const rssBytes=selected.reduce((sum,row)=>sum+row.rssBytes,0);assert.ok(rssBytes<=g.caps.rssBytes);
   let storage=null;if(!diskStopped&&parent){substage='DISK_INVENTORY';storage=await disk(parent);substage='DISK_BOUND';assert.ok(storage.bytes<=g.caps.diskBytes);}
   const value={id,stage,at:Date.now(),rssBytes,disk:storage,processes:selected,probe,limits:g.caps};samples.push(value);return value;
  }catch(error){const metadata={sampleId:id,substage,cause:descriptor(error),bound:substage==='SAMPLE_BOUND'?LIMITS.maxSamples:substage==='RSS_BOUND'?g.caps.rssBytes:substage==='DISK_BOUND'?g.caps.diskBytes:substage==='DISK_INVENTORY'?LIMITS.maxDiskEntries:null};sampleFailures.push(metadata);fail('RESOURCE_SAMPLE','LOCAL_RESOURCE_OBSERVATION_FAILED',metadata);throw new Error('RESOURCE_SAMPLE');}
 });
 const signal=kind=>serialize(async()=>{
  let selected;try{selected=(await register()).selected;}catch{return;}
  for(const row of selected.reverse())if(row.pid!==process.pid&&known.get(row.pid)?.birth===row.birth)try{process.kill(row.pid,kind);}catch(error){if(error.code!=='ESRCH')fail('SIGNAL','OWNED_SIGNAL_FAILED',{cause:descriptor(error)});}
 });
 const terminate=async()=>{await signal('SIGTERM');const deadline=Math.min(Date.now()+LIMITS.termMs,hardDeadlineAt-LIMITS.cleanupMs);while(!closed&&Date.now()<deadline)await pause(50);await signal('SIGKILL');};
 const sameMutex=async()=>{assert.ok(mutexOwned&&mutexIdentity);const current=await lstat(mutexPath);assert.equal(current.isSymbolicLink(),false);assert.equal(current.dev,mutexIdentity.dev);assert.equal(current.ino,mutexIdentity.ino);};
 const blockMutex=async reason=>{if(mutexOwned){await sameMutex();await writeFile(mutexPath,JSON.stringify({state:'BLOCKED',phase,attemptId:g.attemptId,reason})+'\n',{mode:0o600});}};
 const acquire=async(kind,path,value)=>{const handle=await open(path,'wx',0o600);if(kind==='MUTEX')mutexOwned=true;else claimOwned=true;let writeFailure;try{if(kind==='MUTEX'){const stat=await handle.stat();mutexIdentity={dev:stat.dev,ino:stat.ino};}await handle.writeFile(JSON.stringify(value,null,2)+'\n');await handle.sync();}catch(error){writeFailure=error;}finally{try{await handle.close();}catch(error){writeFailure??=error;}}if(writeFailure)throw writeFailure;};
 const interrupted=()=>fail('SIGNAL','RUNNER_INTERRUPTED');process.on('SIGTERM',interrupted);process.on('SIGINT',interrupted);
 try{
  gate=await checkedRelease(authorizationPath,phase);g=gate.value;guardWork('AFTER_AUTHORIZATION');
  output=join(BASE,'dev/runs',g.attemptId+'-'+phase);await mkdir(join(BASE,'dev/runs'),{recursive:true,mode:0o700});await mkdir(output,{mode:0o700});outputOwned=true;
  guardWork('BEFORE_CLAIM');await acquire('CLAIM',join(BASE,'dev',`claim-${g.attemptId}-${phase}.json`),{phase,attemptId:g.attemptId,gateSha256:gate.digest,retry:0});
  guardWork('BEFORE_MUTEX');await acquire('MUTEX',mutexPath,{state:'ACTIVE',phase,attemptId:g.attemptId,gateSha256:gate.digest,runnerPid:process.pid});
  parent=await mkdtemp(join(await realpath(tmpdir()),'h6c-'));await chmod(parent,0o700);assert.equal((await lstat(parent)).isSymbolicLink(),false);assert.equal(await realpath(parent),parent);
  const free=await statfs(parent),freeBytes=Number(free.bavail)*Number(free.bsize);await persist(join(output,'free-disk-before-spawn.json'),{freeBytes,minimum:g.caps.freeBytes});assert.ok(freeBytes>=g.caps.freeBytes);
  const context={phase,attemptId:g.attemptId,authorizationPath:gate.path,gateSha256:gate.digest,sourceFreezeSha256:g.sourceFreezeSha256,output,parent,runnerPid:process.pid,startedAt,workDeadlineAt,hardDeadlineAt,appDirectory:local(g.appDirectory),companionDirectory:local(g.companionDirectory),appFiles:g.appFiles,companionFiles:gate.build.artifactFiles,closureHash:g.buildManifestSha256,compatibility:g.compatibility,drizzleDirectory:join(PACKAGE,'drizzle'),checkpoints:g.checkpoints,caps:g.caps};
  await persist(join(output,'context.json'),context);await persist(join(output,'invocation.json'),{phase,attemptId:g.attemptId,gateSha256:gate.digest,sourceHashes:g.sourceHashes,dependencyHashes:g.dependencyHashes,limits:LIMITS,caps:g.caps,retry:0});
  await sample('BEFORE_SPAWN');guardWork('BEFORE_SPAWN');
  child=spawn(process.execPath,['tests/saas-hosted-h6-companion.runtime.ts','--context',join(output,'context.json')],{cwd:PACKAGE,detached:true,env:{PATH:process.env.PATH??'/usr/bin:/bin',TMPDIR:parent,LANG:'en_US.UTF-8'},stdio:['ignore','pipe','pipe','ipc']});
  childClosed=new Promise(yes=>{child.once('close',code=>{childCode=code;closed=true;yes();});child.once('error',()=>fail('SPAWN','CHILD_START_FAILED'));});
  const redact=chunk=>{suppressed.bytes+=chunk.length;suppressed.sha.update(chunk);};child.stdout.on('data',redact);child.stderr.on('data',redact);
  const send=message=>{if(child.connected)child.send(message,error=>{if(error)fail('IPC','CHILD_SEND_FAILED',{cause:descriptor(error)});});else fail('IPC','CHILD_CHANNEL_CLOSED');};
  child.on('message',message=>{
   if(message?.type==='READY'){void serialize(async()=>{await register();assert.ok(known.has(child.pid));send({type:'READY_ACK',token:message.token});}).catch(()=>fail('READY','OWNER_NOT_ESTABLISHED'));}
   else if(message?.type==='SAMPLE'&&Number.isSafeInteger(message.id)&&message.id>=1&&message.id<=256){void sample('COMMAND').then(value=>send({type:'SAMPLE_ACK',id:message.id,value}),()=>fail('SAMPLE_ACK','SAMPLE_REJECTED'));}
   else if(message?.type==='CLOSING'&&typeof message.token==='string'&&/^[a-f0-9-]{36}$/i.test(message.token)&&!diskStopped){diskStopped=true;events.push({state:'CLOSING',at:Date.now()});void serialize(async()=>{events.push({state:'DISK_DRAINED',at:Date.now()});send({type:'DISK_DRAINED',token:message.token});}).catch(()=>fail('DISK_DRAIN','ACK_FAILED'));}
   else if(message?.type==='CLOSED'&&diskStopped)events.push({state:'CLOSED',at:Date.now()});
   else if(message?.type==='FINALIZATION_INCOMPLETE'){childFirstFailure??=childFailure(message.failure);finalizationComplete=false;fail('CHILD_FINALIZATION','CHILD_FINALIZATION_INCOMPLETE');}
   else fail('IPC','UNKNOWN_MESSAGE');
  });
  await serialize(register);await persist(join(output,'process.json'),{runner:root,child:known.get(child.pid),parent});
  timer=setInterval(()=>{if(!sampling)sampling=sample(diskStopped?'CLOSING_RSS':'PERIODIC').catch(()=>{}).finally(()=>{sampling=null;});},LIMITS.sampleMs);
  while(!closed&&!mustTerminate&&(Date.now()<workDeadlineAt||(diskStopped&&Date.now()<hardDeadlineAt-LIMITS.cleanupMs)))await pause(25);
  if(!closed){fail('WORK_DEADLINE','PHASE_INTERRUPTED');await terminate();}
  await Promise.race([childClosed,pause(Math.max(1,hardDeadlineAt-LIMITS.cleanupMs-Date.now()))]);if(!closed)fail('CHILD_CLOSE','CHILD_NOT_CLOSED');if(childCode!==0)fail('CHILD_RESULT','FAILED_OR_INTERRUPTED');
  const result=await json(join(output,'result.json'));if(result.firstFailure)childFirstFailure??=childFailure(result.firstFailure);retainChildFinalization(result);
  assert.ok(['PASS','RED'].includes(result.status));assert.equal(result.gateSha256,gate.digest);assert.equal(result.phase,phase);assert.equal(result.sourceFreezeSha256,g.sourceFreezeSha256);assert.equal(result.attemptId,g.attemptId);for(const key of ['retry','skip','todo','cancel'])assert.equal(result[key],0);
  if(result.status==='PASS'){assert.equal(childCode,0);assert.equal(result.firstFailure,null);assert.deepEqual(result.checkpoints,g.checkpoints);assert.equal(result.finalizationComplete,true);assert.equal(events.at(-1)?.state,'CLOSED');}
  else {assert.equal(childCode,1);assert.ok(result.firstFailure);assert.ok(Array.isArray(result.checkpoints)&&result.checkpoints.length<=g.checkpoints.length);assert.deepEqual(result.checkpoints,g.checkpoints.slice(0,result.checkpoints.length));if(result.finalizationComplete===true)assert.equal(events.at(-1)?.state,'CLOSED');fail('CHILD_RESULT','FAILED_OR_INTERRUPTED');}
  if(phase==='C1'&&result.status==='PASS'){
   const measurements=await json(join(output,'measurements.json')),all=[...samples,...measurements.resources.map(item=>item.value)],H=Math.max(...all.filter(x=>x.disk).map(x=>x.disk.bytes)),S=measurements.startup.disk.bytes,G=Math.max(0,H-S),deltas=measurements.commandResources;
   const Dseed=Math.max(0,...deltas.filter(row=>row.command==='SEED_A_NEXT').map(row=>row.after.disk.bytes-row.before.disk.bytes)),Dcopy=Math.max(0,...deltas.filter(row=>row.command==='MIGRATE_A').map(row=>row.after.disk.bytes-row.before.disk.bytes)),u=Math.max(4194304,Math.ceil(G/3),Dseed,Math.ceil(Dcopy/3)),peakRSSMerged=Math.max(...all.map(row=>row.rssBytes)),diskCandidate=Math.ceil((H+47*u*2+67108864)*1.5),rssCandidate=Math.ceil(peakRSSMerged*1.5+67108864);
   await persist(join(output,'budget-proposal.json'),{status:'PROPOSAL_ONLY_C2_BLOCKED',P:3,H,S,G,Dseed,Dcopy,u,peakRSSMerged,diskCandidate,rssCandidate,freeMinimum:2*diskCandidate,heuristic:true});
  }
 }catch(error){finalizationComplete=false;fail('RUNNER','FINITE_PHASE_FAILED',{cause:descriptor(error)});}
 finally{
  // Disk admission closes synchronously. Independent best-effort stages never short-circuit.
  diskStopped=true;clearInterval(timer);
  await best('SAMPLE_DRAIN',async()=>{if(sampling)await sampling;await queue;});
  if(child&&!closed)await best('OWNED_TERMINATION',terminate);
  if(parent||child||inventoryStarted)await best('FINAL_INVENTORY',()=>serialize(register));
  if(!unknown&&remainingOwned?.length){fail('FINAL_INVENTORY','REMAINING_OWNED');await best('REMAINING_TERM',()=>signal('SIGTERM'));await best('REMAINING_KILL',()=>signal('SIGKILL'));await best('POST_SIGNAL_INVENTORY',()=>serialize(register));}
  if(!unknown&&remainingOwned?.length===0&&parent)await best('TEMP_REMOVE',async()=>{await rm(parent,{recursive:true,force:true});temporaryDirectoryRemoved=await lstat(parent).then(()=>false,error=>error.code==='ENOENT');assert.equal(temporaryDirectoryRemoved,true);});
  else if(!parent)temporaryDirectoryRemoved=true;
  if(parent||child){if(unknown||remainingOwned?.length||!temporaryDirectoryRemoved)fail('CLEANUP','INCOMPLETE');}
  if((parent||child)&&(!terminal().cleanupComplete||!events.some(event=>event.state==='CLOSED')))finalizationComplete=false;
  const writeAt=async(name,value)=>{const path=outputOwned?join(output,name):join(BASE,'dev',`preclaim-${process.pid}-${startedAt}-${name}`);await persist(path,value);};
  await best('RESOURCES_WRITE',()=>writeAt('resources.json',{samples,sampleFailures,cadenceMs:250,sampledOnly:true,knownOwners:[...known.values()],unknown,stdout:{bytes:suppressed.bytes,sha256:suppressed.sha.digest('hex')}}));
  if(mutexOwned&&(!terminal().cleanupComplete||!finalizationComplete))await best('MUTEX_BLOCK',()=>blockMutex('CLEANUP_OR_FINALIZATION_INCOMPLETE'));
  terminalWritten=await best('TERMINAL_WRITE',async()=>{await writeAt('terminal.json',terminal());return true;})===true;
  if(!terminalWritten){await best('MUTEX_BLOCK_AFTER_TERMINAL_FAILURE',()=>blockMutex('TERMINAL_WRITE_FAILED'));await best('TERMINAL_FALLBACK_WRITE',()=>writeAt('terminal-minimum.json',terminal()));}
  if(mutexOwned&&terminal().cleanupComplete&&finalizationComplete&&terminalWritten){
   const released=await best('MUTEX_RELEASE',async()=>{await sameMutex();await rm(mutexPath);return true;});
   if(!released){await best('MUTEX_BLOCK_AFTER_RELEASE_FAILURE',()=>blockMutex('MUTEX_RELEASE_FAILED'));await best('FINALIZATION_STATUS_WRITE',()=>writeAt('finalization-status.json',terminal()));}
  }
  clearTimeout(emergency);process.off('SIGTERM',interrupted);process.off('SIGINT',interrupted);
 }
 return terminal();
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const args=process.argv.slice(2);if(args.length!==4||args[0]!=='--authorization'||args[2]!=='--phase'){process.stderr.write('PHASE_AUTHORIZATION_REQUIRED\n');process.exitCode=1;}else runCompanion(args[1],args[3]).then(result=>{process.exitCode=result.status==='PASS'?0:1;},()=>{process.stderr.write('COMPANION_PHASE_BLOCKED\n');process.exitCode=1;});
}
