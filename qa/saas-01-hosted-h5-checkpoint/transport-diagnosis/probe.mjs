import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {chromium,expect} from '@playwright/test';
import {createHostedFixture} from '../../../tests/helpers/saas-hosted-runtime.mjs';
import {h5Options,H5_MANIFEST} from '../../../tests/helpers/saas-hosted-h5-runner.mjs';
import {emptyState} from '../../../src/core.ts';

// A focal diagnostic of the existing compiled app. No product/harness edits,
// HTTP mocks, synthesized browser events or replaced fetch implementation.
const mode=process.argv[2];
assert.ok(['offline-drop','close-drop'].includes(mode));
const fixture=await createHostedFixture(h5Options(5286));
let browser,context;
const events=[],started=performance.now();
const record=(kind,value={})=>events.push({ms:Math.round(performance.now()-started),kind,...value});
const api=async(path,method='GET',body)=>fetch(fixture.info.origin+path,{method,headers:{cookie:session.cookie,Origin:fixture.info.origin,'X-Finance-App':'1','Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
const session=fixture.issueSession('A'),path='/api/v1/finance/snapshot';
let result={mode,events};
try{
 assert.equal(fixture.info.manifestHash,H5_MANIFEST);
 const account=await (await api('/api/v1/account')).json();
 const snapshot={...emptyState(),transactions:[{id:randomUUID(),description:'H5_DIAG_A',amountCents:1234,type:'income',date:new Date().toISOString().slice(0,10),category:'Renda',source:'manual'}]};
 const seed=await api(path,'PUT',{expectedAccountId:account.accountId,baseRevision:0,mutationId:randomUUID(),snapshot,reason:'save'});assert.equal(seed.status,200);await seed.text();
 browser=await chromium.launch({headless:true});
 context=await browser.newContext({baseURL:fixture.info.origin,serviceWorkers:'block',viewport:{width:390,height:1000},locale:'pt-BR',timezoneId:'America/Sao_Paulo'});
 await context.route('**/*',route=>new URL(route.request().url()).origin===fixture.info.origin?route.continue():route.abort('blockedbyclient'));
 const at=session.cookie.indexOf('=');
 await context.addCookies([{name:session.cookie.slice(0,at),value:session.cookie.slice(at+1),domain:'127.0.0.1',path:'/',httpOnly:true,secure:false,sameSite:'Lax'}]);
 const page=await context.newPage(),cdp=await context.newCDPSession(page);
 await cdp.send('Network.enable');
 const relevant=new Set();
 cdp.on('Network.requestWillBeSent',e=>{if(new URL(e.request.url).pathname===path){relevant.add(e.requestId);record('cdp-request',{id:e.requestId,method:e.request.method});}});
 cdp.on('Network.responseReceived',e=>{if(relevant.has(e.requestId))record('cdp-response',{id:e.requestId,status:e.response.status});});
 cdp.on('Network.loadingFailed',e=>{if(relevant.has(e.requestId))record('cdp-failed',{id:e.requestId,error:e.errorText,canceled:e.canceled});});
 cdp.on('Network.loadingFinished',e=>{if(relevant.has(e.requestId))record('cdp-finished',{id:e.requestId});});
 context.on('request',r=>{if(new URL(r.url()).pathname===path)record('pw-request',{method:r.method(),mutationId:r.postDataJSON()?.mutationId});});
 context.on('response',r=>{if(new URL(r.url()).pathname===path)record('pw-response',{status:r.status()});});
 context.on('requestfailed',r=>{if(new URL(r.url()).pathname===path)record('pw-failed',{error:r.failure()?.errorText});});
 await page.goto(fixture.info.origin);await expect(page.locator('.cloud-banner')).toContainText('Sincronizado');
 await page.locator('[data-action="go-transactions"]:visible').first().click();
 await page.getByRole('button',{name:'Editar H5_DIAG_A',exact:true}).click();
 await page.getByRole('dialog').getByLabel('Descrição',{exact:true}).fill('H5_DIAG_COMMIT');
 const barrier=fixture.holdAppResponse('snapshot-write');
 record('before-save',{counters:(await fixture.observe()).counters});
 await page.getByRole('dialog').getByRole('button',{name:'Salvar',exact:true}).click();
 await barrier.entered;
 record('entered',{counters:(await fixture.observe()).counters});
 const committed=await (await api(path)).json();assert.equal(committed.revision,2);assert.equal(committed.snapshot.transactions[0].description,'H5_DIAG_COMMIT');
 const pendingKey=`folego-cloud-v2:${account.accountId}:pending`;
 const pending=await page.evaluate(key=>localStorage.getItem(key),pendingKey);
 assert.ok(pending?.includes('H5_DIAG_COMMIT'));
 record('commit-verified',{revision:committed.revision,counters:(await fixture.observe()).counters});
 if(mode==='offline-drop'){await context.setOffline(true);record('offline-enabled');}
 if(mode==='close-drop'){await page.close();record('page-closed');}
 record('before-drop',{counters:(await fixture.observe()).counters});
 barrier.drop();
 record('drop-invoked');
 // Bounded diagnostic observation window; no retry of requests or assertions.
 await new Promise(resolve=>setTimeout(resolve,800));
 record('after-drop',{counters:(await fixture.observe()).counters});
 if(mode==='close-drop'){
   const next=await context.newPage();await next.goto(fixture.info.origin);await expect(next.locator('.cloud-banner')).toContainText('salvamento pendente');
   const retained=await next.evaluate(key=>localStorage.getItem(key),pendingKey);
   result.pendingExactlyRetained=retained===pending;
   result.newDocumentBanner=await next.locator('.cloud-banner').textContent();
 }else{
   result.pendingExactlyRetained=(await page.evaluate(key=>localStorage.getItem(key),pendingKey))===pending;
   result.dialogVisible=await page.getByRole('dialog').isVisible();
   result.banner=await page.locator('.cloud-banner').textContent();
   result.alert=await page.getByRole('dialog').getByRole('alert').textContent({timeout:500}).catch(()=>null);
 }
 result.financial=(await fixture.observe()).financial;
 result.manifestHash=fixture.info.manifestHash;
}catch(error){result.error=error.stack;process.exitCode=1;}
finally{
 await context?.close();await browser?.close();await fixture.close();
 result.disposed=true;
 await writeFile(new URL(`./${mode}.json`,import.meta.url),JSON.stringify(result,null,2)+'\n');
 console.log(JSON.stringify({mode,error:result.error,pendingExactlyRetained:result.pendingExactlyRetained,dialogVisible:result.dialogVisible,banner:result.banner,newDocumentBanner:result.newDocumentBanner,disposed:result.disposed}));
}
