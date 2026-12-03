import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,mkdtemp,readFile,writeFile,lstat,readdir,rm,statfs,realpath,chmod} from 'node:fs/promises';
import {writeFileSync} from 'node:fs';
import {join,resolve,sep,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn,execFile,execFileSync} from 'node:child_process';
import {promisify} from 'node:util';

export const PACKAGE=fileURLToPath(new URL('../../../',import.meta.url));
export const BASE=join(PACKAGE,'qa/saas-01-h6-capacity-checkpoint');
export const RELEASE='b43c80cc735d67ce1bdc7a806b450d8db36b0e8fc935152eb7f9b20633e2a338';
export const PLAN_SHA='e646ceedc043635c95b0b4f4444a909137eb03fc91073ea074434c99f5e52d3f';
export const REVIEW_SHA='f1b89d13c4bed0fad5aa31f271b8229e1e7e6f9346aa77033d96d3e90f9c629f';
export const ATTEMPT_ID='H6-P0-headerfix-04';
export const G0_GATE_FILE='g0-header-sensor-v2-review.json';
export const G1_GATE_FILE='g1-header-sensor-v2-review.json';
export const FREEZE_FILE='freeze-header-sensor-04.json';
export const PREDECESSOR_REVIEW_SHA='53cadf1418b2350c43e887cb6f97dcd2d3f02e3788523e81655aa5490658ada5';
export const PREDECESSOR_FREEZE_SHA='f328dd1cb95bf8166191ca4fc7f2b2267da5a0b41232d29a935f75fc8b5c62cc';
const SOCKET_CONTRACT=Object.freeze({platform:'darwin',fieldBytes:104,maxPathBytes:96,header:'/Library/Developer/CommandLineTools/SDKs/MacOSX.sdk/usr/include/sys/un.h',headerSha256:'a733cb89955ef81312f4bc3a42002c6cc873e27381eb43656c7158ef9a433c24'});
export const PHASES=Object.freeze(['P0','P1','P2']); // P3 deliberately has no executable branch.
export const LIMITS=Object.freeze({phaseMs:180000,workMs:165000,termGraceMs:10000,cleanupReserveMs:5000,sampleMs:250,maxSamples:800,diskBytes:512*1024*1024,rssBytes:2*1024*1024*1024,maxDiskEntries:20000});
export const SOURCE_PATHS=Object.freeze(['tests/helpers/saas-hosted-runtime.mjs','tests/helpers/saas-hosted-v1-fixtures.mjs','tests/helpers/saas-hosted-provider-fixture.mjs','tests/saas-hosted-h6-capacity.runtime.ts','qa/saas-01-h6-capacity-checkpoint/dev/run-phase.mjs','src/core.ts','drizzle/0000_brainy_falcon.sql','drizzle/0001_keen_bug.sql','drizzle/0002_last_gauntlet.sql','package.json','package-lock.json','qa/SAAS-01-H6-VOLUME-PLAN.md','qa/saas-01-h6-capacity-checkpoint/plan-review.json','qa/saas-01-h6-observer-checkpoint/qa-result-review.json']);
const execFileAsync=promisify(execFile);
export const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export const json=async path=>{assert.equal((await lstat(path)).isSymbolicLink(),false);return JSON.parse(await readFile(path,'utf8'));};
export const persist=async(path,value)=>writeFile(path,JSON.stringify(value,null,2)+'\n',{flag:'wx'});
const within=(root,path)=>path.startsWith(root+sep)&&path!==root;

