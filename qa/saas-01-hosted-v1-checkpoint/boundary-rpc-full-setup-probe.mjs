// Six predeclared diagnostic samples, never approval retries: two transport variants, three fresh fixtures each.
import assert from 'node:assert/strict';
import {readFile,writeFile,unlink} from 'node:fs/promises';
import {randomUUID,createHash} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {emptyState} from '../../src/core.ts';
const ROOT=fileURLToPath(new URL('../../',import.meta.url)),original=new URL('../../tests/helpers/saas-hosted-runtime.mjs',import.meta.url),source=await readFile(original,'utf8');
const clonePath=fileURLToPath(new URL(`./rpc-full-setup-clone-${randomUUID()}.mjs`,import.meta.url));
const cloned=source.replace("const PACKAGE=fileURLToPath(new URL('../../',import.meta.url));",`const PACKAGE=${JSON.stringify(ROOT)};`).replace("'./saas-hosted-v1-fixtures.mjs'",JSON.stringify(new URL('../../tests/helpers/saas-hosted-v1-fixtures.mjs',import.meta.url).href)).replace("        headers.set('Connection','close');\n",'');
if(cloned===source||cloned.includes("headers.set('Connection','close')"))throw new Error('Diagnostic replacement failed');await writeFile(clonePath,cloned);
const policy=Object.fromEntries(['admission','health','auth','read','mutation','restore'].map(key=>[key,{limit:10000,windowMs:4000000000000}]));
async function http(runtime,path,{cookie,method='GET',body,omit=[]}={}){const headers=new Headers();if(cookie)headers.set('Cookie',cookie);if(!['GET','HEAD'].includes(method)){headers.set('Origin',runtime.info.origin);headers.set('Content-Type','application/json');headers.set('X-Finance-App','1');}for(const name of omit)headers.delete(name);return fetch(runtime.info.origin+path,{method,headers,...(['GET','HEAD'].includes(method)?{}:{body:JSON.stringify(body)}),redirect:'manual'});}
async function ok(response){assert.equal(response.status,200,await response.clone().text());return response.json();}
try{for(const mode of ['normal-copy','connection-close-current'])for(let sample=1;sample<=3;sample++){
 const {createHostedFixture}=await import(mode==='normal-copy'?pathToFileURL(clonePath).href:original.href),runtime=await createHostedFixture({port:5243,phase:'v1',flags:{read:true,write:true,shadow:true},policy,bank:'none'});
 try{
  let a;for(const who of ['A','B']){const session=runtime.issueSession(who),account=await ok(await http(runtime,'/api/v1/account',{cookie:session.cookie})),current=await ok(await http(runtime,'/api/v1/finance/snapshot',{cookie:session.cookie}));assert.deepEqual(current,{accountId:account.accountId,revision:0,snapshot:null,updatedAt:null});if(who==='A')a={...session,...account};}
  const state={...emptyState(),transactions:[{id:randomUUID(),description:'Synthetic negative body',amountCents:1234,type:'income',date:'2026-10-20',category:'QA',source:'manual'}]},body={expectedAccountId:a.accountId,baseRevision:0,mutationId:randomUUID(),snapshot:state,reason:'save'},before=await runtime.observe();
  const response=await http(runtime,'/api/v1/finance/snapshot',{cookie:a.cookie,method:'PUT',body,omit:['X-Finance-App']});assert.equal(response.status,403,await response.clone().text());const rejected=await response.json();assert.equal(rejected.error.code,'CSRF_INVALID');
  try{const after=await runtime.observe();process.stdout.write(JSON.stringify({mode,sample,manifestHash:runtime.info.manifestHash,status:response.status,code:rejected.error.code,observe:'PASS',beforeHash:before.financial.hash,afterHash:after.financial.hash,equal:after.financial.hash===before.financial.hash,retries:0})+'\n');}
  catch(error){process.stdout.write(JSON.stringify({mode,sample,manifestHash:runtime.info.manifestHash,status:response.status,code:rejected.error.code,observe:'FAIL',beforeHash:before.financial.hash,name:error.name,error:error.message,cause:error.cause?.code,retries:0})+'\n');}
 }catch(error){process.stdout.write(JSON.stringify({mode,sample,stage:'setup-or-rejection',error:error.message,cause:error.cause?.code,retries:0})+'\n');}finally{await runtime.close();}
}}finally{await unlink(clonePath);if(createHash('sha256').update(await readFile(original)).digest('hex')!==createHash('sha256').update(source).digest('hex'))throw new Error('Frozen helper changed during diagnostic');}
