// Supported transport candidate only. 4 cases x 3 fresh fixtures; no retries/sleeps/product modifications.
import assert from 'node:assert/strict';
import {readFile,writeFile,unlink} from 'node:fs/promises';
import {randomUUID,createHash} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {emptyState} from '../../src/core.ts';
const ROOT=fileURLToPath(new URL('../../',import.meta.url)),original=new URL('../../tests/helpers/saas-hosted-runtime.mjs',import.meta.url),source=await readFile(original,'utf8');
const clonePath=fileURLToPath(new URL(`./private-gateway-clone-${randomUUID()}.mjs`,import.meta.url));
const HEADER='x-folego-qa-gateway';
const gateScript='export default {fetch(request,env){if(request.headers.get("x-folego-qa-gateway")!==env.QA_GATEWAY_TOKEN)return new Response("Private QA runtime",{status:403});const headers=new Headers(request.headers);headers.delete("x-folego-qa-gateway");return env.APP.fetch(new Request(request,{headers}));}}';
let text=source.replace("const PACKAGE=fileURLToPath(new URL('../../',import.meta.url));",`const PACKAGE=${JSON.stringify(ROOT)};`).replace("'./saas-hosted-v1-fixtures.mjs'",JSON.stringify(new URL('../../tests/helpers/saas-hosted-v1-fixtures.mjs',import.meta.url).href));
text=text.replace("const runId=randomUUID(),origin=", "const gatewayToken=randomBytes(32).toString('hex');\n  const runId=randomUUID(),origin=");
text=text.replace("{name:'qa-ingress-denied',unsafeRegisterWorker:false,modules:true,script:'export default {fetch(){return new Response(\"Private QA runtime\",{status:403})}}',compatibilityDate:config.compatibility_date}",`{name:'qa-ingress-denied',unsafeRegisterWorker:false,modules:true,script:${JSON.stringify(gateScript)},compatibilityDate:config.compatibility_date,bindings:{QA_GATEWAY_TOKEN:gatewayToken},serviceBindings:{APP:'qa-app'},outboundService:denyOutbound}`);
text=text.replace("if(key.startsWith('oai-authenticated-user-')",`if(key==='${HEADER}'||key.startsWith('oai-authenticated-user-')`);
text=text.replace("        // Close the local Fetcher RPC connection after unread-body rejection; this makes no claim about production keepalive.\n        headers.set('Connection','close');\n",'');
const old="const response=await app.fetch(new Request(url,{method:req.method,headers,...(!['GET','HEAD'].includes(req.method)?{body:Buffer.concat(body)}:{})}));";
if(!text.includes(old))throw new Error('Gateway diagnostic source replacement failed');
text=text.replace(old,`headers.set('${HEADER}',gatewayToken);const response=await runtime.dispatchFetch(url,{method:req.method,headers,redirect:'manual',...(!['GET','HEAD'].includes(req.method)?{body:Buffer.concat(body)}:{})});`);
text=text.replace("binding:'ASSETS',run_worker_first:true","binding:'ASSETS',run_worker_first:true,routerConfig:{has_user_worker:true}");
text=text.replace('let runtime,app,db,','let runtime,db,').replaceAll("app=await runtime.getWorker('qa-app');",'');
text=text.replace('internalIngress:async headers=>',"internalRawIngress:async headers=>{const response=await fetch(new URL('/',await runtime.ready),{headers,redirect:'manual'});return {status:response.status,body:await response.text()};},internalIngress:async headers=>");
await writeFile(clonePath,text);
const policy=Object.fromEntries(['admission','health','auth','read','mutation','restore'].map(key=>[key,{limit:10000,windowMs:4000000000000}]));
async function http(runtime,path,{cookie,method='GET',raw,omit=[],origin}={}){const headers=new Headers();if(cookie)headers.set('Cookie',cookie);if(!['GET','HEAD'].includes(method)){headers.set('Origin',origin??runtime.info.origin);headers.set('Content-Type','application/json');headers.set('X-Finance-App','1');}for(const name of omit)headers.delete(name);return fetch(runtime.info.origin+path,{method,headers,...(['GET','HEAD'].includes(method)?{}:{body:raw}),redirect:'manual'});}
async function ok(response){assert.equal(response.status,200,await response.clone().text());return response.json();}
try {
 const {createHostedFixture}=await import(pathToFileURL(clonePath).href),runtime=await createHostedFixture({port:5243,phase:'v1',flags:{read:true,write:true,shadow:true},policy,bank:'none'});
 try {for(const variant of [{name:'no-token',headers:{}},{name:'route-override',headers:{'MF-Route-Override':'qa-app','oai-authenticated-user-id':'victim'}},{name:'original-url',headers:{'MF-Original-URL':'http://127.0.0.1:5243/api/v1/account','oai-authenticated-user-id':'victim'}}]){const result=await runtime.internalRawIngress(variant.headers);process.stdout.write(JSON.stringify({transport:'raw-plain-fetch/runtime-ready/no-MF-secret',variant:variant.name,status:result.status,privateDenied:result.body==='Private QA runtime',bodyBytes:Buffer.byteLength(result.body),bodyHash:createHash('sha256').update(result.body).digest('hex'),manifestHash:runtime.info.manifestHash,retries:0})+'\n');}}
 finally{await runtime.close();}
} finally {await unlink(clonePath);if(createHash('sha256').update(await readFile(original)).digest('hex')!==createHash('sha256').update(source).digest('hex'))throw new Error('Frozen helper changed during diagnostic');}
