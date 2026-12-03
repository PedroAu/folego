// Source-only candidate. This local policy proof has not been executed.
// It has no external address: the only target is literal 127.0.0.1.
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {lstat,readFile,writeFile} from 'node:fs/promises';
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

function safePath(path){
 if(typeof path!=='string'||!isAbsolute(path))fail('path not absolute');
 const canonical=resolve(path);
 if(!canonical.startsWith(PACKAGE+sep)||/(worker-sink|attempt5|attempt-5|gate-b)/i.test(canonical))
  fail('forbidden path');
 return canonical;
}

async function bound(entry){
 if(!entry||!HEX.test(entry.sha256??''))fail('missing binding');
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
 for(const key of ['plan','planQa','policy','policyQa','verifier','environment'])
  await bound(receipt.bindings?.[key]);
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
  let output='';grand.stdout.on('data',chunk=>{output+=chunk.toString().slice(0,4096);});
  const timer=setTimeout(()=>grand.kill('SIGKILL'),5000);
  try{
   const exit=await new Promise((done,reject)=>{grand.once('error',reject);grand.once('exit',(code,signal)=>done({code,signal}));});
   if(exit.code!==0||exit.signal)fail('grandchild did not complete');
   inherited=JSON.parse(output);
  }finally{clearTimeout(timer);}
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
 let child=null,exit=null,output='',errorOutput='';
 try{
  const argv=['-f',receipt.bindings.policy.path,node,SELF,'--child',receiptPath,String(address.port)];
  child=spawn('/usr/bin/sandbox-exec',argv,{cwd:PACKAGE,shell:false,detached:true,
   env:{PATH:'/usr/bin:/bin',LANG:'en_US.UTF-8'},stdio:['ignore','pipe','pipe']});
  child.stdout.on('data',chunk=>{output+=chunk.toString().slice(0,4096);});
  child.stderr.on('data',chunk=>{errorOutput+=chunk.toString().slice(0,4096);});
  const timer=setTimeout(()=>{if(child?.pid)process.kill(-child.pid,'SIGKILL');},10000);
  try{exit=await new Promise((done,reject)=>{child.once('error',reject);child.once('exit',(code,signal)=>done({code,signal}));});}
  finally{clearTimeout(timer);}
 }finally{
  await new Promise(done=>listener.close(done));
 }
 let childResult=null;
 try{childResult=JSON.parse(output);}catch{/* Invalid or missing child evidence is NO-GO. */}
 const passed=exit?.code===0&&!exit.signal&&accepted===0&&childResult?.passed===true
  &&childResult.inherited?.passed===true;
 const result={schema:'folego-h5-g0-build-only-r3-policy-proof-v1',
  status:passed?'POLICY_DENIAL_PASS':'NO_GO',listenerAddress:'127.0.0.1',
  listenerPort:address.port,acceptedConnections:accepted,childPid:child?.pid??null,
  childExit:exit,childResult,stderrSummary:errorOutput.slice(0,512),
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

main().catch(error=>{process.stderr.write(`${error.message}\n`);process.exitCode=1;});
