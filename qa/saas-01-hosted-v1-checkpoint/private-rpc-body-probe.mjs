// Diagnostic only: paired copied-app Fetcher RPC requests; no product or harness modifications.
import {mkdtemp,cp,readFile,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {drizzle} from 'drizzle-orm/d1';
import {migrate} from 'drizzle-orm/d1/migrator';
import {emptyState} from '../../src/core.ts';
const ROOT=fileURLToPath(new URL('../../',import.meta.url));
async function modulePaths(root,dir=root,result=[]){for(const entry of await readdir(dir,{withFileTypes:true})){const path=join(dir,entry.name);if(entry.isDirectory())await modulePaths(root,path,result);else if(/\.(mjs|js)$/.test(entry.name))result.push(path);}return result;}
for(const mode of ['normal','connection-close']){
 const dir=await mkdtemp(join(tmpdir(),'folego-rpc-body-probe-'));let runtime;
 try{
  for(const name of ['server','client'])await cp(join(ROOT,'dist',name),join(dir,name),{recursive:true});await cp(join(ROOT,'drizzle'),join(dir,'drizzle'),{recursive:true});
  const config=JSON.parse(await readFile(join(dir,'server/wrangler.json'),'utf8')),names=await modulePaths(join(dir,'server'));names.sort((a,b)=>a===join(dir,'server',config.main)?-1:b===join(dir,'server',config.main)?1:a.localeCompare(b));
  const policy=Object.fromEntries(['admission','health','auth','read','mutation','restore'].map(key=>[key,{limit:10000,windowMs:4000000000000}]));
  runtime=new Miniflare(convertV4MiniflareOptions({host:'127.0.0.1',port:0,telemetry:{enabled:false},unsafeDevRegistryPath:join(dir,'registry'),resourcePersistencePath:join(dir,'state'),resourceTmpPath:join(dir,'runtime-tmp'),workers:[
   {name:'deny',modules:true,unsafeRegisterWorker:false,compatibilityDate:config.compatibility_date,script:'export default {fetch(){return new Response("Private diagnostic",{status:403})}}'},
   {name:'app',unsafeRegisterWorker:false,modulesRoot:join(dir,'server'),modules:names.map(path=>({type:'ESModule',path})),compatibilityDate:config.compatibility_date,compatibilityFlags:config.compatibility_flags,d1Databases:{DB:'qa-ephemeral'},bindings:{FOLEGO_SAAS_V2_READ_ENABLED:true,FOLEGO_SAAS_V2_WRITE_ENABLED:true,FOLEGO_SAAS_V2_SHADOW_WRITE_ENABLED:true,FOLEGO_SAAS_RATE_LIMITS:JSON.stringify(policy)},assets:{directory:join(dir,'client'),binding:'ASSETS',run_worker_first:true},outboundService:()=>new Response('deny',{status:403})},
  ]}));
  const app=await runtime.getWorker('app'),db=await runtime.getD1Database('DB','app');await migrate(drizzle(db),{migrationsFolder:join(dir,'drizzle')});
  const origin='http://127.0.0.1:5293',headers={'oai-authenticated-user-id':'local_seedy','oai-authenticated-user-email':'synthetic@example.invalid',Origin:origin,'Content-Type':'application/json'};
  const account=await(await app.fetch(new Request(origin+'/api/v1/account',{headers}))).json();await(await app.fetch(new Request(origin+'/api/v1/finance/snapshot',{headers}))).text();
  const before=await db.prepare('SELECT count(*) AS n FROM account_current').first();
  const body=JSON.stringify({expectedAccountId:account.accountId,baseRevision:0,mutationId:'11111111-1111-4111-8111-111111111111',snapshot:emptyState(),reason:'save'});
  const request=new Request(origin+'/api/v1/finance/snapshot',{method:'PUT',headers:{...headers,...(mode==='connection-close'?{Connection:'close'}:{})},body:Buffer.from(body)});
  const response=await app.fetch(request),data=await response.json();
  try{await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all();const after=await db.prepare('SELECT count(*) AS n FROM account_current').first();process.stdout.write(JSON.stringify({mode,status:response.status,code:data.error?.code,before:before.n,after:after.n,observe:'PASS',retries:0})+'\n');}
  catch(error){process.stdout.write(JSON.stringify({mode,status:response.status,code:data.error?.code,observe:'FAIL',name:error.name,error:error.message,cause:error.cause?.code,retries:0})+'\n');}
 }finally{if(runtime)await runtime.dispose();await rm(dir,{recursive:true,force:true});}
}
