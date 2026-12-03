// Source-only candidate. This local policy proof has not been executed.
// It has no external address: the only target is literal 127.0.0.1.
import {createHash} from 'node:crypto';
import {spawn,execFileSync} from 'node:child_process';
import {lstat,readFile,realpath,writeFile} from 'node:fs/promises';
import net from 'node:net';
import {isAbsolute,join,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';

const PACKAGE='/Users/pedroaugusto/Documents/Pedro/PedroHub/apps/folego';
const GATE=join(PACKAGE,'qa/saas-01-hosted-h5-checkpoint/g0-build-only-20261202-02');
const EVIDENCE=join(GATE,'evidence');
const SELF=fileURLToPath(import.meta.url);
const HEX=/^[a-f0-9]{64}$/;
const DENIED=new Set(['EPERM','EACCES']);
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const fail=reason=>{throw new Error(`H5_R3_POLICY_PROOF_REFUSED:${reason}`);};
const ROLE_PATHS={
 plan:join(PACKAGE,'qa/SAAS-01-AC10-H5-G0-BUILD-ONLY-GATE-PLAN-R4-2026-12-02.md'),
 planQa:join(PACKAGE,'qa/SAAS-01-AC10-H5-G0-BUILD-ONLY-GATE-PLAN-R4-QA-REVIEW-2026-12-02.md'),
 policy:join(EVIDENCE,'no-network-candidate.sb'),
 verifier:SELF,
 environment:join(EVIDENCE,'environment.json'),
 // Separate policy-proof QA/receipt paths are not specified by R4 yet.
 policyQa:null,bindingR4:null,
};

function waitWithin(promise,ms){
 return new Promise(done=>{
  const timer=setTimeout(()=>done({timeout:true}),Math.max(0,ms));
  promise.then(value=>{clearTimeout(timer);done({value});},error=>{
   clearTimeout(timer);done({error:String(error)});
  });
 });
}

function groupMembers(pgid){
 const text=execFileSync('/bin/ps',['-A','-o','pid=,ppid=,pgid='],
  {encoding:'utf8',timeout:2000});
 return text.split('\n').map(line=>line.trim().split(/\s+/).map(Number))
  .filter(row=>row.length===3&&row.every(Number.isInteger)&&row[2]===pgid)
  .map(([pid,ppid])=>({pid,ppid}));
}

function groupSignal(pgid,signal){
 try{process.kill(-pgid,signal);}catch(error){if(error.code!=='ESRCH')throw error;}
}

function fdTypes(pid){
 try{
  const output=execFileSync('/usr/sbin/lsof',['-nP','-p',String(pid),'-F','ft'],
   {encoding:'utf8',timeout:2000});
  const entries=[];
  for(const line of output.split('\n')){
   if(line.startsWith('f'))entries.push({fd:line.slice(1),type:null});
   if(line.startsWith('t')&&entries.length)entries[entries.length-1].type=line.slice(1);
  }
  return entries;
 }catch(error){if(error.status===1)return null;throw error;}
}

async function drainGroup(pgid,deadline){
 let members=groupMembers(pgid);
 if(members.length)groupSignal(pgid,'SIGTERM');
 while(members.length&&Date.now()<deadline-1000){
  await new Promise(done=>setTimeout(done,200));members=groupMembers(pgid);
 }
 if(members.length)groupSignal(pgid,'SIGKILL');
 while(members.length&&Date.now()<deadline){
  await new Promise(done=>setTimeout(done,200));members=groupMembers(pgid);
 }
 return members;
}

function safePath(path){
 if(typeof path!=='string'||!isAbsolute(path))fail('path not absolute');
 const canonical=resolve(path);
 if(!canonical.startsWith(PACKAGE+sep)||/(worker-sink|attempt5|attempt-5|gate-b)/i.test(canonical))
  fail('forbidden path');
 return canonical;
}

async function bound(role,entry){
 if(!entry||!HEX.test(entry.sha256??''))fail('missing binding');
 if(!ROLE_PATHS[role]||entry.path!==ROLE_PATHS[role])fail(`R4 role path unresolved: ${role}`);
 const path=safePath(entry.path),meta=await lstat(path);
 if(!meta.isFile()||meta.isSymbolicLink()||sha(await readFile(path))!==entry.sha256)
  fail('binding changed');
 return path;
}

async function validateReceipt(path){
 path=safePath(path);
 if(!path.startsWith(EVIDENCE+sep))fail('receipt outside evidence');
 const meta=await lstat(path);
 if(!meta.isFile()||meta.isSymbolicLink())fail('receipt not regular');
 const receipt=JSON.parse(await readFile(path,'utf8'));
 if(receipt.schema!=='folego-h5-g0-build-only-r3-policy-proof-receipt-v1'
  ||receipt.status!=='GO_POLICY_PROOF_AND_OWNER_AUTHORIZED'
  ||typeof receipt.ownerDecisionText!=='string'
  ||!receipt.ownerDecisionText.startsWith('H5-G0-POLICY-PROOF-AUTORIZAR')
  ||receipt.ownerDecisionText.includes('<')
  ||sha(Buffer.from(receipt.ownerDecisionText))!==receipt.ownerDecisionSha256
  ||receipt.destination!==GATE||receipt.zeroRetry!==true)fail('receipt scope incomplete');
 for(const key of ['plan','planQa','bindingR4','policy','policyQa','verifier','environment'])
  await bound(key,receipt.bindings?.[key]);
 if(resolve(receipt.bindings.verifier.path)!==SELF
  ||resolve(receipt.bindings.policy.path)!==join(EVIDENCE,'no-network-candidate.sb'))
  fail('wrong verifier or policy');
 const qa=await readFile(receipt.bindings.policyQa.path,'utf8');
 if(!qa.includes('GO_POLICY_PROOF'))fail('policy QA gate missing');
 const environment=JSON.parse(await readFile(receipt.bindings.environment.path,'utf8'));
 if(typeof environment.node?.path!=='string'||!HEX.test(environment.node?.sha256??'')
  ||sha(await readFile(environment.node.path))!==environment.node.sha256)
  fail('Node toolchain changed');
 return {receipt,node:environment.node.path};
}

async function tryConnect(port){
 return new Promise(done=>{
  const socket=net.connect({host:'127.0.0.1',port});
  const timer=setTimeout(()=>{socket.destroy();done({denied:false,code:'TIMEOUT'});},3000);
  socket.once('connect',()=>{clearTimeout(timer);socket.destroy();done({denied:false,code:'CONNECTED'});});
  socket.once('error',error=>{clearTimeout(timer);done({denied:DENIED.has(error.code),code:error.code??'ERROR'});});
 });
}

async function tryBind(){
 return new Promise(done=>{
  const server=net.createServer();
  const timer=setTimeout(()=>{server.close();done({denied:false,code:'TIMEOUT'});},3000);
  server.once('error',error=>{clearTimeout(timer);done({denied:DENIED.has(error.code),code:error.code??'ERROR'});});
  server.listen(0,'127.0.0.1',()=>{
   clearTimeout(timer);server.close(()=>done({denied:false,code:'BOUND'}));
  });
 });
}

async function childMode(mode,receiptPath,port){
 const {node}=await validateReceipt(receiptPath);
 if(!Number.isInteger(port)||port<1||port>65535)fail('invalid loopback port');
 const connect=await tryConnect(port),bind=await tryBind();
 let inherited=null;
 if(mode==='--child'){
  const grand=spawn(node,[SELF,'--grandchild',receiptPath,String(port)],
   {cwd:PACKAGE,shell:false,env:{PATH:'/usr/bin:/bin',LANG:'en_US.UTF-8'},
    stdio:['ignore','pipe','pipe']});
  let output='';grand.stdout.on('data',chunk=>{output=(output+chunk.toString()).slice(0,8192);});
  const grandExit=new Promise(done=>{grand.once('error',error=>done({error:String(error)}));
   grand.once('exit',(code,signal)=>done({code,signal}));});
  let outcome=await waitWithin(grandExit,5000);
  if(outcome.timeout){grand.kill('SIGKILL');outcome=await waitWithin(grandExit,1000);}
  if(outcome.timeout||outcome.error||outcome.value?.code!==0||outcome.value?.signal)
   fail('grandchild did not complete within deadline');
  inherited=JSON.parse(output);
 }
 const passed=connect.denied&&bind.denied&&(mode==='--grandchild'||inherited?.passed===true);
 process.stdout.write(JSON.stringify({mode,connect,bind,inherited,passed})+'\n');
 if(!passed)process.exitCode=1;
}

async function parentMode(receiptPath){
 const {receipt,node}=await validateReceipt(receiptPath);
 const target=join(EVIDENCE,'policy-proof-result.json');
 try{await lstat(target);fail('proof output exists');}catch(error){if(error.code!=='ENOENT')throw error;}
 let accepted=0;
 const listener=net.createServer(socket=>{accepted++;socket.destroy();});
 await new Promise((done,reject)=>{
  listener.once('error',reject);
  listener.listen(0,'127.0.0.1',done);
 });
 const address=listener.address();
 if(!address||typeof address==='string'||address.address!=='127.0.0.1')fail('listener not loopback');
 let child=null,exit=null,output='',errorOutput='',childFds=null;
 try{
  const argv=['-f',receipt.bindings.policy.path,node,SELF,'--child',receiptPath,String(address.port)];
  child=spawn('/usr/bin/sandbox-exec',argv,{cwd:PACKAGE,shell:false,detached:true,
   env:{PATH:'/usr/bin:/bin',LANG:'en_US.UTF-8'},stdio:['ignore','pipe','pipe']});
  if(child.pid)childFds=fdTypes(child.pid);
  child.stdout.on('data',chunk=>{output=(output+chunk.toString()).slice(0,8192);});
  child.stderr.on('data',chunk=>{errorOutput=(errorOutput+chunk.toString()).slice(0,8192);});
  const childExit=new Promise(done=>{child.once('error',error=>done({error:String(error)}));
   child.once('exit',(code,signal)=>done({code,signal}));});
  let outcome=await waitWithin(childExit,10000);
  if(outcome.timeout&&child.pid){groupSignal(child.pid,'SIGTERM');outcome=await waitWithin(childExit,1000);}
  if(outcome.timeout&&child.pid){groupSignal(child.pid,'SIGKILL');outcome=await waitWithin(childExit,1000);}
  exit=outcome.value??{error:outcome.error??'timeout'};
 }finally{
  await new Promise(done=>listener.close(done));
 }
 const survivors=child?.pid?await drainGroup(child.pid,Date.now()+3000):[];
 let childResult=null;
 try{childResult=JSON.parse(output);}catch{/* Invalid or missing child evidence is NO-GO. */}
 const noSocketFd=Array.isArray(childFds)&&!childFds.some(fd=>/IPv[46]|unix|socket/i.test(fd.type??''));
 const passed=exit?.code===0&&!exit.signal&&accepted===0&&survivors.length===0&&noSocketFd
  &&childResult?.passed===true&&childResult.inherited?.passed===true;
 const result={schema:'folego-h5-g0-build-only-r3-policy-proof-v1',
  status:passed?'POLICY_DENIAL_PASS':'NO_GO',listenerAddress:'127.0.0.1',
  listenerPort:address.port,acceptedConnections:accepted,childPid:child?.pid??null,
  childExit:exit,childResult,survivors,childFds,noSocketFd,
  stderrSummary:errorOutput.slice(0,512),
  policySha256:receipt.bindings.policy.sha256,verifierSha256:receipt.bindings.verifier.sha256,
  externalAddressAttempted:false,zeroRetry:true};
 await writeFile(target,JSON.stringify(result,null,2)+'\n',{flag:'wx',mode:0o600});
 if(!passed)fail('local denial or inherited denial not proven');
}

async function main(){
 // No proof is executable from this source until the separate R4 receipt and
 // structured QA proof contract have been frozen and independently reviewed.
 fail('R4_POLICY_PROOF_AUTHORIZATION_NOT_FROZEN');
 const [mode,path,port]=process.argv.slice(2);
 if(!['--prove','--child','--grandchild'].includes(mode)||!path)fail('invalid mode');
 if(mode==='--prove'){
  if(port!==undefined)fail('unexpected argument');
  await parentMode(path);
 }else await childMode(mode,path,Number(port));
}

main().catch(async error=>{
 const message=String(error?.message??error).slice(0,500);
 try{
  const meta=await lstat(EVIDENCE);
  if(meta.isDirectory()&&!meta.isSymbolicLink()&&(await realpath(EVIDENCE))===EVIDENCE
   &&meta.uid===process.getuid()&&(meta.mode&0o077)===0)
   await writeFile(join(EVIDENCE,'policy-proof-rejection-r4-candidate.json'),
    JSON.stringify({schema:'folego-h5-g0-build-only-r4-policy-rejection-candidate-v1',
     status:'NO_GO',atUtc:new Date().toISOString(),reason:message},null,2)+'\n',
    {flag:'wx',mode:0o600});
 }catch{/* Preserve original refusal. */}
 process.stderr.write(`${message}\n`);process.exitCode=1;
});
