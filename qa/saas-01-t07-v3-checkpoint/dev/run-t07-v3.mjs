import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,mkdtemp,readFile,writeFile,lstat,readdir,rm,statfs,realpath,chmod,readlink,open} from 'node:fs/promises';
import {writeFileSync} from 'node:fs';
import {join,resolve,sep,basename,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn,execFile,execFileSync} from 'node:child_process';
import {promisify} from 'node:util';

export const PACKAGE=fileURLToPath(new URL('../../../',import.meta.url));
export const BASE=join(PACKAGE,'qa/saas-01-t07-v3-checkpoint');
export const RELEASE='34644d1da5293c563d7b4143d458eb5148352a7f7a8909880808590b6170a6ab';
export const ATTEMPT_ID='T07-XSS-02';
export const G0_GATE_FILE='g0-review-v3-02.json';
export const SOURCE_REVIEW_FILE='source-review-v3-02.json';
export const FREEZE_FILE='freeze-t07-v3-02.json';
const SOCKET_CONTRACT=Object.freeze({platform:'darwin',fieldBytes:104,maxPathBytes:96,header:'/Library/Developer/CommandLineTools/SDKs/MacOSX.sdk/usr/include/sys/un.h',headerSha256:'a733cb89955ef81312f4bc3a42002c6cc873e27381eb43656c7158ef9a433c24'});
export const PHASES=Object.freeze(['chromium','webkit']); // Explicit engine selection; no matrix mode.
export const LIMITS=Object.freeze({phaseMs:180000,workMs:165000,termGraceMs:10000,cleanupReserveMs:5000,sampleMs:250,maxSamples:800,diskBytes:536870912,rssBytes:2147483648,initialFreeDiskBytes:1073741824,maxDiskEntries:20000});
const execFileAsync=promisify(execFile);
export const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export const json=async path=>{assert.equal((await lstat(path)).isSymbolicLink(),false);return JSON.parse(await readFile(path,'utf8'));};
export const persist=async(path,value)=>writeFile(path,JSON.stringify(value,null,2)+'\n',{flag:'wx'});
const within=(root,path)=>path.startsWith(root+sep)&&path!==root;