export async function checkedGate(phase,attemptId){
 assert.ok(PHASES.includes(phase),'Only P0/P1/P2 exist');
 assert.equal(attemptId,ATTEMPT_ID);
 const freezePath=join(BASE,'dev',FREEZE_FILE),freezeBytes=await readFile(freezePath),freeze=JSON.parse(freezeBytes),freezeSha256=sha(freezeBytes);
 assert.deepEqual(Object.keys(freeze.sourceHashes).sort(),[...SOURCE_PATHS].sort(),'Only literal non-profile freeze inputs are accepted');
 assert.equal(freeze.artifactManifest,RELEASE);assert.equal(freeze.sourceHashes['qa/SAAS-01-H6-VOLUME-PLAN.md'],PLAN_SHA);assert.equal(freeze.sourceHashes['qa/saas-01-h6-capacity-checkpoint/plan-review.json'],REVIEW_SHA);
 for(const[path,hash]of Object.entries(freeze.sourceHashes)){assert.ok(!path.startsWith('/')&&!path.split('/').includes('..'));assert.equal(sha(await readFile(join(PACKAGE,path))),hash,'Source freeze mismatch');}
 assert.equal(freeze.attemptId,ATTEMPT_ID);assert.equal(freeze.g0GateFile,G0_GATE_FILE);assert.equal(freeze.predecessorReviewSha256,PREDECESSOR_REVIEW_SHA);assert.equal(freeze.predecessorFreezeSha256,PREDECESSOR_FREEZE_SHA);
 assert.equal(sha(await readFile(join(BASE,'g0-header-sensor-source-review-v1.json'))),PREDECESSOR_REVIEW_SHA);assert.equal(sha(await readFile(join(BASE,'dev/freeze-header-sensor-03.json'))),PREDECESSOR_FREEZE_SHA);
 const g0Path=join(BASE,G0_GATE_FILE),g0Bytes=await readFile(g0Path),g0=JSON.parse(g0Bytes),g0Sha256=sha(g0Bytes);
 assert.equal(g0.gate,'G0');assert.equal(g0.verdict,'APPROVED');assert.equal(g0.freezeSha256,freezeSha256);assert.deepEqual(g0.allowedPhases,['P0','P1']);
 assert.equal(g0.attemptId,ATTEMPT_ID);assert.equal(g0.predecessorReviewSha256,PREDECESSOR_REVIEW_SHA);assert.equal(g0.predecessorFreezeSha256,PREDECESSOR_FREEZE_SHA);
 const receipt=async previous=>{
  const entry=await json(join(BASE,'dev',`pass-${ATTEMPT_ID}-${previous}-${g0Sha256}.json`));assert.equal(entry.phase,previous);assert.equal(entry.attemptId,ATTEMPT_ID);assert.equal(entry.g0ReviewSha256,g0Sha256);assert.equal(entry.freezeSha256,freezeSha256);
  const directory=await realpath(join(BASE,entry.relativeDirectory));assert.ok(within(join(BASE,'dev/runs'),directory));
  const resultBytes=await readFile(join(directory,'result.json')),terminalBytes=await readFile(join(directory,'terminal.json'));assert.equal(sha(resultBytes),entry.resultSha256);assert.equal(sha(terminalBytes),entry.terminalSha256);
  for(const name of ['hard-deadline.json','finalization-status.json','terminal-minimum.json'])await lstat(join(directory,name)).then(()=>assert.fail('Failed finalization invalidates any receipt'),error=>{if(error.code!=='ENOENT')throw error;});
  const result=JSON.parse(resultBytes),terminal=JSON.parse(terminalBytes);for(const value of [result,terminal]){assert.equal(value.attemptId,ATTEMPT_ID);assert.equal(value.g0ReviewSha256,g0Sha256);assert.equal(value.freezeSha256,freezeSha256);}assert.equal(result.status,'PASS');assert.equal(result.phase,previous);assert.equal(terminal.exitCode,0);assert.equal(terminal.inventoryVerification,'VERIFIED');assert.deepEqual(terminal.remainingOwned,[]);assert.equal(terminal.temporaryDirectoryRemoved,true);return entry;
 };
 if(phase==='P1'||phase==='P2')await receipt('P0');
 if(phase==='P2'){
  const p1=await receipt('P1'),p0=await receipt('P0'),g1=await json(join(BASE,G1_GATE_FILE));
  assert.equal(g1.gate,'G1');assert.equal(g1.verdict,'APPROVED');assert.deepEqual(g1.allowedPhases,['P2']);assert.equal(g1.g0ReviewSha256,g0Sha256);assert.equal(g1.freezeSha256,freezeSha256);assert.deepEqual(g1.resultHashes,{P0:p0.resultSha256,P1:p1.resultSha256});
  assert.equal(g1.attemptId,ATTEMPT_ID);
 }
 return {freeze,freezeSha256,g0Sha256,attemptId:ATTEMPT_ID};
}

