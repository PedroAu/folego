// Fixed diagnostic matrix: 4 body cases x 2 framing variants x 3 fresh samples; no retries, sleeps or product changes.
import assert from 'node:assert/strict';
import {readFile,writeFile,unlink} from 'node:fs/promises';
import {randomUUID,createHash} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {emptyState} from '../../src/core.ts';
const ROOT=fileURLToPath(new URL('../../',import.meta.url)),original=new URL('../../tests/helpers/saas-hosted-runtime.mjs',import.meta.url),source=await readFile(original,'utf8'),clones=[];
const sha=value=>createHash('sha256').update(value).digest('hex');
for(const measured of [false,true]){
 const path=fileURLToPath(new URL(`./rpc-length-clone-${randomUUID()}.mjs`,import.meta.url));
 let text=source.replace("const PACKAGE=fileURLToPath(new URL('../../',import.meta.url));",`const PACKAGE=${JSON.stringify(ROOT)};`).replace("'./saas-hosted-v1-fixtures.mjs'",JSON.stringify(new URL('../../tests/helpers/saas-hosted-v1-fixtures.mjs',import.meta.url).href));
 const old="const response=await app.fetch(new Request(url,{method:req.method,headers,...(!['GET','HEAD'].includes(req.method)?{body:Buffer.concat(body)}:{})}));";
 const replacement=`const rpcBody=Buffer.concat(body);${measured?"if(!['GET','HEAD'].includes(req.method))headers.set('Content-Length',String(rpcBody.byteLength));":''}counters.rpcBodyProof={bytes:rpcBody.byteLength,hash:hash(rpcBody),framing:${JSON.stringify(measured?'measured':'unspecified')}};const response=await app.fetch(url,{method:req.method,headers,redirect:'manual',...(!['GET','HEAD'].includes(req.method)?{body:rpcBody}:{})});`;
 if(!text.includes(old))throw new Error('Diagnostic source replacement failed');text=text.replace(old,replacement).replace('return {info,env:','return {getRpcProbeProof:()=>counters.rpcBodyProof,info,env:');await writeFile(path,text);clones.push({path,measured});
}
const policy=Object.fromEntries(['admission','health','auth','read','mutation','restore'].map(key=>[key,{limit:10000,windowMs:4000000000000}]));
async function http(runtime,path,{cookie,method='GET',raw,omit=[],origin}={}){const headers=new Headers();if(cookie)headers.set('Cookie',cookie);if(!['GET','HEAD'].includes(method)){headers.set('Origin',origin??runtime.info.origin);headers.set('Content-Type','application/json');headers.set('X-Finance-App','1');}for(const name of omit)headers.delete(name);return fetch(runtime.info.origin+path,{method,headers,...(['GET','HEAD'].includes(method)?{}:{body:raw}),redirect:'manual'});}
async function ok(response){assert.equal(response.status,200,await response.clone().text());return response.json();}
try{for(const caseId of ['missing-csrf','local-origin','parsed-invalid-fields','over-1MiB'])for(const clone of clones)for(let sample=1;sample<=3;sample++){
 const {createHostedFixture}=await import(pathToFileURL(clone.path).href),runtime=await createHostedFixture({port:5243,phase:'v1',flags:{read:true,write:true,shadow:true},policy,bank:'none'});
 try{
  let a;for(const who of ['A','B']){const session=runtime.issueSession(who),account=await ok(await http(runtime,'/api/v1/account',{cookie:session.cookie})),current=await ok(await http(runtime,'/api/v1/finance/snapshot',{cookie:session.cookie}));assert.deepEqual(current,{accountId:account.accountId,revision:0,snapshot:null,updatedAt:null});if(who==='A')a={...session,...account};}
  const state={...emptyState(),transactions:[{id:randomUUID(),description:'Synthetic negative body',amountCents:1234,type:'income',date:'2026-10-20',category:'QA',source:'manual'}]},body={expectedAccountId:a.accountId,baseRevision:0,mutationId:randomUUID(),snapshot:state,reason:'save',...(caseId==='parsed-invalid-fields'?{protocol:'legacy'}:{}),...(caseId==='over-1MiB'?{padding:'x'.repeat(1024*1024)}:{})},raw=JSON.stringify(body),before=await runtime.observe();
  const response=await http(runtime,'/api/v1/finance/snapshot',{cookie:a.cookie,method:'PUT',raw,omit:caseId==='missing-csrf'?['X-Finance-App']:[],origin:caseId==='local-origin'?'http://127.0.0.1:5245':undefined});const responseText=await response.clone().text(),rejected=await response.json();
  const base={caseId,framing:clone.measured?'measured':'unspecified',sample,manifestHash:runtime.info.manifestHash,status:response.status,code:rejected.error?.code,inputBytes:Buffer.byteLength(raw),inputHash:sha(raw),rpc:runtime.getRpcProbeProof(),responseBytes:Buffer.byteLength(responseText),headers:{cacheControl:response.headers.get('cache-control'),vary:response.headers.get('vary'),nosniff:response.headers.get('x-content-type-options')},retries:0};
  assert.equal(base.rpc.bytes,base.inputBytes);assert.equal(base.rpc.hash,base.inputHash);
  try{const after=await runtime.observe();process.stdout.write(JSON.stringify({...base,observe:'PASS',beforeHash:before.financial.hash,afterHash:after.financial.hash,equal:after.financial.hash===before.financial.hash})+'\n');}
  catch(error){process.stdout.write(JSON.stringify({...base,observe:'FAIL',name:error.name,error:error.message,cause:error.cause?.code})+'\n');}
 }catch(error){process.stdout.write(JSON.stringify({caseId,framing:clone.measured?'measured':'unspecified',sample,stage:'setup-or-rejection',error:error.message,cause:error.cause?.code,retries:0})+'\n');}finally{await runtime.close();}
}}finally{for(const clone of clones)await unlink(clone.path);if(sha(await readFile(original))!==sha(source))throw new Error('Frozen helper changed during diagnostic');}
