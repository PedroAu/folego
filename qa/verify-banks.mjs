import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve,sep} from 'node:path';
if(process.stdin.isTTY)execFileSync('stty',['-echo'],{stdio:['inherit','ignore','ignore']});
process.stdout.write('Ready for bank Site verification JSON on stdin (input is hidden).\n');
let input='';
process.stdin.on('data',async chunk=>{
 input+=chunk;if(!input.includes('\n'))return;process.stdin.pause();
 try{
  const {url,token}=JSON.parse(input.trim());input='';
  const base=new URL(url);if(base.protocol!=='https:')throw new Error('HTTPS required');
  const headers=token?{'OAI-Sites-Authorization':`Bearer ${token}`} : {};
  async function get(path,options={}){const target=new URL(path,base);if(target.origin!==base.origin)throw new Error('Foreign origin refused');return fetch(target,{headers,...options,redirect:'manual',signal:AbortSignal.timeout(20_000)});}
  const root=await get('/');if(root.status!==200)throw new Error(`Site HTTP ${root.status}`);
  const html=await root.text();if(!html.includes('id="app"'))throw new Error('Unexpected Site document');
  const checks=[{path:'/',status:200}];
  const assets=[...html.matchAll(/(?:src|href)="(\/assets\/[^"<>]+)"/g)].map(m=>m[1]);
  if(!assets.some(p=>p.endsWith('.js')))throw new Error('Missing browser bundle');
  for(const path of ['/manifest.webmanifest','/icon-512.png','/sw.js',...assets]){
   const r=await get(path);if(r.status!==200)throw new Error(`Missing asset ${path}`);
   const bytes=Buffer.from(await r.arrayBuffer()),sha256=createHash('sha256').update(bytes).digest('hex');
   const directory=resolve('published-site/dist/client'),local=resolve(directory,`.${path}`);
   if(!local.startsWith(directory+sep)||!existsSync(local)||createHash('sha256').update(readFileSync(local)).digest('hex')!==sha256)throw new Error(`Asset mismatch ${path}`);
   checks.push({path,status:r.status,sha256,matchesPackage:true});
  }
  const health=await get('/api/cloud/health');const readiness=await health.json();
  if(health.status!==200||readiness.ready!==true||readiness.storage!=='d1'||readiness.tables!==3)throw new Error('Hosted D1 not ready');
  checks.push({path:'/api/cloud/health',status:health.status,readiness});
  for(const path of ['/api/cloud/snapshot','/api/cloud/history','/api/bank/status']){const r=await get(path);if(r.status!==401)throw new Error(`Service access unexpectedly has visitor identity: ${r.status}`);checks.push({path,status:r.status,serviceHasNoUserIdentity:true});}
  for(const [path,method] of [['/api/cloud/snapshot','PUT'],['/api/cloud/restore','POST'],['/api/bank/sync','POST']]){
   const r=await get(path,{method,headers:{...headers,'Content-Type':'application/json','X-Finance-App':'1'},body:'{}'});if(r.status!==401)throw new Error(`Anonymous mutation unexpectedly accepted: ${r.status}`);checks.push({path,method,status:r.status,noMutation:true});
  }
  const anonymous=await get('/',{headers:{'oai-authenticated-user-id':'forged-qa-user','oai-authenticated-user-email':'forged@sites.test'}});
  if(anonymous.status===200)throw new Error('Private Site allowed anonymous forged headers');
  checks.push({path:'/',status:anonymous.status,anonymousForgedHeadersDenied:true});
  const result={url:base.origin,verifiedAt:new Date().toISOString(),transport:'Owner service access; no visitor identity or financial mutations',checks,physicalIphoneVerified:false,authenticatedRemoteWriteVerified:false,realBankConnectionVerified:false};
  writeFileSync('qa/banks-published-verification.json',JSON.stringify(result,null,2)+'\n');process.stdout.write(JSON.stringify(result)+'\n');
 }catch(error){process.stdout.write(JSON.stringify({error:error instanceof Error?error.message:'Verification failed'})+'\n');process.exitCode=1;}
 process.exit(process.exitCode??0);
});
