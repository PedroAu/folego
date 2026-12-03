// Finite paired diagnostic: original HTTP fixture versus one-hop Connection:close in an isolated helper copy.
import {readFile,writeFile,unlink} from 'node:fs/promises';
import {randomUUID,createHash} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {emptyState} from '../../src/core.ts';
const ROOT=fileURLToPath(new URL('../../',import.meta.url)),original=new URL('../../tests/helpers/saas-hosted-runtime.mjs',import.meta.url),source=await readFile(original,'utf8');
const clonePath=fileURLToPath(new URL(`./rpc-probe-clone-${randomUUID()}.mjs`,import.meta.url));
const cloned=source.replace("const PACKAGE=fileURLToPath(new URL('../../',import.meta.url));",`const PACKAGE=${JSON.stringify(ROOT)};`).replace("'./saas-hosted-v1-fixtures.mjs'",JSON.stringify(new URL('../../tests/helpers/saas-hosted-v1-fixtures.mjs',import.meta.url).href)).replace('const response=await app.fetch','headers.set(\'Connection\',\'close\');\n        const response=await app.fetch');
if(cloned===source)throw new Error('Diagnostic replacement failed');await writeFile(clonePath,cloned);
const policy=Object.fromEntries(['admission','health','auth','read','mutation','restore'].map(key=>[key,{limit:10000,windowMs:4000000000000}]));
try{for(const mode of ['original','connection-close-copy']){
 const {createHostedFixture}=await import(mode==='original'?original.href:pathToFileURL(clonePath).href),f=await createHostedFixture({port:5243,phase:'v1',flags:{read:true,write:true,shadow:true},policy,bank:'none'});
 try{
  let account;
  for(const who of ['A','B']){const {cookie}=f.issueSession(who),headers={cookie};const current=await(await fetch(f.info.origin+'/api/v1/account',{headers})).json();await(await fetch(f.info.origin+'/api/v1/finance/snapshot',{headers})).text();if(who==='A')account={...current,cookie};}
  const before=await f.observe(),state={...emptyState(),transactions:[{id:randomUUID(),description:'negative body',amountCents:1234,type:'income',date:'2026-10-20',category:'Renda',source:'manual'}]};
  const response=await fetch(f.info.origin+'/api/v1/finance/snapshot',{method:'PUT',headers:{cookie:account.cookie,Origin:f.info.origin,'Content-Type':'application/json'},body:JSON.stringify({expectedAccountId:account.accountId,baseRevision:0,mutationId:randomUUID(),snapshot:state,reason:'save'})}),body=await response.json();
  try{const after=await f.observe();process.stdout.write(JSON.stringify({mode,manifestHash:f.info.manifestHash,status:response.status,code:body.error?.code,observe:'PASS',beforeHash:before.financial.hash,afterHash:after.financial.hash,equal:after.financial.hash===before.financial.hash,retries:0})+'\n');}
  catch(error){process.stdout.write(JSON.stringify({mode,manifestHash:f.info.manifestHash,status:response.status,code:body.error?.code,observe:'FAIL',beforeHash:before.financial.hash,name:error.name,error:error.message,cause:error.cause?.code,retries:0})+'\n');}
 }finally{await f.close();}
}}finally{await unlink(clonePath);if(createHash('sha256').update(await readFile(original)).digest('hex')!==createHash('sha256').update(source).digest('hex'))throw new Error('Frozen helper changed during diagnostic');}
