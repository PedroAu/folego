import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {writeFileSync,readFileSync,existsSync} from 'node:fs';
import {resolve,sep} from 'node:path';
if(process.stdin.isTTY)execFileSync('stty',['-echo'],{stdio:['inherit','ignore','ignore']});
process.stdout.write('Ready for private Site verification JSON on stdin (input is hidden).\n');
let input='';
process.stdin.on('data',async chunk=>{
 input+=chunk;
 if(!input.includes('\n'))return;
 process.stdin.pause();
 try{
  const {url,token}=JSON.parse(input.trim());
  input='';
  const base=new URL(url);
  if(base.protocol!=='https:')throw new Error('HTTPS required');
  const headers=token?{'OAI-Sites-Authorization':`Bearer ${token}`} : {};
  async function get(path){const endpoint=new URL(path,base);if(endpoint.origin!==base.origin)throw new Error('Foreign-origin asset refused');return fetch(endpoint,{headers,redirect:'manual',signal:AbortSignal.timeout(20000)});}
  const root=await get('/');
  const checks=[{path:'/',status:root.status}];
  if(root.status!==200)throw new Error(`Site requires interactive login; HTTP ${root.status}`);
  const html=await root.text();
  if(!html.includes('id="app"')||!html.includes('apple-touch-icon'))throw new Error('Unexpected Site document');
  const assets=[...html.matchAll(/(?:src|href)="(\/assets\/[^"<>]+)"/g)].map(m=>m[1]);
  for(const path of ['/manifest.webmanifest','/icon-512.png','/sw.js',...assets]){const response=await get(path);const check={path,status:response.status};if(response.status!==200)throw new Error(`Missing asset ${path}`);const bytes=Buffer.from(await response.arrayBuffer());check.sha256=createHash('sha256').update(bytes).digest('hex');const local=resolve('published-site/dist',`.${path}`);const root=resolve('published-site/dist')+sep;if(!local.startsWith(root)||!existsSync(local))throw new Error('Unexpected published asset');check.matchesPackage=check.sha256===createHash('sha256').update(readFileSync(local)).digest('hex');if(!check.matchesPackage)throw new Error(`Asset mismatch ${path}`);checks.push(check);}
  const result={url:base.origin,verifiedAt:new Date().toISOString(),transport:'Sites owner service access; no browser-login or physical-iPhone claim',checks,indexSha256:createHash('sha256').update(html).digest('hex')};
  writeFileSync('qa/published-verification.json',JSON.stringify(result,null,2)+'\n');
  process.stdout.write(JSON.stringify(result)+'\n');
 }catch(e){process.stdout.write(JSON.stringify({error:e instanceof Error?e.message:'Verification failed'})+'\n');process.exitCode=1;}
 process.exit(process.exitCode??0);
});
