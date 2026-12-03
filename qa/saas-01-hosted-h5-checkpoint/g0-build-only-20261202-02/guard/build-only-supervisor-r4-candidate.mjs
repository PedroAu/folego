// Candidate source only. This file has not been used to run a build.
// The required QA, policy proof and owner receipt do not exist yet.
import {createHash} from 'node:crypto';
import {spawn,execFileSync} from 'node:child_process';
import {createReadStream,createWriteStream,statfsSync} from 'node:fs';
import {lstat,mkdir,readFile,readlink,realpath,statfs,writeFile} from 'node:fs/promises';
import {finished} from 'node:stream/promises';
import {isAbsolute,join,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';

const PACKAGE='/Users/pedroaugusto/Documents/Pedro/PedroHub/apps/folego';
const GATE=join(PACKAGE,'qa/saas-01-hosted-h5-checkpoint/g0-build-only-20261202-02');
const SELF=fileURLToPath(import.meta.url);
const REQUIRED_BINDINGS=['plan','planQa','bindingR4','source','dependencies','preimages','profile',
 'environment','policy','policyProof','policyProofQa','p0Qa','supervisor','p2Executor'];
const ROLE_PATHS={
 plan:join(PACKAGE,'qa/SAAS-01-AC10-H5-G0-BUILD-ONLY-GATE-PLAN-R4-2026-12-02.md'),
 planQa:join(PACKAGE,'qa/SAAS-01-AC10-H5-G0-BUILD-ONLY-GATE-PLAN-R4-QA-REVIEW-2026-12-02.md'),
 source:join(GATE,'evidence/build-source-before-r3.json'),
 dependencies:join(GATE,'evidence/dependency-files-before-r2.json'),
 preimages:join(GATE,'evidence/generated-before.json'),
 profile:join(GATE,'evidence/execution-profile-freeze.json'),
 environment:join(GATE,'evidence/environment.json'),
 policy:join(GATE,'evidence/no-network-candidate.sb'),
 supervisor:SELF,
 p2Executor:join(GATE,'guard/p2-release-executor-r4-candidate.mjs'),
 // R4 binding, positive QA and policy proof paths are not yet frozen.
 bindingR4:null,p0Qa:null,policyProof:null,policyProofQa:null,
};
const HEX=/^[a-f0-9]{64}$/;
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const sorted=value=>Array.isArray(value)?value.map(sorted):value&&typeof value==='object'
 ?Object.fromEntries(Object.keys(value).sort().map(key=>[key,sorted(value[key])])):value;
const fail=message=>{throw new Error(`BUILD_ONLY_R3_REFUSED:${message}`);};
const forbiddenName=name=>/(worker-sink|attempt5|attempt-5|gate-b)/i.test(name);

function inside(path,root){
 if(typeof path!=='string'||!isAbsolute(path)||resolve(path)!==path||forbiddenName(path))
  fail('path outside frozen scope');
 if(path!==root&&!path.startsWith(root+sep))fail('path outside frozen scope');
 return path;
}

async function regularInside(path,root){
 inside(path,root);
 const metadata=await lstat(path);
 if(!metadata.isFile()||metadata.isSymbolicLink()||(await realpath(path))!==path)
  fail('binding path not canonical regular file');
 return metadata;
}

async function boundFile(role,entry){
 if(!entry||typeof entry.sha256!=='string'||!HEX.test(entry.sha256))fail('invalid binding');
 if(!ROLE_PATHS[role]||entry.path!==ROLE_PATHS[role])fail(`R4 role path unresolved: ${role}`);
 await regularInside(entry.path,PACKAGE);
 const actual=sha(await readFile(entry.path));
 if(actual!==entry.sha256)fail('binding bytes changed');
 return entry.path;
}

async function fileSha(path){
 const hash=createHash('sha256');
 for await(const chunk of createReadStream(path))hash.update(chunk);
 return hash.digest('hex');
}

async function verifyInventory(path,root,absoluteExceptions=[]){
 const inventory=JSON.parse(await readFile(path,'utf8'));
 if(!Array.isArray(inventory.items)||!HEX.test(inventory.canonicalItemsSha256??'')
  ||inventory.itemCount!==undefined&&inventory.itemCount!==inventory.items.length
  ||sha(Buffer.from(JSON.stringify(sorted(inventory.items))))!==inventory.canonicalItemsSha256)
  fail('invalid inventory');
 // The bound manifest bytes were checked separately. Item checks catch drift
 // before spawn; P2's fresh inventory must also detect added or removed paths.
 for(const item of inventory.items){
  if(!item||typeof item.path!=='string'||forbiddenName(item.path))fail('forbidden inventory path');
  let absolute;
  if(isAbsolute(item.path)){
   if(!absoluteExceptions.includes(item.path))fail('unexpected absolute inventory path');
   absolute=item.path;
  }else{
   if(item.path===''||item.path.split(/[\\/]/).some(part=>part===''||part==='.'||part==='..'))fail('inventory traversal');
   absolute=resolve(root,item.path);inside(absolute,root);
  }
  const metadata=await lstat(absolute);
  if(item.type==='file'){
   if(!metadata.isFile()||metadata.isSymbolicLink()||metadata.size!==item.size
    ||(metadata.mode&0o777).toString(8)!==String(item.mode).replace(/^0o/,'')
    ||(await realpath(absolute))!==absolute
    ||(await fileSha(absolute))!==item.sha256)fail('inventory source drift');
  }else if(item.type==='symlink'||item.type==='symlink-dir'){
   if(!metadata.isSymbolicLink()||(await readlink(absolute))!==item.target)fail('inventory symlink drift');
   const target=await realpath(absolute);
   if(target!==root&&!target.startsWith(root+sep))fail('symlink escapes inventory root');
  }else fail('unexpected inventory item type');
 }
}

function ownGroupPids(pgid){
 const output=execFileSync('/bin/ps',['-A','-o','pid=,ppid=,pgid='],{encoding:'utf8',timeout:2000});
 return output.split('\n').map(line=>line.trim().split(/\s+/).map(Number))
  .filter(row=>row.length===3&&row.every(Number.isInteger)&&row[2]===pgid)
  .map(([pid,ppid])=>({pid,ppid}));
}

function socketCount(pids){
 if(pids.length===0)return 0;
 try{
  const output=execFileSync('/usr/sbin/lsof',['-nP','-a','-i','-p',pids.map(item=>item.pid).join(',')],
   {encoding:'utf8',timeout:2000});
  return Math.max(0,output.trim().split('\n').length-1);
 }catch(error){if(error.status===1)return 0;throw error;}
}

function signalGroup(pgid,signal){
 try{process.kill(-pgid,signal);}catch(error){if(error.code!=='ESRCH')throw error;}
}

function settledWithin(promise,ms){
 return new Promise(done=>{
  const timer=setTimeout(()=>done({kind:'timeout'}),ms);
  promise.then(value=>{clearTimeout(timer);done({kind:'exit',value});},
   error=>{clearTimeout(timer);done({kind:'error',error});});
 });
}

async function waitForGroupEmpty(pgid,ms){
 const deadline=Date.now()+ms;
 while(Date.now()<deadline){
  const left=ownGroupPids(pgid);
  if(left.length===0)return [];
  await new Promise(done=>setTimeout(done,200));
 }
 return ownGroupPids(pgid);
}

async function main(){
 // R4 has not fixed the exact owner/QA/proof authorization grammar.  This
 // candidate is deliberately non-executable until a new reviewed version
 // replaces this guard with exact structured bindings.
 // A reviewed successor must also integrate bounded P2 under the 330 s
 // global budget; the P1-only body below is not a complete R4 supervisor.
 fail('R4_AUTHORIZATION_FORMULA_NOT_FROZEN');
 if(process.argv.length!==3)fail('one receipt path required');
 const receiptPath=process.argv[2];
 if(!isAbsolute(receiptPath)||!receiptPath.startsWith(GATE+'/'))fail('receipt must be inside reserved gate');
 const receiptMeta=await lstat(receiptPath);
 if(!receiptMeta.isFile()||receiptMeta.isSymbolicLink())fail('invalid receipt file');
 const receipt=JSON.parse(await readFile(receiptPath,'utf8'));
 if(receipt.schema!=='folego-h5-g0-build-only-r3-owner-receipt-v1'
  ||receipt.status!=='GO_BUILD_ONLY_PREP_AND_OWNER_AUTHORIZED'
  ||typeof receipt.ownerDecisionText!=='string'
  ||!receipt.ownerDecisionText.startsWith('H5-G0-BUILD-ONLY-R3-AUTORIZAR')
  ||receipt.ownerDecisionText.includes('<')
  ||typeof receipt.ownerDecisionSha256!=='string'
  ||sha(Buffer.from(receipt.ownerDecisionText))!==receipt.ownerDecisionSha256
  ||receipt.cwd!==PACKAGE
  ||receipt.destination!==GATE
  ||receipt.zeroRetry!==true
  ||receipt.maxBuildMs!==180000
  ||receipt.maxCleanupMs!==30000
  ||receipt.maxIncrementalBytes!==2*1024**3
  ||!receipt.bindings||typeof receipt.bindings!=='object')fail('receipt scope incomplete');
 for(const key of REQUIRED_BINDINGS)await boundFile(key,receipt.bindings[key]);
 const frozenEnv=JSON.parse(await readFile(receipt.bindings.environment.path,'utf8'));
 const toolchain=[frozenEnv.node?.path,frozenEnv.npm?.path,frozenEnv.sandboxExec?.path];
 if(toolchain.some(path=>typeof path!=='string'||!isAbsolute(path)||forbiddenName(path)))
  fail('invalid toolchain exceptions');
 await verifyInventory(receipt.bindings.source.path,PACKAGE,toolchain);
 await verifyInventory(receipt.bindings.dependencies.path,join(PACKAGE,'node_modules'));
 if(resolve(receipt.bindings.supervisor.path)!==SELF)fail('supervisor binding mismatch');
 if(resolve(receipt.bindings.policy.path)!==join(GATE,'evidence/no-network-candidate.sb'))fail('policy path mismatch');
 const qaText=await readFile(receipt.bindings.p0Qa.path,'utf8');
 if(!qaText.includes('GO_BUILD_ONLY_PREP'))fail('QA gate not present');
 const proofText=await readFile(receipt.bindings.policyProof.path,'utf8');
 if(!proofText.includes('POLICY_DENIAL_PASS'))fail('policy proof not present');
 if(await realpath(PACKAGE)!==PACKAGE)fail('package path changed');
 if(await realpath(GATE)!==GATE)fail('gate path changed');
 try{await lstat(join(PACKAGE,'.braces-depth-v2.lock'));fail('Braces lock present');}catch(error){if(error.code!=='ENOENT')throw error;}
 try{await lstat(join(GATE,'release'));fail('release destination exists');}catch(error){if(error.code!=='ENOENT')throw error;}
 const space=await statfs(PACKAGE);
 const freeStart=space.bavail*space.bsize;
 if(freeStart<4*1024**3)fail('insufficient free space');
 const env=receipt.environment;
 if(!env||typeof env.PATH!=='string'||!env.PATH||typeof env.TMPDIR!=='string'
  ||!isAbsolute(env.TMPDIR)||env.LANG!=='en_US.UTF-8'
  ||typeof env.npm!=='string'||!isAbsolute(env.npm))fail('invalid environment');
 if(Object.keys(env).sort().join(',')!==
  (env.HOME?'HOME,LANG,PATH,TMPDIR,npm':'LANG,PATH,TMPDIR,npm'))fail('extra environment key');
 if(env.PATH!==frozenEnv.path||resolve(env.npm)!==frozenEnv.npm.path)fail('environment differs from freeze');
 if(sha(await readFile(frozenEnv.npm.path))!==frozenEnv.npm.sha256
  ||sha(await readFile(frozenEnv.node.path))!==frozenEnv.node.sha256
  ||sha(await readFile('/usr/bin/sandbox-exec'))!==frozenEnv.sandboxExec.sha256)fail('toolchain bytes changed');
 const tmp=join(GATE,'evidence','owned-tmp');
 if(resolve(env.TMPDIR)!==tmp)fail('TMPDIR is not gate owned');
 const evidence=join(GATE,'evidence');
 const evidenceMeta=await lstat(evidence);
 if(!evidenceMeta.isDirectory()||evidenceMeta.isSymbolicLink()
  ||(await realpath(evidence))!==evidence||evidenceMeta.uid!==process.getuid()
  ||(evidenceMeta.mode&0o077)!==0)fail('evidence directory not owned and private');
 await mkdir(tmp,{recursive:false,mode:0o700});
 const tmpMeta=await lstat(tmp);
 if(!tmpMeta.isDirectory()||tmpMeta.isSymbolicLink()||(await realpath(tmp))!==tmp
  ||tmpMeta.uid!==process.getuid()||(tmpMeta.mode&0o077)!==0)fail('TMPDIR not owned and private');
 const childEnv={PATH:env.PATH,TMPDIR:tmp,LANG:env.LANG};
 const cleanEnv=[`PATH=${env.PATH}`,`TMPDIR=${tmp}`,'LANG=en_US.UTF-8'];
 if(env.HOME){
  inside(env.HOME,GATE);
  const homeMeta=await lstat(env.HOME);
  if(!homeMeta.isDirectory()||homeMeta.isSymbolicLink()
   ||(await realpath(env.HOME))!==env.HOME||homeMeta.uid!==process.getuid()
   ||(homeMeta.mode&0o077)!==0)fail('HOME must be gate owned and private');
  cleanEnv.push(`HOME=${env.HOME}`);
 }
 const argv=['-f',receipt.bindings.policy.path,'/usr/bin/env','-i',...cleanEnv,env.npm,'run','build'];
 const stdout=createWriteStream(join(evidence,'build.stdout'),{flags:'wx',mode:0o600});
 const stderr=createWriteStream(join(evidence,'build.stderr'),{flags:'wx',mode:0o600});
 const startedAt=new Date().toISOString();
 const hardDeadline=Date.now()+receipt.maxBuildMs+receipt.maxCleanupMs;
 const child=spawn('/usr/bin/sandbox-exec',argv,{cwd:PACKAGE,env:childEnv,detached:true,shell:false,
  stdio:['ignore','pipe','pipe']});
 const pgid=Number.isInteger(child.pid)&&child.pid>0?child.pid:null;
 const observations=[];
 let outputBytes=0,reason=null,exitCode=null,exitSignal=null;
 const exitPromise=new Promise(done=>{
  child.once('error',error=>done({error:error.message}));
  child.once('exit',(code,signal)=>done({code,signal}));
 });
 const logError=error=>{reason??=`log-error:${error.code??error.message}`;if(pgid)signalGroup(pgid,'SIGTERM');};
 stdout.on('error',logError);stderr.on('error',logError);
 for(const [pipe,target] of [[child.stdout,stdout],[child.stderr,stderr]]){
  pipe.on('error',logError);
  pipe.on('data',chunk=>{
   outputBytes+=chunk.length;
   if(outputBytes>receipt.maxIncrementalBytes){reason??='output-cap';if(pgid)signalGroup(pgid,'SIGTERM');}
  });
  pipe.pipe(target);
 }
 const sample=setInterval(()=>{
  try{
   const pids=pgid?ownGroupPids(pgid):[],freeNow=statfsSync(PACKAGE);
   observations.push({at:new Date().toISOString(),pids,socketCount:socketCount(pids),
    availableBytes:freeNow.bavail*freeNow.bsize});
   if(freeStart-freeNow.bavail*freeNow.bsize>receipt.maxIncrementalBytes){
    reason??='disk-cap';if(pgid)signalGroup(pgid,'SIGTERM');
   }
  }
  catch{reason??='process-observer-failed';if(pgid)signalGroup(pgid,'SIGTERM');}
 },1000);
 try{
  let outcome=await settledWithin(exitPromise,receipt.maxBuildMs);
  if(outcome.kind==='timeout'){
   reason??='build-timeout';if(pgid)signalGroup(pgid,'SIGTERM');
   outcome=await settledWithin(exitPromise,Math.min(receipt.maxCleanupMs/2,Math.max(0,hardDeadline-Date.now())));
   if(outcome.kind==='timeout'){
    reason??='build-timeout-no-exit';if(pgid)signalGroup(pgid,'SIGKILL');
    outcome=await settledWithin(exitPromise,Math.max(0,hardDeadline-Date.now()));
   }
  }
  if(outcome.kind==='exit'){
   if(outcome.value.error)reason??=`spawn-error:${outcome.value.error}`;
   exitCode=outcome.value.code??null;exitSignal=outcome.value.signal??null;
  }else reason??='child-unreaped-at-deadline';
 }finally{clearInterval(sample);}
 let survivors=pgid?await waitForGroupEmpty(pgid,Math.min(1000,Math.max(0,hardDeadline-Date.now()))):[];
 if(survivors.length){signalGroup(pgid,'SIGTERM');survivors=await waitForGroupEmpty(pgid,Math.min(5000,Math.max(0,hardDeadline-Date.now())));}
 if(survivors.length){signalGroup(pgid,'SIGKILL');survivors=await waitForGroupEmpty(pgid,Math.max(0,hardDeadline-Date.now()));}
 if(survivors.length)reason??='surviving-descendants';
 // Drain and close both log sinks before the result can claim a complete log.
 const logWait=Math.max(0,hardDeadline-Date.now());
 const logs=await Promise.all([settledWithin(finished(stdout),logWait),settledWithin(finished(stderr),logWait)]);
 if(logs.some(item=>item.kind!=='exit'))reason??='log-flush-unverified';
 let lockRetained=false;
 try{await lstat(join(PACKAGE,'.braces-depth-v2.lock'));lockRetained=true;}
 catch(error){if(error.code!=='ENOENT')throw error;}
 if(lockRetained)reason??='retained-braces-lock';
 const finalSpace=await statfs(PACKAGE);
 const result={schema:'folego-h5-g0-build-only-r3-supervisor-result-v1',startedAt,endedAt:new Date().toISOString(),
  argv,cwd:PACKAGE,pgid,exitCode,exitSignal,outputBytes,availableBeforeBytes:freeStart,
  availableAfterBytes:finalSpace.bavail*finalSpace.bsize,observations,survivors,lockRetained,reason,
  status:exitCode===0&&!exitSignal&&!reason&&!survivors.length?'BUILD_COMMAND_EXIT_ZERO_ONLY':'NO_GO'};
 await writeFile(join(evidence,'build-supervisor-result.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx',mode:0o600});
 if(result.status!=='BUILD_COMMAND_EXIT_ZERO_ONLY')fail(result.reason??'build nonzero');
}

main().catch(async error=>{
 const message=String(error?.message??error).slice(0,500);
 try{
  const evidence=join(GATE,'evidence');
  const meta=await lstat(evidence);
  if(meta.isDirectory()&&!meta.isSymbolicLink()&&(await realpath(evidence))===evidence
   &&meta.uid===process.getuid()&&(meta.mode&0o077)===0){
   const result={schema:'folego-h5-g0-build-only-r4-preflight-rejection-candidate-v1',
    status:'NO_GO',atUtc:new Date().toISOString(),reason:message};
   await writeFile(join(evidence,'preflight-rejection-r4-candidate.json'),
    JSON.stringify(result,null,2)+'\n',{flag:'wx',mode:0o600});
  }
 }catch{/* Never replace the first refusal with a logging failure. */}
 process.stderr.write(`${message}\n`);process.exitCode=1;
});
