// Source-only candidate. No P2 execution or release copy has occurred.
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {createReadStream} from 'node:fs';
import {cp,lstat,readFile,readdir,realpath,stat,writeFile} from 'node:fs/promises';
import {isAbsolute,join,relative,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';

const PACKAGE='/Users/pedroaugusto/Documents/Pedro/PedroHub/apps/folego';
const GATE=join(PACKAGE,'qa/saas-01-hosted-h5-checkpoint/g0-build-only-20261202-02');
const EVIDENCE=join(GATE,'evidence');
const SELF=fileURLToPath(import.meta.url);
const HEX=/^[a-f0-9]{64}$/;
const fail=message=>{throw new Error(`BUILD_ONLY_R3_P2_REFUSED:${message}`);};
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const ROLE_PATHS={
 plan:join(PACKAGE,'qa/SAAS-01-AC10-H5-G0-BUILD-ONLY-GATE-PLAN-R4-2026-12-02.md'),
 planQa:join(PACKAGE,'qa/SAAS-01-AC10-H5-G0-BUILD-ONLY-GATE-PLAN-R4-QA-REVIEW-2026-12-02.md'),
 source:join(EVIDENCE,'build-source-before-r3.json'),
 dependencies:join(EVIDENCE,'dependency-files-before-r2.json'),
 preimages:join(EVIDENCE,'generated-before.json'),
 profile:join(EVIDENCE,'execution-profile-freeze.json'),
 environment:join(EVIDENCE,'environment.json'),
 policy:join(EVIDENCE,'no-network-candidate.sb'),
 supervisor:join(GATE,'guard/build-only-supervisor-r4-candidate.mjs'),
 p2Executor:SELF,
 sourceGenerator:join(EVIDENCE,'inventory-build-inputs-r3.py'),
 dependencyGenerator:join(EVIDENCE,'inventory-dependencies.py'),
 // Exact R4 attestations and invocation-specific result names remain open.
 bindingR4:null,policyProof:null,policyProofQa:null,p0Qa:null,buildResult:null,
};

function allowedPath(path){
 if(!isAbsolute(path))fail('nonabsolute path');
 const normalized=resolve(path);
 if(!normalized.startsWith(PACKAGE+sep)||/(worker-sink|attempt5|attempt-5|gate-b)/i.test(normalized))
  fail('forbidden path');
 return normalized;
}

async function boundFile(role,binding){
 if(!binding||typeof binding.path!=='string'||!HEX.test(binding.sha256??''))fail('binding missing');
 if(!ROLE_PATHS[role]||binding.path!==ROLE_PATHS[role])fail(`R4 role path unresolved: ${role}`);
 const path=allowedPath(binding.path),meta=await lstat(path);
 if(!meta.isFile()||meta.isSymbolicLink()||sha(await readFile(path))!==binding.sha256)
  fail('binding changed');
 return path;
}

async function boundPython(binding){
 const expected='/Library/Frameworks/Python.framework/Versions/3.14/bin/python3.14';
 if(!binding||binding.path!==expected||!HEX.test(binding.sha256??''))fail('Python binding missing');
 const meta=await lstat(expected);
 if(!meta.isFile()||meta.isSymbolicLink()||(await fileSha(expected))!==binding.sha256)
  fail('Python bytes changed');
 return expected;
}

async function fileSha(path){
 const hash=createHash('sha256');
 for await(const chunk of createReadStream(path))hash.update(chunk);
 return hash.digest('hex');
}

async function inventory(directory){
 const root=allowedPath(directory),items=[];
 const rootMeta=await lstat(root);
 if(!rootMeta.isDirectory()||rootMeta.isSymbolicLink())fail('release root is not a real directory');
 async function walk(path){
  for(const entry of (await readdir(path,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))){
   const child=join(path,entry.name);
   if(entry.isSymbolicLink())fail('symlink in release');
   if(entry.isDirectory()){await walk(child);continue;}
   if(!entry.isFile())fail('special entry in release');
   const info=await stat(child);
   items.push({path:relative(root,child).split(sep).join('/'),type:'file',size:info.size,
    mode:(info.mode&0o777).toString(8),sha256:await fileSha(child)});
  }
 }
 await walk(root);
 if(items.length===0)fail('empty release inventory');
 items.sort((a,b)=>a.path.localeCompare(b.path));
 return {items,canonicalItemsSha256:sha(Buffer.from(JSON.stringify(items)))};
}

async function declaredReleaseHashes(release){
 const sw=release.items.find(item=>item.path==='client/sw.js');
 if(!sw)fail('release service worker missing');
 const swText=await readFile(join(GATE,'release/client/sw.js'),'utf8');
 const matches=[...swText.matchAll(/^const HASHES=(\{[^\r\n]*\});$/gm)];
 if(matches.length!==1)fail('service worker HASHES declaration is not unique');
 let hashes;
 try{hashes=JSON.parse(matches[0][1]);}catch{fail('service worker HASHES is not JSON');}
 if(!hashes||Array.isArray(hashes)||typeof hashes!=='object')fail('invalid SW HASHES object');
 const keys=Object.keys(hashes);
 if(keys.length===0||!keys.every(key=>key==='/'||/^\/(?:assets\/)?[A-Za-z0-9._\/-]+$/.test(key))
  ||!Object.values(hashes).every(value=>typeof value==='string'&&HEX.test(value)))
  fail('invalid SW HASHES entries');
 const expectedRootSha256=hashes['/'];
 if(!HEX.test(expectedRootSha256??''))fail('SW root declaration missing');
 const assets=keys.filter(key=>key.startsWith('/assets/')&&key.endsWith('.js'));
 if(assets.length===0)fail('SW JS asset declaration missing');
 for(const path of assets){
  if(path.split('/').some(part=>part==='..'||part==='.')||path.includes('\\'))fail('invalid SW asset path');
  const literal=release.items.find(item=>item.path===`client${path}`);
  if(!literal||literal.sha256!==hashes[path])fail('SW asset differs from literal release file');
 }
 const expectedAssetPath=assets[0];
 const html=await readFile(join(PACKAGE,'.browser-dist/index.html'));
 const shell=await readFile(join(PACKAGE,'app/shell.ts'),'utf8');
 const prefix='// Generated from the preserved Fôlego browser application.\nexport default ';
 if(!shell.startsWith(prefix)||!shell.endsWith(';\n'))fail('generated shell format changed');
 let shellHtml;
 try{shellHtml=JSON.parse(shell.slice(prefix.length,-2));}catch{fail('generated shell is not JSON string');}
 if(typeof shellHtml!=='string'||sha(Buffer.from(shellHtml))!==sha(html)
  ||sha(html)!==expectedRootSha256)fail('SW root differs from generated HTML and shell');
 return {serviceWorkerSha256:sw.sha256,expectedRootSha256,expectedAssetPath,
  expectedAssetSha256:hashes[expectedAssetPath],generatedHtmlSha256:sha(html),
  generatedShellSha256:sha(Buffer.from(shell)),observedRootHttpSha256:null,
  rootHttpState:'PENDING_AUTHORIZED_H5_PREFLIGHT'};
}

async function runGenerator(python,script,phase,deadline){
 const remaining=deadline-Date.now();
 if(remaining<=0)fail('P2 deadline elapsed');
 const child=spawn(python,[script,phase],{cwd:PACKAGE,shell:false,
  env:{PATH:'/usr/bin:/bin',LANG:'en_US.UTF-8'},stdio:['ignore','pipe','pipe']});
 let stdout='',stderr='';
 child.stdout.on('data',chunk=>{stdout+=chunk.toString().slice(0,4096);});
 child.stderr.on('data',chunk=>{stderr+=chunk.toString().slice(0,4096);});
 const timer=setTimeout(()=>child.kill('SIGKILL'),remaining);
 try{
  const exit=await new Promise((done,reject)=>{child.once('error',reject);child.once('exit',(code,signal)=>done({code,signal}));});
  if(exit.code!==0||exit.signal)fail(`inventory ${phase} failed: ${stderr.slice(0,160)}`);
  return {exitCode:exit.code,stdout:stdout.slice(0,512)};
 }finally{clearTimeout(timer);}
}

async function main(){
 // The R4 receipt/QA binding and root-response contract are pending review.
 // A successor source must replace this guard only after those are exact.
 fail('R4_AUTHORIZATION_AND_ROOT_CONTRACT_NOT_FROZEN');
 if(process.argv.length!==3)fail('one receipt path required');
 const receiptPath=allowedPath(process.argv[2]);
 if(!receiptPath.startsWith(EVIDENCE+sep))fail('receipt outside evidence');
 const receiptMeta=await lstat(receiptPath);
 if(!receiptMeta.isFile()||receiptMeta.isSymbolicLink())fail('receipt is not regular');
 const receipt=JSON.parse(await readFile(receiptPath,'utf8'));
 if(receipt.schema!=='folego-h5-g0-build-only-r3-owner-receipt-v1'
  ||receipt.status!=='GO_BUILD_ONLY_PREP_AND_OWNER_AUTHORIZED'
  ||typeof receipt.ownerDecisionText!=='string'
  ||!receipt.ownerDecisionText.startsWith('H5-G0-BUILD-ONLY-R3-AUTORIZAR')
  ||receipt.ownerDecisionText.includes('<')
  ||sha(Buffer.from(receipt.ownerDecisionText))!==receipt.ownerDecisionSha256
  ||receipt.cwd!==PACKAGE||receipt.destination!==GATE||receipt.zeroRetry!==true)
  fail('receipt scope incomplete');
 const required=['plan','planQa','bindingR4','source','dependencies','preimages','profile',
  'environment','policy','policyProof','policyProofQa','p0Qa','supervisor','p2Executor',
  'sourceGenerator','dependencyGenerator','buildResult'];
 for(const key of required)await boundFile(key,receipt.bindings?.[key]);
 await boundPython(receipt.bindings?.python);
 if(resolve(receipt.bindings.p2Executor.path)!==SELF)fail('P2 source not bound');
 if(resolve(receipt.bindings.source.path)!==join(EVIDENCE,'build-source-before-r3.json'))
  fail('wrong source manifest');
 if(resolve(receipt.bindings.dependencies.path)!==join(EVIDENCE,'dependency-files-before-r2.json'))
  fail('wrong dependency manifest');
 const build=JSON.parse(await readFile(receipt.bindings.buildResult.path,'utf8'));
 if(build.status!=='BUILD_COMMAND_EXIT_ZERO_ONLY'||build.exitCode!==0||build.reason
  ||build.lockRetained||build.survivors?.length)fail('build command did not pass');
 const qa=await readFile(receipt.bindings.p0Qa.path,'utf8');
 if(!qa.includes('GO_BUILD_ONLY_PREP'))fail('P0 QA missing');
 const proof=JSON.parse(await readFile(receipt.bindings.policyProof.path,'utf8'));
 if(proof.status!=='POLICY_DENIAL_PASS')fail('policy proof missing');
 const before=JSON.parse(await readFile(receipt.bindings.source.path,'utf8'));
 const depBefore=JSON.parse(await readFile(receipt.bindings.dependencies.path,'utf8'));
 if(before.schema!=='folego-h5-g0-build-only-r3-source-r3'
  ||depBefore.schema!=='folego-h5-g0-build-only-r3-dependency-files-r2')
  fail('unexpected manifest schema');
 if(before.generatorSha256!==receipt.bindings.sourceGenerator.sha256
  ||depBefore.generatorSha256!==receipt.bindings.dependencyGenerator.sha256)
  fail('inventory generator drift');
 const deadline=Date.now()+120000;
 const sourceAfter=join(EVIDENCE,'build-source-after-r3.json');
 const dependencyAfter=join(EVIDENCE,'dependency-files-after-r2.json');
 const distAfter=join(EVIDENCE,'dist-after.json');
 const releaseFiles=join(EVIDENCE,'release-files.json');
 for(const path of [sourceAfter,dependencyAfter,distAfter,releaseFiles,join(GATE,'release')]){
  try{await lstat(path);fail('P2 output already exists');}catch(error){if(error.code!=='ENOENT')throw error;}
 }
 const sourceRun=await runGenerator(receipt.bindings.python.path,receipt.bindings.sourceGenerator.path,'after',deadline);
 const depRun=await runGenerator(receipt.bindings.python.path,receipt.bindings.dependencyGenerator.path,'after',deadline);
 const after=JSON.parse(await readFile(sourceAfter,'utf8'));
 const depAfter=JSON.parse(await readFile(dependencyAfter,'utf8'));
 if(after.generatorSha256!==before.generatorSha256
  ||after.canonicalItemsSha256!==before.canonicalItemsSha256
  ||after.itemCount!==before.itemCount
  ||depAfter.generatorSha256!==depBefore.generatorSha256
  ||depAfter.canonicalItemsSha256!==depBefore.canonicalItemsSha256
  ||depAfter.regularFileCount!==depBefore.regularFileCount
  ||depAfter.symlinkCount!==depBefore.symlinkCount)
  fail('source or dependency drift');
 if(Date.now()>deadline)fail('P2 deadline elapsed');
 const dist=await inventory(join(PACKAGE,'dist'));
 await writeFile(distAfter,JSON.stringify(dist,null,2)+'\n',{flag:'wx',mode:0o600});
 if(Date.now()>deadline)fail('P2 deadline elapsed');
 await cp(join(PACKAGE,'dist'),join(GATE,'release'),
  {recursive:true,dereference:false,errorOnExist:true,force:false,preserveTimestamps:true});
 const release=await inventory(join(GATE,'release'));
 await writeFile(releaseFiles,JSON.stringify(release,null,2)+'\n',{flag:'wx',mode:0o600});
 if(Date.now()>deadline||release.canonicalItemsSha256!==dist.canonicalItemsSha256)
  fail('release copy mismatch or deadline');
 const declared=await declaredReleaseHashes(release);
 const lineage={schema:'folego-h5-g0-build-only-r3-lineage-candidate-v1',
  sourceBeforeSha256:receipt.bindings.source.sha256,sourceAfterSha256:await fileSha(sourceAfter),
  dependencyBeforeSha256:receipt.bindings.dependencies.sha256,
  dependencyAfterSha256:await fileSha(dependencyAfter),
  sourceRun,depRun,distAfterSha256:await fileSha(distAfter),
  releaseFilesSha256:await fileSha(releaseFiles),releaseCanonicalSha256:release.canonicalItemsSha256,
  ...declared,buildResultSha256:receipt.bindings.buildResult.sha256,
  status:'P2_CANDIDATE_QA_REQUIRED'};
 await writeFile(join(EVIDENCE,'build-lineage.json'),JSON.stringify(lineage,null,2)+'\n',
  {flag:'wx',mode:0o600});
 if(lineage.observedRootHttpSha256!==null)fail('HTTP root observation is forbidden in P2');
}

main().catch(async error=>{
 const message=String(error?.message??error).slice(0,500);
 try{
  const meta=await lstat(EVIDENCE);
  if(meta.isDirectory()&&!meta.isSymbolicLink()&&(await realpath(EVIDENCE))===EVIDENCE
   &&meta.uid===process.getuid()&&(meta.mode&0o077)===0)
   await writeFile(join(EVIDENCE,'p2-rejection-r4-candidate.json'),
    JSON.stringify({schema:'folego-h5-g0-build-only-r4-p2-rejection-candidate-v1',
     status:'NO_GO',atUtc:new Date().toISOString(),reason:message},null,2)+'\n',
    {flag:'wx',mode:0o600});
 }catch{/* Preserve original refusal. */}
 process.stderr.write(`${message}\n`);process.exitCode=1;
});
