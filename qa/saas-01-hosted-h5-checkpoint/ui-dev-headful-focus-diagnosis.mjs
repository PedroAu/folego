import {chromium,webkit,expect} from '@playwright/test';
import {createHash,randomUUID} from 'node:crypto';
import {readFile,writeFile,mkdir,access} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join,dirname} from 'node:path';
import {createHostedFixture} from '../../tests/helpers/saas-hosted-runtime.mjs';
import {h5Options,runH5Preflight} from '../../tests/helpers/saas-hosted-h5-runner.mjs';

// Diagnostic only: anonymous release documents, passive event sensors, no product/store hooks.
// Run serially only after the transport diagnostic relinquishes its runtime/browser slot.
const destination=join(dirname(fileURLToPath(import.meta.url)),`ui-dev-headful-focus-${Date.now()}-${randomUUID().slice(0,8)}`);
await mkdir(destination,{recursive:true});
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const sources={};
for(const relative of ['../../tests/helpers/saas-hosted-runtime.mjs','../../playwright.saas-hosted-h5.config.ts','../../tests/saas-hosted-h5.spec.ts'])sources[relative]=sha(await readFile(new URL(relative,import.meta.url)));
const preflight=await runH5Preflight();
const result={diagnosticOnly:true,headless:false,anonymous:true,preflight,sources,engines:[],traceExported:false};
for(const [index,[name,engine]] of [['chromium',chromium],['webkit',webkit]].entries()){
  const fixture=await createHostedFixture(h5Options(5291+index));let browser,context;
  const events=[],externalAttempts=[],prefix='H5_READ_ONLY_FOCUS_DIAG:';
  const report={engine:name,events,externalAttempts,manifestHash:fixture.info.manifestHash};result.engines.push(report);
  try{
    browser=await engine.launch({headless:false});context=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:1000},locale:'pt-BR',timezoneId:'America/Sao_Paulo'});
    await context.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin===fixture.info.origin)return route.continue();externalAttempts.push(url.origin+url.pathname);return route.abort('blockedbyclient');});
    const original=await context.newPage();original.on('console',message=>{if(message.text().startsWith(prefix))events.push(JSON.parse(message.text().slice(prefix.length)));});
    await original.goto(fixture.info.origin);await expect(original.locator('.cloud-banner')).toContainText(/Entre|autentic|conta/i);
    report.before=await original.evaluate(()=>({visibility:document.visibilityState,focus:document.hasFocus()}));
    await original.evaluate(prefix=>{const observe=event=>console.debug(prefix+JSON.stringify({type:event.type,trusted:event.isTrusted,visibility:document.visibilityState,focus:document.hasFocus()}));window.addEventListener('focus',observe);document.addEventListener('visibilitychange',observe);},prefix);
    const auxiliary=await context.newPage();await auxiliary.goto(fixture.info.origin);await auxiliary.bringToFront();await original.bringToFront();
    try{await expect.poll(()=>events.filter(event=>event.trusted&&event.visibility==='visible'&&(event.type==='focus'||event.type==='visibilitychange')).length,{timeout:2000}).toBeGreaterThan(0);report.trustedVisibleDelivered=true;}
    catch{report.trustedVisibleDelivered=false;}
    report.after=await original.evaluate(()=>({visibility:document.visibilityState,focus:document.hasFocus()}));
    report.originalDocumentAlive=await original.locator('#main').count()===1;await auxiliary.close();
    report.egressBlocked=externalAttempts.length===0;
  }catch(error){report.operationalError=error instanceof Error?error.message:String(error);}
  finally{if(context)await context.close();if(browser)await browser.close();await fixture.close();try{await access(fixture.info.runDir);report.ownedRuntimeDisposed=false;}catch{report.ownedRuntimeDisposed=true;}}
  await writeFile(join(destination,'result.json'),JSON.stringify(result,null,2)+'\n');
}
await writeFile(join(destination,'result.json'),JSON.stringify(result,null,2)+'\n');
process.stdout.write(JSON.stringify({destination,engines:result.engines.map(({engine,trustedVisibleDelivered,originalDocumentAlive,operationalError})=>({engine,trustedVisibleDelivered,originalDocumentAlive,operationalError}))})+'\n');
