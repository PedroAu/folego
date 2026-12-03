import {chromium,expect} from '@playwright/test';
import {createHash,randomUUID} from 'node:crypto';
import {readFile,writeFile,mkdir,access} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join,dirname} from 'node:path';
import {createHostedFixture} from '../../../tests/helpers/saas-hosted-runtime.mjs';
import {h5Options,runH5Preflight} from '../../../tests/helpers/saas-hosted-h5-runner.mjs';

// Restore the driver's documented focus emulation; only native tab activation follows.
// Run only after the H5-08 diagnostic releases its runtime/browser slot.
const destination=join(dirname(fileURLToPath(import.meta.url)),`run-${Date.now()}-${randomUUID().slice(0,8)}`);
await mkdir(destination,{recursive:true});
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const sources={};
for(const relative of ['../../../tests/helpers/saas-hosted-runtime.mjs','../../../tests/saas-hosted-h5.spec.ts','../../../playwright.saas-hosted-h5.config.ts','../../../node_modules/playwright-core/lib/coreBundle.js'])sources[relative]=sha(await readFile(new URL(relative,import.meta.url)));
sources.probe=sha(await readFile(fileURLToPath(import.meta.url)));
const preflight=await runH5Preflight({port:5294});
const fixture=await createHostedFixture(h5Options(5295));let browser,context;
const events=[],commands=[],externalAttempts=[],sessions=[];
const result={diagnosticOnly:true,engine:'chromium',headless:false,anonymous:true,preflight,sources,manifestHash:fixture.info.manifestHash,events,commands,externalAttempts,traceExported:false};
let phase='setup';
const state=page=>page.evaluate(()=>({visibility:document.visibilityState,focus:document.hasFocus(),url:location.pathname}));
try{
  browser=await chromium.launch({headless:false});context=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:1000},locale:'pt-BR',timezoneId:'America/Sao_Paulo'});
  await context.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin===fixture.info.origin)return route.continue();externalAttempts.push(url.origin+url.pathname);return route.abort('blockedbyclient');});
  const original=await context.newPage();await original.goto(fixture.info.origin);await expect(original.locator('.cloud-banner')).toContainText(/Entre|autentic|conta/i);
  const auxiliary=await context.newPage();await auxiliary.goto(fixture.info.origin);await expect(auxiliary.locator('.cloud-banner')).toContainText(/Entre|autentic|conta/i);
  result.defaultDriverStates={original:await state(original),auxiliary:await state(auxiliary)};
  for(const [name,page] of [['original',original],['auxiliary',auxiliary]]){
    const session=await context.newCDPSession(page);const command={phase:'restore-native-focus',page:name,method:'Emulation.setFocusEmulationEnabled',params:{enabled:false}};
    await session.send(command.method,command.params);commands.push(command);sessions.push(session);
  }
  result.restoredNativeStates={original:await state(original),auxiliary:await state(auxiliary)};
  const prefix='H5_PASSIVE_NATIVE_FOCUS:';
  original.on('console',message=>{if(message.text().startsWith(prefix))events.push({phase,...JSON.parse(message.text().slice(prefix.length))});});
  await original.evaluate(prefix=>{const observe=event=>console.debug(prefix+JSON.stringify({type:event.type,trusted:event.isTrusted,visibility:document.visibilityState,focus:document.hasFocus(),at:performance.now()}));window.addEventListener('focus',observe);document.addEventListener('visibilitychange',observe);},prefix);
  phase='auxiliary-tab-activation';commands.push({phase,method:'page.bringToFront',page:'auxiliary'});await auxiliary.bringToFront();
  try{await expect.poll(async()=>(await state(original)).visibility,{timeout:2000}).toBe('hidden');result.originalHiddenUnderAuxiliary=true;}
  catch{result.originalHiddenUnderAuxiliary=false;}
  result.auxiliaryActiveStates={original:await state(original),auxiliary:await state(auxiliary)};
  phase='original-tab-activation';commands.push({phase,method:'page.bringToFront',page:'original'});await original.bringToFront();
  try{await expect.poll(()=>events.filter(event=>event.phase==='original-tab-activation'&&event.trusted&&event.visibility==='visible'&&(event.type==='focus'||event.type==='visibilitychange')).length,{timeout:2000}).toBeGreaterThan(0);result.trustedReturningVisibleDelivered=true;}
  catch{result.trustedReturningVisibleDelivered=false;}
  result.after={original:await state(original),auxiliary:await state(auxiliary)};result.originalDocumentAlive=await original.locator('#main').count()===1;
  phase='teardown';await auxiliary.close();
}catch(error){result.operationalError=error instanceof Error?error.message:String(error);}
finally{phase='teardown';for(const session of sessions)await session.detach().catch(()=>{});if(context)await context.close();if(browser)await browser.close();await fixture.close();try{await access(fixture.info.runDir);result.ownedRuntimeDisposed=false;}catch{result.ownedRuntimeDisposed=true;}}
await writeFile(join(destination,'result.json'),JSON.stringify(result,null,2)+'\n');
process.stdout.write(JSON.stringify({destination,originalHiddenUnderAuxiliary:result.originalHiddenUnderAuxiliary,trustedReturningVisibleDelivered:result.trustedReturningVisibleDelivered,originalDocumentAlive:result.originalDocumentAlive,ownedRuntimeDisposed:result.ownedRuntimeDisposed,operationalError:result.operationalError})+'\n');
