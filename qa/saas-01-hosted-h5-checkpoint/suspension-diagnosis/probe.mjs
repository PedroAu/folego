import assert from 'node:assert/strict';
import {writeFile,readFile} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {chromium,expect} from '@playwright/test';
import {createHostedFixture} from '../../../tests/helpers/saas-hosted-runtime.mjs';
import {h5Options,H5_MANIFEST,runH5Preflight} from '../../../tests/helpers/saas-hosted-h5-runner.mjs';
import {emptyState} from '../../../src/core.ts';

const destination=new URL('./',import.meta.url),started=performance.now(),events=[];
const result={diagnostic:'H5-08 suspension, one attempt',events,externalAttempts:[],sources:{},traceExported:false};
const record=(kind,value={})=>{const event={ms:Math.round(performance.now()-started),kind,...value};events.push(event);if(!kind.startsWith('cdp-data'))console.log(JSON.stringify(event));};
const output=()=>writeFile(new URL('result.json',destination),JSON.stringify(result,null,2)+'\n');
for(const name of ['tests/helpers/saas-hosted-runtime.mjs','tests/helpers/saas-hosted-h5-fixture.ts','tests/saas-hosted-h5.spec.ts','src/main.ts']){
 result.sources[name]=createHash('sha256').update(await readFile(new URL('../../../'+name,import.meta.url))).digest('hex');
}
let fixture,browser,context,barrier,timer,collectionClosed=false;
try{
 record('cli-preflight-start',{port:5284});
 const preflight=await runH5Preflight({port:5284});
 await writeFile(new URL('preflight.json',destination),JSON.stringify(preflight,null,2)+'\n');
 assert.equal(preflight.passed,true);record('cli-preflight-pass');
 fixture=await createHostedFixture(h5Options(5287));
 assert.equal(fixture.info.manifestHash,H5_MANIFEST);result.manifestHash=fixture.info.manifestHash;
 record('browser-runtime-start',{port:5287});
 const origin=fixture.info.origin,sessions={A:fixture.issueSession('A'),B:fixture.issueSession('B')},accounts={};
 const api=(who,path,method='GET',body)=>fetch(origin+path,{method,redirect:'manual',headers:{cookie:sessions[who].cookie,Origin:origin,'X-Finance-App':'1','Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
 for(const who of ['A','B']){
   accounts[who]=(await(await api(who,'/api/v1/account')).json()).accountId;
   const initial=await(await api(who,'/api/v1/finance/snapshot')).json();
   const snapshot={...emptyState(),transactions:[{id:randomUUID(),description:`H5_SENTINEL_${who}`,amountCents:1234,type:'income',date:new Date().toISOString().slice(0,10),category:'Renda',source:'manual'}]};
   const seeded=await api(who,'/api/v1/finance/snapshot','PUT',{expectedAccountId:accounts[who],baseRevision:initial.revision,mutationId:randomUUID(),snapshot,reason:'save'});assert.equal(seeded.status,200);await seeded.text();
 }
 browser=await chromium.launch({headless:true});result.browserVersion=browser.version();
 context=await browser.newContext({baseURL:origin,serviceWorkers:'block',viewport:{width:390,height:1000},locale:'pt-BR',timezoneId:'America/Sao_Paulo'});
 await context.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin===origin)return route.continue();result.externalAttempts.push(url.origin+url.pathname);return route.abort('blockedbyclient');});
 const cookie=sessions.A.cookie,index=cookie.indexOf('=');
 await context.addCookies([{name:cookie.slice(0,index),value:cookie.slice(index+1),domain:'127.0.0.1',path:'/',httpOnly:true,secure:false,sameSite:'Lax'}]);
 const page=await context.newPage(),cdp=await context.newCDPSession(page),ids=new Set(),requests=[];
 await cdp.send('Network.enable');
 let finishTerminal;
 const terminal=new Promise(resolve=>finishTerminal=resolve);
 cdp.on('Network.requestWillBeSent',e=>{if(new URL(e.request.url).pathname==='/api/bank/sync'&&e.request.method==='POST'){ids.add(e.requestId);record('cdp-request',{id:e.requestId,method:e.request.method,timestamp:e.timestamp});}});
 cdp.on('Network.responseReceived',e=>{if(ids.has(e.requestId))record('cdp-response',{id:e.requestId,status:e.response.status,timestamp:e.timestamp,mimeType:e.response.mimeType,encodedDataLength:e.response.encodedDataLength,protocol:e.response.protocol,fromDiskCache:e.response.fromDiskCache});});
 cdp.on('Network.dataReceived',e=>{if(ids.has(e.requestId))record('cdp-data',{id:e.requestId,timestamp:e.timestamp,dataLength:e.dataLength,encodedDataLength:e.encodedDataLength});});
 for(const [name,kind] of [['Network.loadingFinished','cdp-finished'],['Network.loadingFailed','cdp-failed']]){
   cdp.on(name,e=>{if(ids.has(e.requestId)){const value={id:e.requestId,timestamp:e.timestamp,error:e.errorText,canceled:e.canceled,encodedDataLength:e.encodedDataLength,afterCollectionClosed:collectionClosed};record(kind,value);if(!collectionClosed)finishTerminal({kind,...value});}});
 }
 page.on('framenavigated',frame=>{if(frame===page.mainFrame())record('main-frame-navigated',{path:new URL(frame.url()).pathname});});
 context.on('request',req=>{const path=new URL(req.url()).pathname;requests.push({path,method:req.method()});if(path==='/api/bank/sync')record('pw-request',{method:req.method()});});
 context.on('requestfinished',req=>{if(new URL(req.url()).pathname==='/api/bank/sync')record('pw-finished');});
 context.on('requestfailed',req=>{if(new URL(req.url()).pathname==='/api/bank/sync')record('pw-failed',{error:req.failure()?.errorText});});
 await page.goto(origin);await expect(page.locator('.cloud-banner')).toContainText('Sincronizado');
 await page.locator('[data-action="go-banks"]:visible').first().click();
 await expect(page.getByRole('button',{name:'Buscar movimentos',exact:true})).toBeEnabled();
 await expect(page.locator('[data-action="sync-bank"][data-id="11111111-1111-4111-8111-111111111111"]')).toBeVisible();
 await expect(page.locator('.connection')).toContainText('Conexão 1');
 await page.locator('[data-action="bank-help"]').click();await expect(page.locator('#bank-owner-code')).toHaveValue('local_seedy');await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).not.toBeVisible();
 const before=await fixture.observe();
 result.before={financial:before.financial,counters:before.counters};
 barrier=fixture.holdProvider('transactions:final');
 const responsePromise=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/bank/sync'&&response.request().method()==='POST');
 record('sync-click');
 const deadline=new Promise(resolve=>{timer=setTimeout(()=>resolve({deadline:true}),65_000);});
 await page.getByRole('button',{name:'Buscar movimentos',exact:true}).click();await barrier.entered;
 record('provider-final-entered');await fixture.setAccountStatus('A','suspended');record('account-suspended');barrier.release();record('provider-released');
 const response=await responsePromise;result.status=response.status();record('pw-response',{status:result.status});assert.equal(result.status,403);
 const bodyOutcome=response.json().then(value=>{
   assert.equal(JSON.stringify(value).includes('Despesa sintética'),false);
   record('body-assertion-passed');return {ok:true,containsSyntheticBankData:false};
 },error=>{
   // Capture the original failure; it remains a failed assertion and exit 1.
   result.firstFailure={stage:'response.json',message:error.message,stack:error.stack};
   record('body-assertion-failed',{message:error.message});return {ok:false,error:error.message};
 });
 const finishedOutcome=response.finished().then(error=>{record('response-finished-resolved',{error:error?.message??null});return {error:error?.message??null};},error=>{record('response-finished-rejected',{error:error.message});return {error:error.message};});
 await new Promise(resolve=>setTimeout(resolve,200));
 result.uiSoonAfter403={banner:await page.locator('.cloud-banner').textContent(),alerts:await page.getByRole('alert').allTextContents(),url:page.url(),visibleA:(await page.locator('#main').textContent()).includes('H5_SENTINEL_A')};
 record('ui-read-after403',result.uiSoonAfter403);await output();
 const collected=await Promise.race([Promise.all([bodyOutcome,finishedOutcome,terminal]).then(([body,finished,networkTerminal])=>({body,finished,networkTerminal})),deadline]);
 collectionClosed=true;clearTimeout(timer);
 result.collection=collected;record('collection-complete',collected);
 const after=await fixture.observe();result.after={financial:after.financial,counters:after.counters};
 result.financialUnchanged=JSON.stringify(before.financial)===JSON.stringify(after.financial);
 result.browserSnapshotPuts=requests.filter(r=>r.path==='/api/v1/finance/snapshot'&&r.method==='PUT').length;
 result.mainFrameNavigationsAfterPost=events.filter(e=>e.kind==='main-frame-navigated'&&e.ms>events.find(e=>e.kind==='cdp-request').ms).length;
 result.uiAtEnd={banner:await page.locator('.cloud-banner').textContent(),alerts:await page.getByRole('alert').allTextContents()};
 result.passed=collected.body?.ok===true&&!collected.deadline&&result.financialUnchanged&&result.browserSnapshotPuts===0&&result.externalAttempts.length===0;
 if(!result.passed)process.exitCode=1;
}catch(error){result.firstFailure??={stage:'diagnostic-setup-or-execution',message:error.message,stack:error.stack};result.passed=false;process.exitCode=1;record('diagnostic-failure',{message:error.message});}
finally{
 clearTimeout(timer);collectionClosed=true;record('cleanup-start');barrier?.release();await context?.close();await browser?.close();await fixture?.close();
 result.disposed=true;record('cleanup-finished');await output();
 console.log(JSON.stringify({passed:result.passed,firstFailure:result.firstFailure?.message,disposed:true}));
}
