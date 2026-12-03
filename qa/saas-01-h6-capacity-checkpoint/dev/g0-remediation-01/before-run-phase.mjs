import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,mkdtemp,readFile,writeFile,lstat,readdir,rm,statfs,realpath} from 'node:fs/promises';
import {writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';

export const PACKAGE=fileURLToPath(new URL('../../../',import.meta.url));
export const BASE=join(PACKAGE,'qa/saas-01-h6-capacity-checkpoint');
export const RELEASE='b43c80cc735d67ce1bdc7a806b450d8db36b0e8fc935152eb7f9b20633e2a338';
export const PLAN_SHA='e646ceedc043635c95b0b4f4444a909137eb03fc91073ea074434c99f5e52d3f';
export const REVIEW_SHA='f1b89d13c4bed0fad5aa31f271b8229e1e7e6f9346aa77033d96d3e90f9c629f';
export const PHASES=Object.freeze(['P0','P1','P2']); // P3 deliberately has no executable branch.
export const LIMITS=Object.freeze({phaseMs:180000,workMs:165000,termGraceMs:10000,cleanupReserveMs:5000,sampleMs:250,maxSamples:800,diskBytes:512*1024*1024,rssBytes:2*1024*1024*1024,maxDiskEntries:20000});
export const SOURCE_PATHS=Object.freeze(['tests/helpers/saas-hosted-runtime.mjs','tests/helpers/saas-hosted-v1-fixtures.mjs','tests/helpers/saas-hosted-provider-fixture.mjs','tests/saas-hosted-h6-capacity.runtime.ts','qa/saas-01-h6-capacity-checkpoint/dev/run-phase.mjs','src/core.ts','drizzle/0000_brainy_falcon.sql','drizzle/0001_keen_bug.sql','drizzle/0002_last_gauntlet.sql','package.json','package-lock.json','qa/SAAS-01-H6-VOLUME-PLAN.md','qa/saas-01-h6-capacity-checkpoint/plan-review.json','qa/saas-01-h6-observer-checkpoint/qa-result-review.json']);
const execFileAsync=promisify(execFile);
export const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export const json=async path=>{assert.equal((await lstat(path)).isSymbolicLink(),false);return JSON.parse(await readFile(path,'utf8'));};
export const persist=async(path,value)=>writeFile(path,JSON.stringify(value,null,2)+'\n',{flag:'wx'});
const within=(root,path)=>path.startsWith(root+sep)&&path!==root;

export async function checkedGate(phase){
 assert.ok(PHASES.includes(phase),'Only P0/P1/P2 exist');
 const freezePath=join(BASE,'dev/freeze-inputs.json'),freezeBytes=await readFile(freezePath),freeze=JSON.parse(freezeBytes),freezeSha256=sha(freezeBytes);
 assert.deepEqual(Object.keys(freeze.sourceHashes).sort(),[...SOURCE_PATHS].sort(),'Only literal non-profile freeze inputs are accepted');
 assert.equal(freeze.artifactManifest,RELEASE);assert.equal(freeze.sourceHashes['qa/SAAS-01-H6-VOLUME-PLAN.md'],PLAN_SHA);assert.equal(freeze.sourceHashes['qa/saas-01-h6-capacity-checkpoint/plan-review.json'],REVIEW_SHA);
 for(const[path,hash]of Object.entries(freeze.sourceHashes)){assert.ok(!path.startsWith('/')&&!path.split('/').includes('..'));assert.equal(sha(await readFile(join(PACKAGE,path))),hash,'Source freeze mismatch');}
 const g0Path=join(BASE,'g0-review.json'),g0Bytes=await readFile(g0Path),g0=JSON.parse(g0Bytes),g0Sha256=sha(g0Bytes);
 assert.equal(g0.gate,'G0');assert.equal(g0.verdict,'APPROVED');assert.equal(g0.freezeSha256,freezeSha256);assert.ok(g0.allowedPhases.includes(phase));
 const receipt=async previous=>{
  const entry=await json(join(BASE,'dev',`pass-${previous}-${g0Sha256}.json`));assert.equal(entry.phase,previous);assert.equal(entry.freezeSha256,freezeSha256);
  const directory=await realpath(join(BASE,entry.relativeDirectory));assert.ok(within(join(BASE,'dev/runs'),directory));
  const resultBytes=await readFile(join(directory,'result.json')),terminalBytes=await readFile(join(directory,'terminal.json'));assert.equal(sha(resultBytes),entry.resultSha256);assert.equal(sha(terminalBytes),entry.terminalSha256);
  const result=JSON.parse(resultBytes),terminal=JSON.parse(terminalBytes);assert.equal(result.status,'PASS');assert.equal(result.phase,previous);assert.equal(terminal.exitCode,0);assert.deepEqual(terminal.remainingOwned,[]);assert.equal(terminal.temporaryDirectoryRemoved,true);return entry;
 };
 if(phase==='P1'||phase==='P2')await receipt('P0');
 if(phase==='P2'){
  const p1=await receipt('P1'),p0=await receipt('P0'),g1=await json(join(BASE,'g1-review.json'));
  assert.equal(g1.gate,'G1');assert.equal(g1.verdict,'APPROVED');assert.equal(g1.g0ReviewSha256,g0Sha256);assert.equal(g1.freezeSha256,freezeSha256);assert.deepEqual(g1.resultHashes,{P0:p0.resultSha256,P1:p1.resultSha256});
 }
 return {freeze,freezeSha256,g0Sha256};
}

export async function processInventory(){
 const {stdout}=await execFileAsync('ps',['-axo','pid=,ppid=,pgid=,rss=,lstart=,stat=,comm='],{maxBuffer:2*1024*1024,timeout:1000});
 return stdout.split('\n').filter(Boolean).map(line=>{const fields=line.trim().split(/\s+/);assert.ok(fields.length>=11,'Unexpected ps columns');return {pid:Number(fields[0]),ppid:Number(fields[1]),pgid:Number(fields[2]),rssBytes:Number(fields[3])*1024,birth:fields.slice(4,9).join(' '),state:fields[9],executable:fields.slice(10).join(' ')};}).filter(row=>row.executable!=='ps'&&!row.executable.endsWith('/ps'));
}
export function descendants(rows,root){
 const selected=new Set([root]);let changed=true;while(changed){changed=false;for(const row of rows)if(selected.has(row.ppid)&&!selected.has(row.pid)){selected.add(row.pid);changed=true;}}
 return rows.filter(row=>selected.has(row.pid));
}
export async function diskUsage(root){
 const pending=[root];let apparentBytes=0,allocatedBytes=0,entries=0;
 while(pending.length){const path=pending.pop();let stat;try{stat=await lstat(path);}catch(error){if(error.code==='ENOENT')continue;throw error;}
  assert.ok(++entries<=LIMITS.maxDiskEntries,'Disk inventory finite bound exceeded');assert.equal(stat.isSymbolicLink(),false,'Owned runtime symlink is unsupported');allocatedBytes+=Number(stat.blocks??0)*512;
  if(stat.isDirectory())for(const name of await readdir(path))pending.push(join(path,name));else if(stat.isFile())apparentBytes+=stat.size;
 }
 return {apparentBytes,allocatedBytes,entries,nonAtomicFilesystemSample:true};
}
export async function resources(context,runDir){
 const root=await realpath(context.tempParent),target=await realpath(runDir);assert.ok(within(root,target));
 const [disk,rows]=await Promise.all([diskUsage(target),processInventory()]),owned=descendants(rows,context.runnerPid),rssBytes=owned.reduce((n,row)=>n+row.rssBytes,0);
 assert.ok(Math.max(disk.apparentBytes,disk.allocatedBytes)<=LIMITS.diskBytes,'Pilot local disk ceiling exceeded');assert.ok(rssBytes<=LIMITS.rssBytes,'Pilot sampled RSS ceiling exceeded');
 return {at:Date.now(),disk,rss:{nodePid:process.pid,nodeBytes:process.memoryUsage().rss,ownedSumBytes:rssBytes,processes:owned},sampledOnly:true,observerPsProcessExcluded:true};
}
export async function childContext(phase){
 const context=await json(process.env.FOLEGO_H6_CONTEXT??'');assert.equal(context.phase,phase);assert.equal(context.runnerPid,process.ppid);assert.ok(Date.now()<context.workDeadlineAt);
 assert.ok(within(join(BASE,'dev/runs'),context.output));const gates=await checkedGate(phase);assert.equal(context.freezeSha256,gates.freezeSha256);assert.equal(context.g0Sha256,gates.g0Sha256);return context;
}

async function main(){
 const args=process.argv.slice(2);assert.equal(args.length,2,'Use --phase P0|P1|P2');assert.equal(args[0],'--phase');const phase=args[1];
 const gates=await checkedGate(phase); // Missing G0 is a hard pre-runtime stop; this implementation supplies no approval file.
 const startedAt=Date.now(),workDeadlineAt=startedAt+LIMITS.workMs,hardDeadlineAt=startedAt+LIMITS.phaseMs;
 const output=join(BASE,'dev/runs',`${phase}-${startedAt}-${randomUUID().slice(0,8)}`);let child;
 const absoluteTimer=setTimeout(()=>{if(child?.exitCode===null)child.kill('SIGKILL');try{writeFileSync(join(output,'hard-deadline.json'),JSON.stringify({phase,status:'RED',code:'HARD_DEADLINE_CLEANUP_INCOMPLETE',deadlineMs:LIMITS.phaseMs}));}catch{/* Only a fixed error is emitted; no runtime data. */}process.exit(124);},LIMITS.phaseMs);
 let tempParent,context;const commandLog=join(output,'command.log');
 try{
  await mkdir(output,{recursive:true,mode:0o700});
  await persist(join(BASE,'dev',`claim-${phase}-${gates.g0Sha256}.json`),{phase,output,startedAt,freezeSha256:gates.freezeSha256,retry:0});
  tempParent=await mkdtemp(join(tmpdir(),'folego-h6-capacity-'));
  context={phase,output,tempParent,runnerPid:process.pid,startedAt,workDeadlineAt,hardDeadlineAt,freezeSha256:gates.freezeSha256,g0Sha256:gates.g0Sha256};
  await persist(join(output,'context.json'),context);await persist(join(output,'sources.json'),gates.freeze);await persist(join(output,'invocation.json'),{argv:[process.execPath,'tests/saas-hosted-h6-capacity.runtime.ts','--phase',phase],limits:LIMITS,retry:0,nodeVersion:process.version,globalEnvironment:'minimal; no env/profile/NODE_OPTIONS inherited',gate:'G0 approved, G1 additionally required for P2'});
  await persist(join(output,'process.json'),{runnerPid:process.pid,startedAt,tempParent,ownedTemporaryParent:true});
 }catch(error){
  if(tempParent)await rm(tempParent,{recursive:true,force:true});
  await persist(join(output,'terminal.json'),{phase,exitCode:1,firstFailure:{stage:'PRE_RUNTIME_SETUP',code:'SETUP_OR_SINGLE_USE_CLAIM_REJECTED'},remainingOwned:[],temporaryDirectoryRemoved:true,runtimeStarted:false}).catch(()=>{});clearTimeout(absoluteTimer);throw error;
 }
 let exitCode=null,firstFailure=null,samples=[],highWaterRss=0,sampling=false,stopped=false,unknownBytes=0,unknownLines=0;
 const known=new Map(),suppressed=createHash('sha256');
 const register=async()=>{
  const rows=await processInventory();for(const row of descendants(rows,process.pid))if(row.pid!==process.pid)known.set(row.pid,row);
  if(child?.exitCode===null)for(const row of rows)if(row.pgid===child.pid&&row.pid!==process.pid)known.set(row.pid,row);
  return rows.filter(row=>row.pid!==process.pid&&known.get(row.pid)?.birth===row.birth);
 };
 const saveLog=async value=>writeFile(commandLog,JSON.stringify(value)+'\n',{flag:'a'});
 const sample=async()=>{
  if(sampling||stopped)return;sampling=true;
  try{const rows=await register();if(samples.length>=LIMITS.maxSamples)throw new Error('Sample bound');const ownershipPath=join(output,'runtime-ownership.json');let ownership;try{ownership=await json(ownershipPath);}catch(error){if(error.code!=='ENOENT')throw error;}
   const measured=ownership?(assert.equal(ownership.pid,child.pid),await resources(context,ownership.runDir)):{at:Date.now(),disk:null,stage:'FIXTURE_STARTUP',rss:{nodePid:process.pid,nodeBytes:process.memoryUsage().rss,ownedSumBytes:process.memoryUsage().rss+rows.reduce((sum,row)=>sum+row.rssBytes,0),processes:rows},sampledOnly:true,observerPsProcessExcluded:true};
   assert.ok(measured.rss.ownedSumBytes<=LIMITS.rssBytes);samples.push(measured);highWaterRss=Math.max(highWaterRss,measured.rss.ownedSumBytes);
  }catch{firstFailure??={stage:'RESOURCE_SAMPLE',code:'LOCAL_RESOURCE_OBSERVATION_FAILED'};}
  finally{sampling=false;}
 };
 const alive=rows=>rows.filter(row=>!row.state.startsWith('Z'));
 const signalOwned=async signal=>{const rows=await register();for(const row of rows.reverse()){try{process.kill(row.pid,signal);}catch(error){if(error.code!=='ESRCH')throw error;}}};
 const until=async deadline=>{while(Date.now()<deadline){if(!alive(await register()).length)return;await new Promise(yes=>setTimeout(yes,100));}};
 process.once('SIGTERM',()=>{firstFailure??={stage:'INTERRUPTED',code:'RUNNER_TERMINATED'};});process.once('SIGINT',()=>{firstFailure??={stage:'INTERRUPTED',code:'RUNNER_INTERRUPTED'};});
 let timer;
 try{
  const free=await statfs(tempParent);assert.ok(Number(free.bavail)*Number(free.bsize)>=2*LIMITS.diskBytes,'Insufficient local free disk');
  child=spawn(process.execPath,['tests/saas-hosted-h6-capacity.runtime.ts','--phase',phase],{cwd:PACKAGE,detached:true,env:{PATH:process.env.PATH??'/usr/bin:/bin',TMPDIR:tempParent,LANG:'en_US.UTF-8',FOLEGO_H6_CONTEXT:join(output,'context.json')},stdio:['ignore','pipe','pipe']});
  await persist(join(output,'child-process.json'),{pid:child.pid,pgid:child.pid,startedAt:Date.now()});
  // Product/runtime stdout may contain unforeseen fields: retain only its byte count/hash, never raw text.
  const redact=chunk=>{unknownBytes+=chunk.length;unknownLines+=chunk.toString().split('\n').length-1;suppressed.update(chunk);};child.stdout.on('data',redact);child.stderr.on('data',redact);
  child.once('close',code=>{exitCode=code??1;});child.once('error',()=>{firstFailure??={stage:'SPAWN',code:'CHILD_START_FAILED'};exitCode=1;});
  timer=setInterval(()=>void sample(),LIMITS.sampleMs);await register();
  while(exitCode===null&&!firstFailure&&Date.now()<workDeadlineAt)await new Promise(yes=>setTimeout(yes,50));
  if(exitCode===null){firstFailure??={stage:'WORK_DEADLINE',code:'PHASE_INTERRUPTED'};await signalOwned('SIGTERM');await until(Math.min(Date.now()+LIMITS.termGraceMs,hardDeadlineAt-LIMITS.cleanupReserveMs));await signalOwned('SIGKILL');}
  clearInterval(timer);while(sampling&&Date.now()<hardDeadlineAt-LIMITS.cleanupReserveMs)await new Promise(yes=>setTimeout(yes,25));await register();
  const left=await register();if(left.length){firstFailure??={stage:'PROCESS_CLEANUP',code:'OWNED_DESCENDANT_REMAINED'};await signalOwned('SIGTERM');await until(Math.min(Date.now()+LIMITS.termGraceMs,hardDeadlineAt-LIMITS.cleanupReserveMs));await signalOwned('SIGKILL');}
  if(exitCode!==0)firstFailure??={stage:'CHILD_RESULT',code:'PHASE_FAILED_OR_INTERRUPTED'};
  const result=await json(join(output,'result.json')).catch(()=>null);if(result?.status!=='PASS')firstFailure??={stage:'RESULT',code:'MISSING_OR_FAILED_PHASE_RESULT'};
 }catch{firstFailure??={stage:'RUNNER',code:'RUNNER_FAILED'};if(child){await signalOwned('SIGTERM');await until(Math.min(Date.now()+LIMITS.termGraceMs,hardDeadlineAt-LIMITS.cleanupReserveMs));await signalOwned('SIGKILL');}}
 finally{
  clearInterval(timer);stopped=true;
  let remaining=await register();if(remaining.length)firstFailure??={stage:'PROCESS_CLEANUP',code:'OWNED_DESCENDANT_REMAINED'};
  let temporaryDirectoryRemoved=false;if(!alive(remaining).length){await rm(tempParent,{recursive:true,force:true});temporaryDirectoryRemoved=await lstat(tempParent).then(()=>false,error=>error.code==='ENOENT');}
  if(!temporaryDirectoryRemoved)firstFailure??={stage:'TEMP_CLEANUP',code:'OWNED_TEMPORARY_DIRECTORY_REMAINED'};
  remaining=await register();await persist(join(output,'resources.json'),{cadenceMs:LIMITS.sampleMs,samples,observedHighWaterRssBytes:highWaterRss,absolutePeakMeasured:false,isolateHeapMeasured:false,billedCpuMeasured:false});
  if(phase==='P2'&&!firstFailure){
   const measurements=await json(join(output,'measurements.json')),operationSamples=measurements.operations.flatMap(operation=>[operation.before,operation.after]).filter(Boolean),allSamples=[...samples,measurements.startup,...operationSamples,...measurements.checkpoints.map(checkpoint=>checkpoint.resources)].filter(Boolean),disks=allSamples.filter(sample=>sample.disk);
   assert.ok(disks.length>0);const peakDisk=Math.max(...disks.map(sample=>Math.max(sample.disk.apparentBytes,sample.disk.allocatedBytes))),startupDisk=Math.max(measurements.startup.disk.apparentBytes,measurements.startup.disk.allocatedBytes),growth=Math.max(0,peakDisk-startupDisk),largestSaveDelta=Math.max(0,...measurements.operations.map(operation=>operation.after?Math.max(operation.after.disk.apparentBytes,operation.after.disk.allocatedBytes)-Math.max(operation.before.disk.apparentBytes,operation.before.disk.allocatedBytes):0)),rssPeak=Math.max(highWaterRss,...allSamples.map(sample=>sample.rss.ownedSumBytes)),perSave=Math.max(4*1024*1024,Math.ceil(growth/3),largestSaveDelta),projected=peakDisk+48*perSave*2;
   await persist(join(output,'budget-proposal.json'),{status:'PROPOSAL_ONLY_P3_BLOCKED_PENDING_G2',observedPilotSaves:3,cadenceAndCheckpointSamplesMerged:true,observedHighWaterDiskBytes:peakDisk,observedSampleHighWaterRssBytes:rssPeak,observedGrowthBytes:growth,largestSaveDeltaBytes:largestSaveDelta,minimumModelPerSaveBytes:4*1024*1024,conservativePerSaveBytes:perSave,remainingSaves:48,walFactor:2,marginFactor:1.5,marginFloorBytes:64*1024*1024,proposedDiskBytes:Math.ceil((projected+64*1024*1024)*1.5),proposedSampleRssBudgetBytes:Math.ceil(rssPeak*1.5+64*1024*1024),bothProjectionsAlreadyPresentInPilot:true,absolutePeakMeasured:false});
  }
  await saveLog({event:'suppressed-child-output',bytes:unknownBytes,lines:unknownLines,sha256:suppressed.digest('hex')});
  const terminal={phase,exitCode:firstFailure?1:0,childExitCode:exitCode,firstFailure,retries:0,remainingOwned:remaining,temporaryDirectoryRemoved,elapsedMs:Date.now()-startedAt,deadlineMs:LIMITS.phaseMs,workBudgetMs:LIMITS.workMs,cleanupIncludedInDeadline:true};
  await persist(join(output,'terminal.json'),terminal);
  if(!firstFailure){const resultBytes=await readFile(join(output,'result.json')),terminalBytes=await readFile(join(output,'terminal.json'));await persist(join(BASE,'dev',`pass-${phase}-${gates.g0Sha256}.json`),{phase,freezeSha256:gates.freezeSha256,relativeDirectory:resolve(output).slice(BASE.length+1),resultSha256:sha(resultBytes),terminalSha256:sha(terminalBytes)});}
  clearTimeout(absoluteTimer);process.exitCode=firstFailure?1:0;
 }
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(()=>{process.stderr.write('H6 runner blocked before phase start; check G0/G1, freeze and single-use claim.\n');process.exitCode=1;});