export async function checkedGate(phase,attemptId,claimOwner=null){
 assert.ok(PHASES.includes(phase));assert.equal(attemptId,ATTEMPT_ID);
 const bytes=await readFile(join(BASE,'dev',FREEZE_FILE)),freeze=JSON.parse(bytes),freezeSha256=sha(bytes);
 assert.equal(freeze.attemptId,ATTEMPT_ID);assert.equal(freeze.artifactManifest,RELEASE);assert.deepEqual(freeze.budgets,LIMITS);
 assert.equal(process.version,freeze.nodeVersion);assert.equal(process.platform,'darwin');assert.equal(process.arch,'arm64');
 assert.equal(process.execPath,freeze.nodeExecutable.path);assert.equal(sha(await readFile(process.execPath)),freeze.nodeExecutable.sha256);assert.equal((await lstat(process.execPath)).mode&0o7777,freeze.nodeExecutable.mode);
 for(const item of freeze.runtimeClosure.absentOptional)for(const candidate of item.candidates)await lstat(candidate).then(()=>assert.fail('Previously absent optional dependency appeared'),error=>{if(error.code!=='ENOENT')throw error;});
 for(const [path,expected]of Object.entries(freeze.installedIntegrity)){
  assert.ok(path.startsWith('node_modules/'));const absolute=join(PACKAGE,path),entry=await lstat(absolute);
  assert.equal(entry.mode&0o7777,expected.mode);assert.equal(await realpath(absolute),expected.realpath);
  if(expected.kind==='SYMLINK')assert.ok(entry.isSymbolicLink()&&sha(await readlink(absolute))===expected.targetHash);
  else if(expected.kind==='DIRECTORY')assert.ok(entry.isDirectory()&&JSON.stringify((await readdir(absolute)).sort())===JSON.stringify(expected.entries));
  else assert.ok(entry.isFile()&&!entry.isSymbolicLink());
 }

 for(const [path,hash]of Object.entries(freeze.externalHashes)){assert.ok(path.startsWith('/Users/pedroaugusto/Library/Caches/ms-playwright/'));assert.equal(sha(await readFile(path)),hash,'Frozen installed browser changed');}
 for(const [path,hash]of Object.entries(freeze.externalSymlinkHashes)){assert.ok(path.startsWith('/Users/pedroaugusto/Library/Caches/ms-playwright/'));assert.equal(sha(await readlink(path)),hash,'Frozen installed browser link changed');}
 for(const [path,hash]of Object.entries(freeze.sourceHashes))assert.equal(sha(await readFile(join(PACKAGE,path))),hash,'Frozen T07 input changed');
 const sourceBytes=await readFile(join(BASE,SOURCE_REVIEW_FILE)),source=JSON.parse(sourceBytes);
 assert.equal(source.verdict,'APPROVED');assert.equal(source.freezeSha256,freezeSha256);assert.equal(source.attemptId,ATTEMPT_ID);
 const gateBytes=await readFile(join(BASE,G0_GATE_FILE)),gate=JSON.parse(gateBytes),g3Sha256=sha(gateBytes);
 assert.equal(gate.verdict,'APPROVED');assert.equal(gate.gate,'G0');assert.equal(gate.attemptId,ATTEMPT_ID);assert.equal(gate.freezeSha256,freezeSha256);
 assert.equal(gate.sourceReviewSha256,sha(sourceBytes));assert.deepEqual(gate.allowedEngines,PHASES);assert.equal(gate.maximumInvocationsPerEngine,1);assert.equal(gate.retries,0);assert.deepEqual(gate.budgets,LIMITS);
 assert.equal(gate.planReviewSha256,freeze.sourceHashes['qa/saas-01-t07-checkpoint/plan-review.json']);
 const release=await json(join(BASE,'execution-release-v3-02.json'));assert.equal(release.verdict,'AUTHORIZED');assert.equal(release.g0Sha256,g3Sha256);assert.equal(release.freezeSha256,freezeSha256);assert.deepEqual(release.engines,PHASES);
 // CLI-first gate is completed outside this browser invocation, in its own fixture/counter evidence.
 const binding=release.preflightBindings?.[phase];assert.equal(binding?.freezeSha256,freezeSha256);
 assert.match(binding.directory,/^qa\/saas-01-hosted-release-v3-checkpoint\/dev-cli-[0-9]+-[a-z0-9]+$/);
 const preflightPath=join(PACKAGE,binding.directory,'preflight.json'),sourcePath=join(PACKAGE,binding.directory,'sources.json'),exitPath=join(PACKAGE,binding.directory,'exit.json');
 assert.equal(sha(await readFile(preflightPath)),binding.preflightSha256);assert.equal(sha(await readFile(sourcePath)),binding.sourcesSha256);assert.equal(sha(await readFile(exitPath)),binding.exitSha256);
 const proof=await json(preflightPath),inputs=await json(sourcePath),exit=await json(exitPath);
 assert.equal(proof.passed,true);assert.equal(proof.manifestHash,RELEASE);assert.equal(exit.exitCode,0);assert.deepEqual(exit.command,['--preflight']);
 for(const path of [preflightPath,sourcePath,exitPath])assert.ok((await lstat(path)).mtimeMs>=(await lstat(join(BASE,'dev',FREEZE_FILE))).mtimeMs);
 assert.equal(proof.helper,'tests/helpers/saas-hosted-release-v3-preflight.mjs');assert.equal(proof.canonicalCSP,true);assert.equal(proof.cleanupComplete,true);
 assert.equal(proof.canonicalCSPHash,sha(freeze.expectedCSP.enforce));assert.equal(proof.rootHash,freeze.shellHash);assert.ok(Object.values(freeze.assetHashes).includes(proof.assetHash));
 assert.deepEqual(Object.keys(inputs).sort(),['tests/helpers/saas-hosted-runtime.mjs','tests/helpers/saas-hosted-release-v3-preflight.mjs','tests/helpers/saas-hosted-control.ts','src/core.ts','app/content-security-policy.ts','app/route.ts','dist/client/sw.js'].sort());
 for(const [path,hash]of Object.entries(inputs))assert.equal(hash,freeze.sourceHashes[path],'Preflight input drift');
 assert.equal(inputs['tests/helpers/saas-hosted-runtime.mjs'],freeze.sourceHashes['tests/helpers/saas-hosted-runtime.mjs']);
 assert.equal(inputs['tests/helpers/saas-hosted-release-v3-preflight.mjs'],freeze.sourceHashes['tests/helpers/saas-hosted-release-v3-preflight.mjs']);
 const claimPath=join(BASE,'dev',`claim-${ATTEMPT_ID}-${phase}.json`);
 if(claimOwner===null){
  await lstat(claimPath).then(()=>assert.fail('Attempt consumed'),error=>{if(error.code!=='ENOENT')throw error;});
  await lstat(join(BASE,'dev','active-engine.json')).then(()=>assert.fail('Engines must be sequential'),error=>{if(error.code!=='ENOENT')throw error;});
 }else{const claim=await json(claimPath);assert.equal(claim.runnerPid,claimOwner.runnerPid);assert.equal(claim.output,claimOwner.output);assert.equal(claim.freezeSha256,freezeSha256);assert.equal(claim.g0ReviewSha256,g3Sha256);}
 return {freeze,freezeSha256,g3Sha256,attemptId:ATTEMPT_ID};
}