export function systemErrorDescriptor(error){
 const own=key=>{try{return error!==null&&(typeof error==='object'||typeof error==='function')?Object.getOwnPropertyDescriptor(error,key)?.value:undefined;}catch{return undefined;}};
 const codes=['EADDRINUSE','EADDRNOTAVAIL','EACCES','EPERM','EINVAL','ENAMETOOLONG','ENOENT','ENOMEM','EMFILE','ENFILE','EEXIST','ENOSPC','EISDIR','ENOTDIR','ENOTSOCK','ENOSYS','ECANCELED','EBADF','EIO','EROFS','EPIPE','ECONNRESET','ECONNREFUSED','ETIMEDOUT','ERR_ASSERTION','ERR_SERVER_NOT_RUNNING','ERR_INVALID_ARG_TYPE','ERR_INVALID_ARG_VALUE','ERR_IPC_CHANNEL_CLOSED','ERR_STREAM_DESTROYED','ERR_SOCKET_CLOSED'];
 const syscalls=['listen','bind','connect','accept','open','close','read','write','stat','lstat','fstat','realpath','unlink','mkdir','rmdir','rename','spawn','kill','readlink','scandir','socket','shutdown','fsync','getaddrinfo'];
 const names=['Error','TypeError','RangeError','AssertionError','AggregateError'];
 const name=names.includes(own('name'))?own('name'):error instanceof TypeError?'TypeError':error instanceof RangeError?'RangeError':error instanceof assert.AssertionError?'AssertionError':error instanceof Error?'Error':null;
 const rawPath=typeof own('path')==='string'?own('path'):typeof own('address')==='string'&&own('address').startsWith('/')?own('address'):null;
 const pathBytes=rawPath===null?null:rawPath.length<=16384?Buffer.byteLength(rawPath):null;
 const safeBase=rawPath!==null&&rawPath.length<=16384?basename(rawPath):own('pathBasename');
 return {name,code:codes.includes(own('code'))?own('code'):null,errno:Number.isSafeInteger(own('errno'))&&Math.abs(own('errno'))<=65536?own('errno'):null,syscall:syscalls.includes(own('syscall'))?own('syscall'):null,pathBasename:safeBase==='control.sock'?'control.sock':safeBase===null||safeBase===undefined?null:'OTHER',pathBytes:pathBytes??(Number.isSafeInteger(own('pathBytes'))&&own('pathBytes')>=0&&own('pathBytes')<=65536?own('pathBytes'):null),pathOverLimit:(rawPath!==null&&rawPath.length>16384)||own('pathOverLimit')===true};
}
export const ASSERTION_STAGES=Object.freeze({PHASE_CONTRACT:'PHASE',REQUEST_DEADLINE:'HTTP_SEQUENCE',WINDOW_HEADROOM:'RATE_WINDOW',WINDOW_REQUEST:'RATE_WINDOW',WINDOW_FINAL:'RATE_WINDOW',REQUEST_SEQUENCE_NEXT:'HTTP_SEQUENCE',REQUEST_SEQUENCE_MATCH:'HTTP_SEQUENCE',REQUEST_COUNT_FINAL:'HTTP_SEQUENCE',REQUEST_SEQUENCE_FINAL:'HTTP_SEQUENCE',REQUEST_WIRE_BYTES:'BODY_CONTRACT',HTTP_STATUS:'HTTP_STATUS',HTTP_CONTENT_TYPE:'HTTP_CONTENT_TYPE',HTTP_CACHE_SYNTAX:'HTTP_CACHE',HTTP_CACHE_PROTECTION:'HTTP_CACHE',HTTP_JSON_DECODE:'HTTP_JSON_DECODE',BODY_HEALTH:'BODY_CONTRACT',BODY_ACCOUNT:'BODY_CONTRACT',BODY_SNAPSHOT_INITIAL:'BODY_CONTRACT',BODY_ACCOUNT_DISTINCT:'BODY_CONTRACT',BODY_SAVE_RESPONSE:'BODY_CONTRACT',BODY_OVERSIZED_RESPONSE:'BODY_CONTRACT',FINANCIAL_INTEGRITY:'OBSERVER_CONTRACT',OPERATIONAL_INTEGRITY:'OBSERVER_CONTRACT',RESOURCE_OBSERVATION:'RESOURCE',FIXTURE_CLEANUP:'CLEANUP'});
const PHASE_STAGES=Object.freeze(['STARTUP','BOOTSTRAP','SAVE_1','SAVE_2','SAVE_3','SAVE_4','SAVE_5','SAVE_6','SAVE_7','SAVE_8','SAVE_9','SAVE_10','FINAL_INTEGRITY','OVERSIZED_413','CLEANUP']);
export function assertionAttribution(value){
 const id=typeof value?.assertionId==='string'&&Object.hasOwn(ASSERTION_STAGES,value.assertionId)?value.assertionId:null;
 return {stage:PHASE_STAGES.includes(value?.stage)?value.stage:'UNKNOWN',assertionId:id,assertionStage:id?ASSERTION_STAGES[id]:null};
}
function safeFrames(stack){
 if(typeof stack!=='string'||stack.length>65536)return [];
 const allowed=['tests/helpers/saas-hosted-runtime.mjs','tests/saas-hosted-h6-capacity.runtime.ts','qa/saas-01-h6-capacity-checkpoint/dev/run-phase.mjs'];
 return stack.split('\n').filter(line=>/^\s*at /.test(line)).flatMap(line=>{
  const location=line.match(/([^\s()]+):(\d{1,7}):(\d{1,7})\)?$/);if(!location)return [];
  const file=allowed.find(path=>location[1]===path||location[1].endsWith('/'+path))??(/^node:[a-z_/-]{1,80}$/.test(location[1])?location[1]:null);
  return file?[`at ${file}:${location[2]}:${location[3]}`]:[];
 }).slice(0,12);
}
export function assertionMarkerFrames(exclude){
 const marker=new Error();Error.captureStackTrace(marker,exclude);
 return safeFrames(marker.stack); // Only this newly owned marker is materialized; it has no assertion payload/message.
}
export function systemErrorFrames(error,markerFrames=[]){
 if(error instanceof assert.AssertionError)return safeFrames(markerFrames.join('\n'));
 if(!(error instanceof Error))return [];
 return safeFrames(Object.getOwnPropertyDescriptor(error,'stack')?.value);
}

async function socketContract(){
 assert.equal(process.platform,SOCKET_CONTRACT.platform,'Socket budget has only been reviewed for Darwin');
 const header=await readFile(SOCKET_CONTRACT.header);assert.equal(sha(header),SOCKET_CONTRACT.headerSha256);assert.match(header.toString(),/char\s+sun_path\[104\]/);
 return {platform:process.platform,sunPathFieldBytes:SOCKET_CONTRACT.fieldBytes,conservativePathLimitBytes:SOCKET_CONTRACT.maxPathBytes,nulBytes:1,headerSha256:sha(header)};
}
function checkSocketBytes(path){const bytes=Buffer.byteLength(path);assert.ok(bytes<=SOCKET_CONTRACT.maxPathBytes&&bytes+1<=SOCKET_CONTRACT.fieldBytes,'Private QA socket path exceeds reviewed budget');return bytes;}
export async function observeRuntimeSocket(context,runDir){
 const root=await realpath(context.tempParent),directory=await realpath(runDir);assert.ok(within(root,directory));assert.match(basename(directory),/^folego-hosted-[A-Za-z0-9]{6}$/);
 const socket=join(directory,'control.sock');assert.equal((await lstat(socket)).isSocket(),true);
 return {...context.socketBudget,actualResolvedSocketBytes:checkSocketBytes(socket),basename:'control.sock',socketObserved:true,actualSocketObserved:true};
}

