// Focused diagnostic only: current frozen helper, no production/helper/test edits.
// Run with a clean environment; records no cookies, subjects, account IDs or body contents.
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFile,writeFile,unlink,access} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
const packageUrl=new URL('../../../',import.meta.url);
const original=new URL('tests/helpers/saas-hosted-runtime.mjs',packageUrl);
const source=await readFile(original,'utf8');
const sha=value=>createHash('sha256').update(value).digest('hex');
const expected='79c1fa57f39aeb126c712dd4b8b55c8f82d7b4e4cc38dcef6158d1f27ec70cf9';
assert.equal(sha(source),expected,'Unexpected current helper; do not silently review another version');
const cloneUrl=new URL(`./temporary-helper-${randomUUID()}.mjs`,import.meta.url);
const replaceOnce=(text,from,to)=>{assert.equal(text.split(from).length,2,'Unique diagnostic insertion required');return text.replace(from,to);};
let clone=replaceOnce(source,"const PACKAGE=fileURLToPath(new URL('../../',import.meta.url));",`const PACKAGE=${JSON.stringify(fileURLToPath(packageUrl))};`);
clone=replaceOnce(clone,"'./saas-hosted-v1-fixtures.mjs'",JSON.stringify(new URL('tests/helpers/saas-hosted-v1-fixtures.mjs',packageUrl).href));
clone=replaceOnce(clone,'      internalIngress:async headers=>','      rawReady:async()=>await runtime.ready,\n      internalIngress:async headers=>');
await writeFile(cloneUrl,clone);
const output=[];
const record=value=>{output.push(value);process.stdout.write(JSON.stringify(value)+'\n');};
let fixture;
const safeObservation=state=>({tables:state.tables,financialHash:state.financial.hash,authorityHash:state.authority.hash,quotas:{count:state.quotas.length,hits:state.quotas.reduce((n,row)=>n+row.hits,0)},counters:state.counters});
async function summarize(response){const bytes=Buffer.from(await response.arrayBuffer());let body;try{body=JSON.parse(bytes.toString());}catch{}return {status:response.status,code:body?.error?.code??null,bodyBytes:bytes.length,bodyHash:sha(bytes),contentType:response.headers.get('content-type'),privateDenied:bytes.toString()==='Private QA runtime',hasAccountId:typeof body?.accountId==='string',hasSnapshot:Object.hasOwn(body??{},'snapshot')};}
try {
 const {createHostedFixture}=await import(pathToFileURL(fileURLToPath(cloneUrl)).href);
 const policy=Object.fromEntries(['admission','health','auth','read','mutation','restore'].map(key=>[key,{limit:10000,windowMs:4000000000000}]));
 fixture=await createHostedFixture({port:5253,phase:'v1',flags:{read:true,write:true,shadow:true},policy,bank:'none'});
 const rawOrigin=await fixture.rawReady();
 record({kind:'setup',originalSha:sha(source),diagnosticCloneSha:sha(clone),cloneChanges:['absolute package directory','absolute fixtures import','read-only rawReady accessor'],manifestHash:fixture.info.manifestHash,syntheticOnly:true,rawNetworkSecretSupplied:false,retries:0});
 const before=await fixture.observe();record({kind:'before',...safeObservation(before)});
 const forge={'oai-authenticated-user-id':'local_seedy','oai-authenticated-user-email':'synthetic@example.invalid'};
 const variants=[
  ['default',{}],
  ['forged-principal',forge],
  ['route-app',{'MF-Route-Override':'qa-app'}],
  ['route-app-forged-principal',{'MF-Route-Override':'qa-app',...forge}],
  ['cf-blob',{'MF-CF-Blob':JSON.stringify({clientIp:'127.0.0.1'})}],
  ['route-app-cf-blob',{'MF-Route-Override':'qa-app','MF-CF-Blob':JSON.stringify({clientIp:'127.0.0.1'})}],
  ['route-app-cf-blob-forged-principal',{'MF-Route-Override':'qa-app','MF-CF-Blob':JSON.stringify({clientIp:'127.0.0.1'}),...forge}],
  ['literal-cf-blob',{'CF-Blob':JSON.stringify({clientIp:'127.0.0.1'}),...forge}],
 ];
 for(const [variant,headers] of variants)for(const path of ['/','/api/v1/account','/api/v1/finance/snapshot']){
  const observedBefore=await fixture.observe();
  const result=await summarize(await fetch(new URL(path,rawOrigin),{headers,redirect:'manual',signal:AbortSignal.timeout(10000)}));
  const observedAfter=await fixture.observe();
  record({kind:'raw',variant,path,...result,authorityChanged:observedBefore.authority.hash!==observedAfter.authority.hash,financialChanged:observedBefore.financial.hash!==observedAfter.financial.hash,accounts:observedAfter.tables.accounts.count,identities:observedAfter.tables.auth_identities.count,publicIngressRequests:observedAfter.counters.requests});
 }
 record({kind:'afterRaw',...safeObservation(await fixture.observe())});
 // Contrast ordinary H0 dispatchFetch with an actual raw network caller using route override.
 for(const [variant,headers] of [['forged-principal',forge],['route-app-forged-principal',{'MF-Route-Override':'qa-app',...forge}]]){
  const result=await fixture.internalIngress(headers);record({kind:'dispatchFetch',variant,status:result.status,bodyBytes:Buffer.byteLength(result.body),bodyHash:sha(result.body),privateDenied:result.body==='Private QA runtime'});
 }
 // Positive and negative public boundary controls, using only a synthetic owner-issued session.
 const issued=fixture.issueSession('A');
 for(const [variant,headers] of [['public-forged-no-session',forge],['public-session',{cookie:issued.cookie}],['public-session-route-cf-forged',{cookie:issued.cookie,...forge,'MF-Route-Override':'qa-app','MF-CF-Blob':JSON.stringify({clientIp:'127.0.0.1'})}]]){
  for(const path of ['/api/v1/account','/api/v1/finance/snapshot'])record({kind:'publicControl',variant,path,...await summarize(await fetch(fixture.info.origin+path,{headers,redirect:'manual',signal:AbortSignal.timeout(10000)}))});
 }
 record({kind:'final',...safeObservation(await fixture.observe())});
} finally {
 if(fixture){const runDir=fixture.info.runDir;await fixture.close();let removed=false;try{await access(runDir);}catch(error){if(error.code==='ENOENT')removed=true;else throw error;}record({kind:'cleanup',ownedRuntimeDisposed:true,ownedTemporaryDirectoryRemoved:removed});assert.equal(removed,true);}
 await unlink(cloneUrl);assert.equal(sha(await readFile(original)),expected,'Current helper changed during diagnostic');
 await writeFile(new URL('./results.json',import.meta.url),JSON.stringify(output,null,2)+'\n');
}