export async function checkFreeDisk(context){
 const data=await statfs(context.tempParent),availableBytes=Number(data.bavail)*Number(data.bsize);
 assert.ok(Number.isSafeInteger(availableBytes)&&availableBytes>=LIMITS.initialFreeDiskBytes,'T07 initial free disk unavailable');
 return {at:Date.now(),availableBytes,requiredBytes:LIMITS.initialFreeDiskBytes,reserved:false};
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
export const ASSERTION_STAGES=Object.freeze(['STARTUP','PREFLIGHT','SETUP','T07-01','T07-02','T07-03','T07-04','FINAL','CLEANUP']);
export const ASSERTION_IDS=Object.freeze(['GATE','RELEASE','WINDOW','HTTP','LEDGER','DOMAIN','DOM','ATTRIBUTE','CANARY','EDITOR','HISTORY','HISTORY_DIGEST','ISOLATION','BASELINE','CSP_PROVENANCE','CSP_EXPECTATION','QUOTA','EGRESS','RESOURCE','CLEANUP']);
export function assertionAttribution(value){return {assertionId:ASSERTION_IDS.includes(value?.assertionId)?value.assertionId:null,assertionStage:ASSERTION_STAGES.includes(value?.assertionStage)?value.assertionStage:null};}
export function assertionMarkerFrames(value){return ASSERTION_IDS.includes(value?.assertionId)?[{file:'tests/saas-t07-v3.spec.ts',marker:value.assertionId,kind:'HARNESS_ATTRIBUTION_NOT_RAW_STACK'}]:[];}
export function systemErrorFrames(){return [];}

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
  assert.ok(++entries<=LIMITS.maxDiskEntries,'Disk inventory finite bound exceeded');allocatedBytes+=Number(stat.blocks??0)*512;
  if(stat.isDirectory())for(const name of await readdir(path))pending.push(join(path,name));else if(stat.isFile()||stat.isSymbolicLink())apparentBytes+=stat.size; // lstat counts own symlink bytes; never follow browser-profile lock links.
 }
 return {apparentBytes,allocatedBytes,entries,nonAtomicFilesystemSample:true};
}
// Sampling/ownership state lives only in the parent. Child checkpoints request that same serialized sample.
function ownerRPC(context,operation,extra={}){
 assert.equal(typeof process.send,'function');const token=randomUUID();
 return new Promise((yes,no)=>{
  const timer=setTimeout(()=>finish(new Error('OWNERSHIP_RPC_DEADLINE')),Math.max(1,Math.min(5000,context.workDeadlineAt-Date.now())));
  const finish=(error,value)=>{clearTimeout(timer);process.off('message',listener);if(error)no(error);else yes(value);};
  const listener=message=>{if(message?.type==='ownership-response'&&message.token===token)finish(message.ok?null:new Error('OWNERSHIP_UNKNOWN'),message.value);};
  process.on('message',listener);process.send({type:'ownership-request',token,operation,...extra},error=>{if(error)finish(error);});
 });
}
export const anchorBrowser=(context,pid)=>ownerRPC(context,'anchor-browser',{pid});
export async function resources(context,runDir,ownedRows){
 if(process.pid!==context.runnerPid)return ownerRPC(context,'sample',{runDir});
 assert.ok(Array.isArray(ownedRows)&&ownedRows.psFilter,'Parent verified ownership snapshot required');
 const root=await realpath(context.tempParent),target=await realpath(runDir);assert.ok(within(root,target));
 const disk=await diskUsage(root),nodeBytes=process.memoryUsage().rss,rssBytes=nodeBytes+ownedRows.reduce((n,row)=>n+row.rssBytes,0);
 assert.ok(Math.max(disk.apparentBytes,disk.allocatedBytes)<=LIMITS.diskBytes,'T07 local disk ceiling exceeded');assert.ok(rssBytes<=LIMITS.rssBytes,'T07 sampled RSS ceiling exceeded');
 return {at:Date.now(),disk,rss:{nodePid:process.pid,nodeBytes,ownedSumBytes:rssBytes,processes:ownedRows},sampledOnly:true,ownership:'ANCESTRY_ANCHORED_GROUPS_AND_KNOWN_BIRTHS',observerPsFilterApplied:ownedRows.psFilter.applied,observerPsExcludedCount:ownedRows.psFilter.excludedCount,observerPsProcessExcluded:ownedRows.psFilter.observerPsProcessExcluded};
}
async function durable(path,value){const handle=await open(path,'wx');try{await handle.writeFile(JSON.stringify(value,null,2)+'\n');await handle.sync();}finally{await handle.close();}const directory=await open(dirname(path),'r');try{await directory.sync();}finally{await directory.close();}}
export async function childContext(phase){
 const context=await json(process.env.FOLEGO_T07_CONTEXT??'');assert.equal(context.phase,phase);assert.equal(context.runnerPid,process.ppid);assert.ok(Date.now()<context.workDeadlineAt);
 assert.ok(within(join(BASE,'dev/runs'),context.output));assert.equal(context.attemptId,ATTEMPT_ID);assert.equal(typeof process.send,'function');const gates=await checkedGate(phase,context.attemptId,{runnerPid:context.runnerPid,output:context.output});assert.equal(context.freezeSha256,gates.freezeSha256);assert.equal(context.g3Sha256,gates.g3Sha256);return context;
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
 const args=process.argv.slice(2);assert.equal(args.length,4,'Use --engine chromium|webkit --attempt T07-XSS-02');assert.equal(args[0],'--engine');assert.equal(args[2],'--attempt');const phase=args[1],attemptId=args[3];
 const gates=await checkedGate(phase,attemptId);
 const startedAt=Date.now(),workDeadlineAt=startedAt+LIMITS.workMs,hardDeadlineAt=startedAt+LIMITS.phaseMs;
 const output=join(BASE,'dev/runs',`${ATTEMPT_ID}-${phase}-${startedAt}-${randomUUID().slice(0,8)}`),commandLog=join(output,'command.log');
 let child,tempParent,context,exitCode=null,firstFailure=null,childFirstFailure=null,productNeedsWork=false,activeClaimed=false,socketBudget=null,timer,samplePromise=null,stopped=false,diskStopped=false,fixtureLifecycle='STARTUP',temporaryDirectoryRemoved=false;
 let remainingOwned=null,inventoryVerification='UNKNOWN',ownershipUncertain=false,lastInventoryAt=null,unknownBytes=0,unknownLines=0,highWaterRss=0;
 const known=new Map(),anchors=new Map(),samples=[],lifecycle=[],cleanupErrors=[],suppressed=createHash('sha256');
 const fail=(stage,code)=>{firstFailure??={stage,code};};
 const terminal=extra=>({phase,attemptId:ATTEMPT_ID,g0ReviewSha256:gates.g3Sha256,freezeSha256:gates.freezeSha256,childFirstFailure,socketBudget,status:firstFailure?'RED':productNeedsWork?'NEEDS_WORK':'PASS',exitCode:firstFailure||productNeedsWork?1:0,childExitCode:exitCode,firstFailure,retries:0,remainingOwned,inventoryVerification,lastInventoryAt,lastKnownOwned:[...known.values()],temporaryDirectoryRemoved,processGroupAnchors:[...anchors.values()],cleanupComplete:inventoryVerification==='VERIFIED'&&remainingOwned?.length===0&&temporaryDirectoryRemoved&&cleanupErrors.length===0,fixtureLifecycle,lifecycle,cleanupErrors,elapsedMs:Date.now()-startedAt,deadlineMs:LIMITS.phaseMs,workBudgetMs:LIMITS.workMs,cleanupIncludedInDeadline:true,...extra});
 const best=async(stage,operation)=>{try{return await operation();}catch{fail(stage,'BEST_EFFORT_OPERATION_FAILED');cleanupErrors.push({stage,at:Date.now()});return null;}};
 let ownershipQueue=Promise.resolve();
 const serialize=operation=>{const result=ownershipQueue.then(operation);ownershipQueue=result.catch(()=>{});return result;};
 const adopt=row=>{const old=known.get(row.pid);if(old&&old.birth!==row.birth)throw new Error('OWNED_PID_RECYCLED');known.set(row.pid,row);};
 const register=()=>serialize(async()=>{
  try{
   const rows=await processInventory(),roots=[process.pid,...rows.filter(row=>known.get(row.pid)?.birth===row.birth).map(row=>row.pid)],tree=[...new Map(roots.flatMap(root=>descendants(rows,root)).map(row=>[row.pid,row])).values()];
   for(const row of tree)if(row.pid!==process.pid)adopt(row);
   // A detached process-group leader observed in the verified own tree is a birth-bound anchor.
   for(const row of tree)if(row.pid!==process.pid&&row.pid===row.pgid&&!anchors.has(row.pgid))anchors.set(row.pgid,{pid:row.pid,pgid:row.pgid,birth:row.birth,kind:'OBSERVED_OWN_DESCENDANT_GROUP'});
   for(const anchor of anchors.values()){
    const members=rows.filter(row=>row.pgid===anchor.pgid),witness=members.some(row=>!row.state.startsWith('Z')&&known.get(row.pid)?.birth===row.birth);
    if(!witness&&members.some(row=>known.get(row.pid)?.birth!==row.birth))throw new Error('GROUP_CONTINUITY_UNKNOWN');
    if(witness)for(const row of members)adopt(row);
   }
   // Never lose previously proved owners merely because their parent/PGID changed.
   const owned=rows.filter(row=>row.pid!==process.pid&&known.get(row.pid)?.birth===row.birth);
   const browserRoots=['/Users/pedroaugusto/Library/Caches/ms-playwright/chromium_headless_shell-1248/','/Users/pedroaugusto/Library/Caches/ms-playwright/webkit-2370/'];
   // A potential unowned pinned-engine/XPC process is uncertainty, NOT an ownership assignment.
   if(rows.some(row=>browserRoots.some(root=>row.executable.startsWith(root))&&row.pid!==process.pid&&known.get(row.pid)?.birth!==row.birth))throw new Error('UNATTRIBUTED_ENGINE_SERVICE');
   remainingOwned=ownershipUncertain?null:owned;Object.defineProperty(owned,'psFilter',{value:Object.freeze({...rows.psFilter})});inventoryVerification=ownershipUncertain?'UNKNOWN':'VERIFIED';lastInventoryAt=Date.now();if(ownershipUncertain)throw new Error('OWNERSHIP_UNCERTAINTY_LATCHED');return owned;
  }catch{ownershipUncertain=true;remainingOwned=null;inventoryVerification='UNKNOWN';throw new Error('OWNED_INVENTORY_UNAVAILABLE');}
 });
 const anchor=pid=>serialize(async()=>{
  const rows=await processInventory(),row=rows.find(row=>row.pid===pid),tree=descendants(rows,child.pid);
  assert.ok(row&&row.pgid===pid&&(tree.some(candidate=>candidate.pid===pid)||known.get(pid)?.birth===row.birth));
  adopt(row);anchors.set(row.pgid,{pid,pgid:row.pgid,birth:row.birth,kind:'PUBLIC_BROWSER_SERVER_LAUNCHER',nodeOwnerPid:child.pid,launcherMayBeWaitingShell:true});
  for(const member of rows)if(member.pgid===row.pgid)adopt(member);
  await persist(join(output,'browser-process-anchor.json'),{launcher:{pid,pgid:row.pgid,birth:row.birth},publicAPI:'BrowserServer.process()',launcherMayBeWaitingShell:true,endpointRetained:false});
  return {pid,pgid:row.pgid,birth:row.birth,verified:true};
 });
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
  const ownerRows=await processInventory(),owner=ownerRows.find(row=>row.pid===process.pid);assert.ok(owner);
  await persist(join(BASE,'dev','active-engine.json'),{pid:process.pid,birth:owner.birth,attemptId:ATTEMPT_ID,phase,output});activeClaimed=true;
  await persist(join(BASE,'dev',`claim-${ATTEMPT_ID}-${phase}.json`),{phase,attemptId:ATTEMPT_ID,g0ReviewSha256:gates.g3Sha256,runnerPid:process.pid,output,startedAt,freezeSha256:gates.freezeSha256,retry:0});
  const contract=await socketContract(),shortRoot=await realpath('/tmp');assert.equal(shortRoot,'/private/tmp');assert.equal((await lstat(shortRoot)).isDirectory(),true);
  const plannedFutureTemplateBytes=checkSocketBytes(join(shortRoot,'t7-XXXXXX','folego-hosted-XXXXXX','control.sock'));
  tempParent=await mkdtemp(join(shortRoot,'t7-'));await chmod(tempParent,0o700);const owned=await lstat(tempParent);assert.equal(owned.isSymbolicLink(),false);assert.equal(owned.uid,process.getuid());assert.equal(owned.mode&0o777,0o700);
  const resolvedParent=await realpath(tempParent);assert.equal(resolvedParent,tempParent);assert.match(basename(resolvedParent),/^t7-[A-Za-z0-9]{6}$/);
  socketBudget={...contract,plannedFutureTemplateBytes,resolvedFutureTemplateBytes:checkSocketBytes(join(resolvedParent,'folego-hosted-XXXXXX','control.sock')),suffixBytes:6,parentOwned:true,parentMode:'0700',actualSocketObserved:false};
  await persist(join(output,'socket-path-budget.json'),socketBudget);
  context={phase,attemptId:ATTEMPT_ID,socketBudget,output,tempParent,runnerPid:process.pid,startedAt,workDeadlineAt,hardDeadlineAt,freezeSha256:gates.freezeSha256,g3Sha256:gates.g3Sha256};
  await persist(join(output,'context.json'),context);await persist(join(output,'sources.json'),gates.freeze);await persist(join(output,'invocation.json'),{argv:[process.execPath,'tests/saas-t07-v3.spec.ts','--engine',phase,'--attempt',ATTEMPT_ID],attemptId:ATTEMPT_ID,gateFile:G0_GATE_FILE,limits:LIMITS,retry:0,nodeVersion:process.version,globalEnvironment:'minimal; no env/profile/NODE_OPTIONS inherited',gate:'G0 exact engine single-use plus separate root execution release'});
  await persist(join(output,'process.json'),{runnerPid:process.pid,startedAt,tempParent,ownedTemporaryParent:true});
 }catch{
  fail('PRE_RUNTIME_SETUP','SETUP_OR_SINGLE_USE_CLAIM_REJECTED');remainingOwned=[];inventoryVerification='VERIFIED';
  if(tempParent)await best('SETUP_TEMP_CLEANUP',async()=>{await rm(tempParent,{recursive:true,force:true});temporaryDirectoryRemoved=await lstat(tempParent).then(()=>false,error=>error.code==='ENOENT');});else temporaryDirectoryRemoved=true;
  const setupTerminal=await best('SETUP_TERMINAL',()=>durable(join(output,'terminal.json'),terminal({runtimeStarted:false})));
  if(activeClaimed&&setupTerminal!==null&&inventoryVerification==='VERIFIED'&&remainingOwned?.length===0&&temporaryDirectoryRemoved&&cleanupErrors.length===0)await best('SETUP_ACTIVE_RELEASE',()=>rm(join(BASE,'dev','active-engine.json')));clearTimeout(absoluteTimer);process.exitCode=1;return;
 }
 const sample=()=>{
  if(samplePromise||stopped)return samplePromise;
  samplePromise=(async()=>{
   try{
    const rows=await register();assert.ok(samples.length<LIMITS.maxSamples,'Sample bound');let ownership;
    if(!diskStopped){try{ownership=await json(join(output,'runtime-ownership.json'));}catch(error){if(error.code!=='ENOENT'||fixtureLifecycle!=='STARTUP')throw error;}}
    let measured;
    if(ownership&&!diskStopped){assert.equal(ownership.pid,child.pid);assert.ok(['STARTUP','ACTIVE'].includes(fixtureLifecycle));fixtureLifecycle='ACTIVE';measured=await resources(context,ownership.runDir,rows);}
    else{
     const disk=diskStopped?null:await diskUsage(tempParent);if(disk)assert.ok(Math.max(disk.apparentBytes,disk.allocatedBytes)<=LIMITS.diskBytes);
     const nodeBytes=process.memoryUsage().rss;
     measured={at:Date.now(),disk,diskScope:disk?'OWNED_TEMP_PARENT_STARTUP':null,stage:diskStopped?'FIXTURE_DISK_STOPPED_RSS_CONTINUES':'FIXTURE_STARTUP',rss:{nodePid:process.pid,nodeBytes,ownedSumBytes:nodeBytes+rows.reduce((sum,row)=>sum+row.rssBytes,0),processes:rows},sampledOnly:true,observerPsFilterApplied:rows.psFilter.applied,observerPsExcludedCount:rows.psFilter.excludedCount,observerPsProcessExcluded:rows.psFilter.observerPsProcessExcluded};
    }
    assert.ok(measured.rss.ownedSumBytes<=LIMITS.rssBytes);measured.sampleId=samples.length;samples.push(measured);highWaterRss=Math.max(highWaterRss,measured.rss.ownedSumBytes);return measured;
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
  const free=await checkFreeDisk(context);await persist(join(output,'free-disk-before-spawn.json'),free);
  child=spawn(process.execPath,['tests/saas-t07-v3.spec.ts','--engine',phase,'--attempt',ATTEMPT_ID],{cwd:PACKAGE,detached:true,env:{PATH:process.env.PATH??'/usr/bin:/bin',TMPDIR:tempParent,LANG:'en_US.UTF-8',FOLEGO_T07_CONTEXT:join(output,'context.json')},stdio:['ignore','pipe','pipe','ipc']});
  child.on('message',message=>{
   if(message?.type==='ownership-request')void (async()=>{
    try{assert.equal(typeof message.token,'string');let value;
     if(message.operation==='anchor-browser'){assert.ok(Number.isSafeInteger(message.pid));value=await anchor(message.pid);}
     else{assert.equal(message.operation,'sample');const metadata=await json(join(output,'runtime-ownership.json'));assert.equal(message.runDir,metadata.runDir);value=await sample();assert.ok(value);}
     await new Promise((yes,no)=>child.send({type:'ownership-response',token:message.token,ok:true,value},error=>error?no(error):yes()));
    }catch{ownershipUncertain=true;inventoryVerification='UNKNOWN';remainingOwned=null;fail('BROWSER_OWNERSHIP','OWNERSHIP_UNKNOWN');if(child.connected)try{child.send({type:'ownership-response',token:message.token,ok:false},()=>{});}catch{/* UNKNOWN already latched; never escape finalization through IPC. */}}
   })();
   else if(message?.type==='fixture-closed'){if(fixtureLifecycle==='CLOSING'){fixtureLifecycle='CLOSED';lifecycle.push({state:'CLOSED',at:Date.now()});}else fail('FIXTURE_LIFECYCLE','CLOSED_WITHOUT_CLOSING');}
   else void closing(message);
  });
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
  productNeedsWork=result?.status==='NEEDS_WORK';
  if(!['PASS','NEEDS_WORK'].includes(result?.status))fail('RESULT','MISSING_OR_FAILED_PHASE_RESULT');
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
  await best('MERGED_RESOURCE_EVIDENCE',async()=>{
   const measurements=await json(join(output,'measurements.json')),merged=[...new Map([...samples,...measurements.resourceSamples.map(entry=>entry.sample)].map(sample=>[sample.sampleId,sample])).values()].sort((a,b)=>a.at-b.at);
   assert.ok(merged.length>0&&merged.length<=LIMITS.maxSamples);
   for(const sample of merged){assert.ok(sample.rss.ownedSumBytes<=LIMITS.rssBytes);if(sample.disk)assert.ok(Math.max(sample.disk.apparentBytes,sample.disk.allocatedBytes)<=LIMITS.diskBytes);}
   await persist(join(output,'resource-summary.json'),{samples:merged.length,observedHighWaterRssBytes:Math.max(...merged.map(sample=>sample.rss.ownedSumBytes)),observedHighWaterDiskBytes:Math.max(0,...merged.filter(sample=>sample.disk).map(sample=>Math.max(sample.disk.apparentBytes,sample.disk.allocatedBytes))),budgets:LIMITS,absolutePeakMeasured:false,isolateHeapMeasured:false,billedCpuMeasured:false});
  });
  await best('COMMAND_EVIDENCE',()=>writeFile(commandLog,JSON.stringify({event:'suppressed-child-output',bytes:unknownBytes,lines:unknownLines,sha256:suppressed.digest('hex')})+'\n',{flag:'a'}));
  await best('IPC_DISCONNECT',async()=>{if(child?.connected)child.disconnect();});
  const terminalWritten=await best('TERMINAL_EVIDENCE',async()=>{await durable(join(output,'terminal.json'),terminal());return true;});
  if(activeClaimed&&terminalWritten&&inventoryVerification==='VERIFIED'&&remainingOwned?.length===0&&temporaryDirectoryRemoved&&cleanupErrors.length===0)await best('ACTIVE_RELEASE',()=>rm(join(BASE,'dev','active-engine.json')));
  // Otherwise preserve the original birth-bound mutex; UNKNOWN never reopens next-engine admission.
  if(!terminalWritten)try{writeFileSync(join(output,'terminal-minimum.json'),JSON.stringify(terminal({status:'RED'}),null,2)+'\n',{flag:'wx'});}catch{/* Independent emergency file; original failure stays in memory. */}
  if(!firstFailure&&!productNeedsWork&&terminalWritten)await best('PASS_RECEIPT',async()=>{const resultBytes=await readFile(join(output,'result.json')),terminalBytes=await readFile(join(output,'terminal.json'));await persist(join(BASE,'dev',`pass-${ATTEMPT_ID}-${phase}.json`),{phase,attemptId:ATTEMPT_ID,g0ReviewSha256:gates.g3Sha256,freezeSha256:gates.freezeSha256,relativeDirectory:resolve(output).slice(BASE.length+1),resultSha256:sha(resultBytes),terminalSha256:sha(terminalBytes)});});
  if(firstFailure&&terminalWritten)try{writeFileSync(join(output,'finalization-status.json'),JSON.stringify(terminal({status:'RED'}),null,2)+'\n',{flag:'wx'});}catch{/* Best effort independent of the inventory and regular terminal writer. */}
  clearTimeout(absoluteTimer);process.exitCode=firstFailure||productNeedsWork?1:0;
 }
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(()=>{process.stderr.write('T07 runner blocked before start; G0/source/root release/freeze/engine claim required.\n');process.exitCode=1;});