const PS_COLUMNS='pid=,ppid=,pgid=,rss=,lstart=,stat=,comm=';
function parseInventory(stdout,ownerRoot=process.pid,probePid=null){
 const rows=stdout.split('\n').filter(Boolean).map(line=>{const fields=line.trim().split(/\s+/);assert.ok(fields.length>=11,'Unexpected ps columns');return {pid:Number(fields[0]),ppid:Number(fields[1]),pgid:Number(fields[2]),rssBytes:Number(fields[3])*1024,birth:fields.slice(4,9).join(' '),state:fields[9],executable:fields.slice(10).join(' ')};});
 const normalized=executable=>{const leaf=basename(executable.trim());return /^\([^()]+\)$/.test(leaf)?basename(leaf.slice(1,-1)):leaf;};
 const owned=new Set(descendants(rows,ownerRoot).map(row=>row.pid)),excluded=rows.filter(row=>owned.has(row.pid)&&normalized(row.executable)==='ps');
 const filtered=rows.filter(row=>!excluded.includes(row));
 Object.defineProperty(filtered,'psFilter',{value:{applied:true,excludedCount:excluded.length,observerPsProcessExcluded:excluded.some(row=>row.pid===probePid)}});return filtered;
}
export async function processInventory(ownerRoot=process.pid){
 const pending=execFileAsync('ps',['-axo',PS_COLUMNS],{maxBuffer:2*1024*1024,timeout:1000}),probePid=pending.child.pid;
 const {stdout}=await pending;return parseInventory(stdout,ownerRoot,probePid);
}
export function descendants(rows,root){
 const selected=new Set([root]);let changed=true;while(changed){changed=false;for(const row of rows)if(selected.has(row.ppid)&&!selected.has(row.pid)){selected.add(row.pid);changed=true;}}
 return rows.filter(row=>selected.has(row.pid));
}
export async function diskUsage(root){
 const pending=[root];let apparentBytes=0,allocatedBytes=0,entries=0;
 while(pending.length){const path=pending.pop(),stat=await lstat(path);
  assert.ok(++entries<=LIMITS.maxDiskEntries,'Disk inventory finite bound exceeded');assert.equal(stat.isSymbolicLink(),false,'Owned runtime symlink is unsupported');allocatedBytes+=Number(stat.blocks??0)*512;
  if(stat.isDirectory())for(const name of await readdir(path))pending.push(join(path,name));else if(stat.isFile())apparentBytes+=stat.size;
 }
 return {apparentBytes,allocatedBytes,entries,nonAtomicFilesystemSample:true};
}
export async function resources(context,runDir){
 const root=await realpath(context.tempParent),target=await realpath(runDir);assert.ok(within(root,target));
 const [disk,rows]=await Promise.all([diskUsage(target),processInventory(context.runnerPid)]),owned=descendants(rows,context.runnerPid),rssBytes=owned.reduce((n,row)=>n+row.rssBytes,0);
 assert.ok(Math.max(disk.apparentBytes,disk.allocatedBytes)<=LIMITS.diskBytes,'Pilot local disk ceiling exceeded');assert.ok(rssBytes<=LIMITS.rssBytes,'Pilot sampled RSS ceiling exceeded');
 return {at:Date.now(),disk,rss:{nodePid:process.pid,nodeBytes:process.memoryUsage().rss,ownedSumBytes:rssBytes,processes:owned},sampledOnly:true,observerPsFilterApplied:rows.psFilter.applied,observerPsExcludedCount:rows.psFilter.excludedCount,observerPsProcessExcluded:rows.psFilter.observerPsProcessExcluded};
}
export async function childContext(phase){
 const context=await json(process.env.FOLEGO_H6_CONTEXT??'');assert.equal(context.phase,phase);assert.equal(context.runnerPid,process.ppid);assert.ok(Date.now()<context.workDeadlineAt);
 assert.ok(within(join(BASE,'dev/runs'),context.output));assert.equal(context.attemptId,ATTEMPT_ID);const gates=await checkedGate(phase,context.attemptId);assert.equal(context.freezeSha256,gates.freezeSha256);assert.equal(context.g0Sha256,gates.g0Sha256);return context;
}

export async function stopFixtureDiskSampling(context,runDir){
 assert.equal(typeof process.send,'function','Fixture cleanup requires the owned runner IPC channel');
 const token=randomUUID();
 await new Promise((yes,no)=>{
  const timer=setTimeout(()=>finish(new Error('Disk sampler cleanup handshake deadline')),Math.max(1,context.hardDeadlineAt-LIMITS.cleanupReserveMs-Date.now()));
  const finish=error=>{clearTimeout(timer);process.off('message',listener);process.off('disconnect',disconnected);if(error)no(error);else yes();};
  const listener=message=>{if(message?.type==='fixture-disk-stopped'&&message.token===token)finish();};
  const disconnected=()=>finish(new Error('Runner disconnected before disk stop acknowledgment'));
  process.on('message',listener);process.once('disconnect',disconnected);
  process.send({type:'fixture-closing',token,phase:context.phase,runDir},error=>{if(error)finish(error);});
 });
}

async function main(){
 const args=process.argv.slice(2);assert.equal(args.length,4,'Use --phase P0|P1|P2 --attempt H6-P0-headerfix-04');assert.equal(args[0],'--phase');assert.equal(args[2],'--attempt');const phase=args[1],attemptId=args[3];
 const gates=await checkedGate(phase,attemptId);
 const startedAt=Date.now(),workDeadlineAt=startedAt+LIMITS.workMs,hardDeadlineAt=startedAt+LIMITS.phaseMs;
 const output=join(BASE,'dev/runs',`${ATTEMPT_ID}-${phase}-${startedAt}-${randomUUID().slice(0,8)}`),commandLog=join(output,'command.log');
 let child,tempParent,context,exitCode=null,firstFailure=null,childFirstFailure=null,socketBudget=null,timer,samplePromise=null,stopped=false,diskStopped=false,fixtureLifecycle='STARTUP',temporaryDirectoryRemoved=false;
 let remainingOwned=null,inventoryVerification='UNKNOWN',lastInventoryAt=null,unknownBytes=0,unknownLines=0,highWaterRss=0;
 const known=new Map(),samples=[],lifecycle=[],cleanupErrors=[],suppressed=createHash('sha256');
 const fail=(stage,code)=>{firstFailure??={stage,code};};
 const terminal=extra=>({phase,attemptId:ATTEMPT_ID,g0ReviewSha256:gates.g0Sha256,freezeSha256:gates.freezeSha256,childFirstFailure,socketBudget,exitCode:firstFailure?1:0,childExitCode:exitCode,firstFailure,retries:0,remainingOwned,inventoryVerification,lastInventoryAt,lastKnownOwned:[...known.values()],temporaryDirectoryRemoved,cleanupComplete:inventoryVerification==='VERIFIED'&&remainingOwned?.length===0&&temporaryDirectoryRemoved,fixtureLifecycle,lifecycle,cleanupErrors,elapsedMs:Date.now()-startedAt,deadlineMs:LIMITS.phaseMs,workBudgetMs:LIMITS.workMs,cleanupIncludedInDeadline:true,...extra});
 const best=async(stage,operation)=>{try{return await operation();}catch{fail(stage,'BEST_EFFORT_OPERATION_FAILED');cleanupErrors.push({stage,at:Date.now()});return null;}};
 const register=async()=>{
  try{
   const rows=await processInventory();for(const row of descendants(rows,process.pid))if(row.pid!==process.pid)known.set(row.pid,row);
   if(child?.exitCode===null)for(const row of rows)if(row.pgid===child.pid&&row.pid!==process.pid)known.set(row.pid,row);
   remainingOwned=rows.filter(row=>row.pid!==process.pid&&known.get(row.pid)?.birth===row.birth);Object.defineProperty(remainingOwned,'psFilter',{value:Object.freeze({...rows.psFilter})});inventoryVerification='VERIFIED';lastInventoryAt=Date.now();return remainingOwned;
  }catch{remainingOwned=null;inventoryVerification='UNKNOWN';throw new Error('OWNED_INVENTORY_UNAVAILABLE');}
 };
 const inspect=async stage=>{try{return await register();}catch{fail(stage,'OWNED_INVENTORY_UNAVAILABLE');cleanupErrors.push({stage,at:Date.now()});return null;}};
 const verifyKnown=async()=>{
  if(!known.size)return [];
  try{const {stdout}=await execFileAsync('ps',['-p',[...known.keys()].join(','),'-o',PS_COLUMNS],{timeout:1000,maxBuffer:2*1024*1024});return parseInventory(stdout).filter(row=>known.get(row.pid)?.birth===row.birth);}
  catch{fail('SIGNAL_VERIFICATION','KNOWN_PID_BIRTH_UNVERIFIED');cleanupErrors.push({stage:'SIGNAL_VERIFICATION',at:Date.now()});return null;}
 };
 const signalOwned=async signal=>{
  const rows=await inspect('SIGNAL_INVENTORY')??await verifyKnown();
  if(rows===null)return;
  for(const row of [...rows].reverse())try{process.kill(row.pid,signal);}catch(error){if(error.code!=='ESRCH'){fail('SIGNAL','OWNED_SIGNAL_FAILED');cleanupErrors.push({stage:'SIGNAL',pid:row.pid,at:Date.now()});}}
 };
 const alive=rows=>rows.filter(row=>!row.state.startsWith('Z'));
 const until=async deadline=>{while(Date.now()<deadline){const rows=await inspect('WAIT_INVENTORY');if(rows===null||!alive(rows).length)return;await new Promise(yes=>setTimeout(yes,100));}};
 const terminate=async()=>{await signalOwned('SIGTERM');await until(Math.min(Date.now()+LIMITS.termGraceMs,hardDeadlineAt-LIMITS.cleanupReserveMs));await signalOwned('SIGKILL');};
 // Reserve 500 ms inside the 180 s envelope for a bounded synchronous emergency record.
 const absoluteTimer=setTimeout(()=>{
  fail('HARD_DEADLINE','PHASE_INTERRUPTED_CLEANUP_INCOMPLETE');inventoryVerification='UNKNOWN';remainingOwned=null;
  const attemptedSignals=[];
  if(known.size)try{
   const rows=parseInventory(execFileSync('ps',['-p',[...known.keys()].join(','),'-o',PS_COLUMNS],{encoding:'utf8',timeout:150,maxBuffer:2*1024*1024}));
   for(const row of rows)if(known.get(row.pid)?.birth===row.birth)try{process.kill(row.pid,'SIGKILL');attemptedSignals.push({pid:row.pid,birth:row.birth,signal:'SIGKILL'});}catch{/* No unverified PID is signaled. */}
  }catch{cleanupErrors.push({stage:'HARD_DEADLINE_BIRTH_VERIFICATION',at:Date.now()});}
  const minimum=terminal({status:'RED',hardDeadline:true,attemptedSignals,cleanupComplete:false});
  for(const name of ['hard-deadline.json','terminal-hard-deadline.json'])try{writeFileSync(join(output,name),JSON.stringify(minimum,null,2)+'\n',{flag:'wx'});}catch{/* Independent best-effort files; never claim cleanup success. */}
  process.exit(124);
 },LIMITS.phaseMs-500);
 try{
  await mkdir(output,{recursive:true,mode:0o700});
  await persist(join(BASE,'dev',`claim-${ATTEMPT_ID}-${phase}-${gates.g0Sha256}.json`),{phase,attemptId:ATTEMPT_ID,g0ReviewSha256:gates.g0Sha256,output,startedAt,freezeSha256:gates.freezeSha256,retry:0});
  const contract=await socketContract(),shortRoot=await realpath('/tmp');assert.equal(shortRoot,'/private/tmp');assert.equal((await lstat(shortRoot)).isDirectory(),true);
  const plannedFutureTemplateBytes=checkSocketBytes(join(shortRoot,'h6-XXXXXX','folego-hosted-XXXXXX','control.sock'));
  tempParent=await mkdtemp(join(shortRoot,'h6-'));await chmod(tempParent,0o700);const owned=await lstat(tempParent);assert.equal(owned.isSymbolicLink(),false);assert.equal(owned.uid,process.getuid());assert.equal(owned.mode&0o777,0o700);
  const resolvedParent=await realpath(tempParent);assert.equal(resolvedParent,tempParent);assert.match(basename(resolvedParent),/^h6-[A-Za-z0-9]{6}$/);
  socketBudget={...contract,plannedFutureTemplateBytes,resolvedFutureTemplateBytes:checkSocketBytes(join(resolvedParent,'folego-hosted-XXXXXX','control.sock')),suffixBytes:6,parentOwned:true,parentMode:'0700',actualSocketObserved:false};
  await persist(join(output,'socket-path-budget.json'),socketBudget);
  context={phase,attemptId:ATTEMPT_ID,socketBudget,output,tempParent,runnerPid:process.pid,startedAt,workDeadlineAt,hardDeadlineAt,freezeSha256:gates.freezeSha256,g0Sha256:gates.g0Sha256};
  await persist(join(output,'context.json'),context);await persist(join(output,'sources.json'),gates.freeze);await persist(join(output,'invocation.json'),{argv:[process.execPath,'tests/saas-hosted-h6-capacity.runtime.ts','--phase',phase,'--attempt',ATTEMPT_ID],attemptId:ATTEMPT_ID,g0GateFile:G0_GATE_FILE,limits:LIMITS,retry:0,nodeVersion:process.version,globalEnvironment:'minimal; no env/profile/NODE_OPTIONS inherited',gate:'G0 authorizes only P0/P1; separate G1 authorizes only P2'});
  await persist(join(output,'process.json'),{runnerPid:process.pid,startedAt,tempParent,ownedTemporaryParent:true});
 }catch{
  fail('PRE_RUNTIME_SETUP','SETUP_OR_SINGLE_USE_CLAIM_REJECTED');remainingOwned=[];inventoryVerification='VERIFIED';
  if(tempParent)await best('SETUP_TEMP_CLEANUP',async()=>{await rm(tempParent,{recursive:true,force:true});temporaryDirectoryRemoved=await lstat(tempParent).then(()=>false,error=>error.code==='ENOENT');});else temporaryDirectoryRemoved=true;
  await best('SETUP_TERMINAL',()=>persist(join(output,'terminal.json'),terminal({runtimeStarted:false})));clearTimeout(absoluteTimer);process.exitCode=1;return;
 }
 const sample=()=>{
  if(samplePromise||stopped)return samplePromise;
  samplePromise=(async()=>{
   try{
    const rows=await register();assert.ok(samples.length<LIMITS.maxSamples,'Sample bound');let ownership;
    if(!diskStopped){try{ownership=await json(join(output,'runtime-ownership.json'));}catch(error){if(error.code!=='ENOENT'||fixtureLifecycle!=='STARTUP')throw error;}}
    let measured;
    if(ownership&&!diskStopped){assert.equal(ownership.pid,child.pid);assert.ok(['STARTUP','ACTIVE'].includes(fixtureLifecycle));fixtureLifecycle='ACTIVE';measured=await resources(context,ownership.runDir);}
    else measured={at:Date.now(),disk:null,stage:diskStopped?'FIXTURE_DISK_STOPPED_RSS_CONTINUES':'FIXTURE_STARTUP',rss:{nodePid:process.pid,nodeBytes:process.memoryUsage().rss,ownedSumBytes:process.memoryUsage().rss+rows.reduce((sum,row)=>sum+row.rssBytes,0),processes:rows},sampledOnly:true,observerPsFilterApplied:rows.psFilter.applied,observerPsExcludedCount:rows.psFilter.excludedCount,observerPsProcessExcluded:rows.psFilter.observerPsProcessExcluded};
    assert.ok(measured.rss.ownedSumBytes<=LIMITS.rssBytes);samples.push(measured);highWaterRss=Math.max(highWaterRss,measured.rss.ownedSumBytes);
   }catch{fail('RESOURCE_SAMPLE','LOCAL_RESOURCE_OBSERVATION_FAILED');}
  })().finally(()=>{samplePromise=null;});return samplePromise;
 };
 const closing=async message=>{
  if(message?.type!=='fixture-closing')return;
  try{
   assert.equal(message.phase,phase);assert.equal(typeof message.token,'string');assert.ok(['STARTUP','ACTIVE'].includes(fixtureLifecycle));
   // This transition is synchronous before any await: no new disk scan may start.
   diskStopped=true;fixtureLifecycle='CLOSING';lifecycle.push({state:'CLOSING',at:Date.now(),token:message.token});
   if(samplePromise)await samplePromise;
   const target=await realpath(message.runDir),root=await realpath(tempParent);assert.ok(within(root,target));
   lifecycle.push({state:'DISK_DRAINED',at:Date.now(),token:message.token});
   await new Promise((yes,no)=>child.send({type:'fixture-disk-stopped',token:message.token},error=>error?no(error):yes()));
  }catch{fail('FIXTURE_LIFECYCLE','DISK_STOP_HANDSHAKE_FAILED');}
 };
 process.once('SIGTERM',()=>fail('INTERRUPTED','RUNNER_TERMINATED'));process.once('SIGINT',()=>fail('INTERRUPTED','RUNNER_INTERRUPTED'));
 try{
  const free=await statfs(tempParent);assert.ok(Number(free.bavail)*Number(free.bsize)>=2*LIMITS.diskBytes,'Insufficient local free disk');
  child=spawn(process.execPath,['tests/saas-hosted-h6-capacity.runtime.ts','--phase',phase,'--attempt',ATTEMPT_ID],{cwd:PACKAGE,detached:true,env:{PATH:process.env.PATH??'/usr/bin:/bin',TMPDIR:tempParent,LANG:'en_US.UTF-8',FOLEGO_H6_CONTEXT:join(output,'context.json')},stdio:['ignore','pipe','pipe','ipc']});
  child.on('message',message=>{if(message?.type==='fixture-closed'){if(fixtureLifecycle==='CLOSING'){fixtureLifecycle='CLOSED';lifecycle.push({state:'CLOSED',at:Date.now()});}else fail('FIXTURE_LIFECYCLE','CLOSED_WITHOUT_CLOSING');}else void closing(message);});
  // Register callbacks before awaiting any file IO, so an early close/error cannot be lost.
  const redact=chunk=>{unknownBytes+=chunk.length;unknownLines+=chunk.toString().split('\n').length-1;suppressed.update(chunk);};child.stdout.on('data',redact);child.stderr.on('data',redact);
  child.once('close',code=>{exitCode=code??1;});child.once('error',()=>{fail('SPAWN','CHILD_START_FAILED');exitCode=1;});
  await persist(join(output,'child-process.json'),{pid:child.pid,pgid:child.pid,startedAt:Date.now()});
  timer=setInterval(()=>void sample(),LIMITS.sampleMs);await register();
  while(exitCode===null&&!firstFailure&&Date.now()<workDeadlineAt)await new Promise(yes=>setTimeout(yes,50));
  if(exitCode===null){fail('WORK_DEADLINE','PHASE_INTERRUPTED');await terminate();}
  // RSS/process sampling stays active through the child's close. Disk stopped only at its acknowledged lifecycle transition.
  if(exitCode!==0)fail('CHILD_RESULT','PHASE_FAILED_OR_INTERRUPTED');
  const resultBytes=await readFile(join(output,'result.json')).catch(()=>null),result=resultBytes?JSON.parse(resultBytes):null;
  if(result?.firstFailure){const value=result.firstFailure;childFirstFailure={resultSha256:sha(resultBytes),...assertionAttribution(value),code:typeof value.code==='string'&&/^[A-Z0-9_]{1,64}$/.test(value.code)?value.code:'UNKNOWN',systemError:systemErrorDescriptor(value.systemError)};if(firstFailure?.stage==='CHILD_RESULT')firstFailure={...firstFailure,assertionId:childFirstFailure.assertionId,assertionStage:childFirstFailure.assertionStage,childStage:childFirstFailure.stage};}
  if(result?.status!=='PASS')fail('RESULT','MISSING_OR_FAILED_PHASE_RESULT');
  if(fixtureLifecycle!=='CLOSED')fail('FIXTURE_LIFECYCLE','MISSING_CLOSED_NOTIFICATION');
 }catch{fail('RUNNER','RUNNER_FAILED');}
 finally{
  await best('OWNED_TERMINATION',async()=>{const rows=await inspect('FINAL_PRE_CLEANUP_INVENTORY');if(rows===null||rows.length){if(rows?.length)fail('PROCESS_CLEANUP','OWNED_DESCENDANT_REMAINED');await terminate();}});
  clearInterval(timer);stopped=true;if(samplePromise)await best('SAMPLE_DRAIN',()=>samplePromise);
  const remaining=await inspect('FINAL_CLEANUP_INVENTORY');
  if(remaining===null)fail('PROCESS_CLEANUP','OWNERSHIP_UNKNOWN_CLEANUP_INCOMPLETE');else if(remaining.length)fail('PROCESS_CLEANUP','OWNED_DESCENDANT_REMAINED');
  if(remaining!==null&&!alive(remaining).length)await best('TEMP_CLEANUP',async()=>{await rm(tempParent,{recursive:true,force:true});temporaryDirectoryRemoved=await lstat(tempParent).then(()=>false,error=>error.code==='ENOENT');});
  if(!temporaryDirectoryRemoved)fail('TEMP_CLEANUP','OWNED_TEMPORARY_DIRECTORY_REMAINED_OR_UNKNOWN');
  const postCleanup=await inspect('FINAL_POST_CLEANUP_INVENTORY');if(postCleanup?.length)fail('PROCESS_CLEANUP','OWNED_DESCENDANT_REMAINED');
  await best('RESOURCES_EVIDENCE',()=>persist(join(output,'resources.json'),{cadenceMs:LIMITS.sampleMs,samples,observedHighWaterRssBytes:highWaterRss,absolutePeakMeasured:false,isolateHeapMeasured:false,billedCpuMeasured:false,fixtureLifecycle,lifecycle,inventoryVerification,lastInventoryAt,lastKnownOwned:[...known.values()]}));
  await best('BUDGET_PROPOSAL',async()=>{
  if(phase==='P2'&&!firstFailure){
   const measurements=await json(join(output,'measurements.json')),operationSamples=measurements.operations.flatMap(operation=>[operation.before,operation.after]).filter(Boolean),allSamples=[...samples,measurements.startup,...operationSamples,...measurements.checkpoints.map(checkpoint=>checkpoint.resources)].filter(Boolean),disks=allSamples.filter(sample=>sample.disk);
   assert.ok(disks.length>0);const peakDisk=Math.max(...disks.map(sample=>Math.max(sample.disk.apparentBytes,sample.disk.allocatedBytes))),startupDisk=Math.max(measurements.startup.disk.apparentBytes,measurements.startup.disk.allocatedBytes),growth=Math.max(0,peakDisk-startupDisk),largestSaveDelta=Math.max(0,...measurements.operations.map(operation=>operation.after?Math.max(operation.after.disk.apparentBytes,operation.after.disk.allocatedBytes)-Math.max(operation.before.disk.apparentBytes,operation.before.disk.allocatedBytes):0)),rssPeak=Math.max(highWaterRss,...allSamples.map(sample=>sample.rss.ownedSumBytes)),perSave=Math.max(4*1024*1024,Math.ceil(growth/3),largestSaveDelta),projected=peakDisk+48*perSave*2;
   await persist(join(output,'budget-proposal.json'),{status:'PROPOSAL_ONLY_P3_BLOCKED_PENDING_G2',observedPilotSaves:3,cadenceAndCheckpointSamplesMerged:true,observedHighWaterDiskBytes:peakDisk,observedSampleHighWaterRssBytes:rssPeak,observedGrowthBytes:growth,largestSaveDeltaBytes:largestSaveDelta,minimumModelPerSaveBytes:4*1024*1024,conservativePerSaveBytes:perSave,remainingSaves:48,walFactor:2,marginFactor:1.5,marginFloorBytes:64*1024*1024,proposedDiskBytes:Math.ceil((projected+64*1024*1024)*1.5),proposedSampleRssBudgetBytes:Math.ceil(rssPeak*1.5+64*1024*1024),bothProjectionsAlreadyPresentInPilot:true,absolutePeakMeasured:false});
  }

  });
  await best('COMMAND_EVIDENCE',()=>writeFile(commandLog,JSON.stringify({event:'suppressed-child-output',bytes:unknownBytes,lines:unknownLines,sha256:suppressed.digest('hex')})+'\n',{flag:'a'}));
  await best('IPC_DISCONNECT',async()=>{if(child?.connected)child.disconnect();});
  const terminalWritten=await best('TERMINAL_EVIDENCE',async()=>{await persist(join(output,'terminal.json'),terminal());return true;});
  if(!terminalWritten)try{writeFileSync(join(output,'terminal-minimum.json'),JSON.stringify(terminal({status:'RED'}),null,2)+'\n',{flag:'wx'});}catch{/* Independent emergency file; original failure stays in memory. */}
  if(!firstFailure&&terminalWritten)await best('PASS_RECEIPT',async()=>{const resultBytes=await readFile(join(output,'result.json')),terminalBytes=await readFile(join(output,'terminal.json'));await persist(join(BASE,'dev',`pass-${ATTEMPT_ID}-${phase}-${gates.g0Sha256}.json`),{phase,attemptId:ATTEMPT_ID,g0ReviewSha256:gates.g0Sha256,freezeSha256:gates.freezeSha256,relativeDirectory:resolve(output).slice(BASE.length+1),resultSha256:sha(resultBytes),terminalSha256:sha(terminalBytes)});});
  if(firstFailure&&terminalWritten)try{writeFileSync(join(output,'finalization-status.json'),JSON.stringify(terminal({status:'RED'}),null,2)+'\n',{flag:'wx'});}catch{/* Best effort independent of the inventory and regular terminal writer. */}
  clearTimeout(absoluteTimer);process.exitCode=firstFailure?1:0;
 }
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(()=>{process.stderr.write('H6 runner blocked before phase start; check G0/G1, freeze and single-use claim.\n');process.exitCode=1;});
