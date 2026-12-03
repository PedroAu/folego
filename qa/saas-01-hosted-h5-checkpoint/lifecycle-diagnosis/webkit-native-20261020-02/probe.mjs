import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';

const destination=dirname(fileURLToPath(import.meta.url));
const packageRoot='/Users/pedroaugusto/Documents/Pedro/PedroHub/outputs/financas-pessoais';
const core=join(packageRoot,'node_modules/playwright-core');
const browserRoot='/Users/pedroaugusto/Library/Caches/ms-playwright/webkit-2370';
const frozen={
 'package.json':'1d6b6f80ffb0c52865af0f9fe01abf2140df019e49ae6ac134605e462d583f3a',
 'lib/coreBundle.js':'2325ca4c1c83070e89dc49fb82525508f0a68e0cf12e2a624277968da216b7e0',
 'index.js':'a58fb2cec4293e7dcf73c58a179898a4f3986666451a19da4e731fa3af63265b',
 'browsers.json':'2cfd419f71ac6475d81e1301fa86c34cf2a2a6bae2a0da4b5a2b18310216b6bf',
};
const schemaSha='fd820746f64ef8696d81a65a559fef8a6e0a7fd2a4e83a503b859130c11a7510';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const started=Date.now();
const result={kind:'webkit-native-lifecycle-diagnostic',passed:false,pid:process.pid,startedAt:new Date().toISOString(),attempt:2,viewport:{width:390,height:1000},headed:true,productStarted:false,workerStarted:false,sourceSha:sha(await readFile(fileURLToPath(import.meta.url))),frozen:{},bridgeCalls:[],events:[],states:[],requests:[],externalAttempts:[],cleanup:{browserClosed:false,serverClosed:false},limitations:['Local Playwright WebKit; not Safari or installed iPhone','Browser request guard and server without outbound; no process-wide packet capture']};
let browser,context,server,phase='preflight',sealed=false,originalDocument;
const finishWrite=()=>writeFile(join(destination,'result.json'),JSON.stringify({...result,finishedAt:new Date().toISOString(),elapsedMs:Date.now()-started},null,2)+'\n');
async function step(name,action,ms=6000){
 phase=name;await writeFile(join(destination,'progress.json'),JSON.stringify({pid:process.pid,phase,elapsedMs:Date.now()-started})+'\n');
 let timer;try{return await Promise.race([action(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error(`Step timeout: ${name}`)),ms);})]);}finally{clearTimeout(timer);}
}
async function checkpoint(label){await writeFile(join(destination,'progress.json'),JSON.stringify({pid:process.pid,phase,checkpoint:label,elapsedMs:Date.now()-started})+'\n');}
async function waitFor(predicate,label,ms=5000){const end=Date.now()+ms;while(Date.now()<end){if(await predicate())return;await new Promise(resolve=>setTimeout(resolve,40));}throw new Error(`Native state not observed: ${label}`);}
try{
 for(const [relative,expected] of Object.entries(frozen)){const observed=sha(await readFile(join(core,relative)));assert.equal(observed,expected,`Frozen dependency changed: ${relative}`);result.frozen[relative]=observed;}
 assert.equal(JSON.parse(await readFile(join(core,'package.json'),'utf8')).version,'1.64.0');
 const schemaBytes=await readFile(join(browserRoot,'protocol.json'));assert.equal(sha(schemaBytes),schemaSha);result.frozen.protocol=schemaSha;
 const schema=JSON.parse(schemaBytes),command=schema.find(domain=>domain.domain==='Emulation')?.commands.find(value=>value.name==='setActiveAndFocused');
 assert.deepEqual(command?.parameters,[{name:'active',type:'boolean',optional:true}]);
 const executable=join(browserRoot,'Playwright.app/Contents/MacOS/Playwright');result.executable={path:executable,sha256:sha(await readFile(executable)),revision:'2370'};
 const require=createRequire(import.meta.url),{webkit}=require(join(core,'index.js'));
 assert.equal(webkit.name(),'webkit');assert.equal(webkit.executablePath(),join(browserRoot,'pw_run.sh'));
 const body='<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>QA native lifecycle blank</title></head><body></body></html>';
 server=createServer((request,response)=>{const path=new URL(request.url,'http://127.0.0.1').pathname;result.requests.push({method:request.method,path,hasCookie:request.headers.cookie!==undefined});const allowed=request.method==='GET'&&['/original','/auxiliary'].includes(path);response.writeHead(allowed?200:404,{'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'"});response.end(allowed?body:'');});
 await step('server-listen',()=>new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);}));
 const origin=`http://127.0.0.1:${server.address().port}`;result.origin=origin;
 browser=await step('browser-launch',()=>webkit.launch({headless:false,timeout:10000}),11000);
 context=await step('context-create',()=>browser.newContext({viewport:result.viewport,serviceWorkers:'block',locale:'pt-BR',timezoneId:'America/Sao_Paulo'}));
 await context.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin===origin)return route.continue();result.externalAttempts.push(url.origin+url.pathname);return route.abort('blockedbyclient');});
 assert.deepEqual(await context.cookies(),[]);
 const original=await context.newPage(),auxiliary=await context.newPage();
 await step('blank-navigation',async()=>{await original.goto(origin+'/original');await auxiliary.goto(origin+'/auxiliary');});
 assert.equal(context.pages().length,2);
 const allowedPages=new Set([original,auxiliary]),cleared=new WeakSet();
 // This capability remains in Node and supports one fixed preparation operation only.
 async function clearOverride(page,label){
  await checkpoint(`${label}:sealed-before`);assert.ok(sealed===false,'Bridge must remain unsealed during preparation');await checkpoint(`${label}:sealed-after`);
  await checkpoint(`${label}:allowlist-before`);assert.ok(allowedPages.has(page),'Page must belong to fixed allowlist');assert.ok(!cleared.has(page),'Page override must be cleared once');assert.ok(page.context()===context,'Page must belong to fixed context');assert.ok(!page.isClosed(),'Page must remain open');assert.ok(new URL(page.url()).origin===origin,'Page must belong to fixed origin');await checkpoint(`${label}:allowlist-after`);
  await checkpoint(`${label}:connection-before`);assert.ok(typeof page._connection?.toImpl==='function','Playwright implementation mapper unavailable');const implementation=page._connection.toImpl(page);assert.ok(Boolean(implementation),'Server Page implementation unavailable');await checkpoint(`${label}:connection-after`);
  const delegate=implementation.delegate,serverContext=implementation.browserContext;
  await checkpoint(`${label}:mapping-before`);assert.ok(delegate?._page===implementation,'WebKit delegate Page mapping mismatch');assert.ok(serverContext===delegate?._browserContext,'WebKit BrowserContext mapping mismatch');assert.ok(serverContext?._browser?.options?.browserType==='webkit','Server Page must belong to WebKit');assert.ok(typeof delegate?._pageProxySession?.send==='function','WebKit page proxy session unavailable');await checkpoint(`${label}:mapping-after`);
  cleared.add(page);const entry={page:label,method:'Emulation.setActiveAndFocused',params:{},phase,acknowledged:false};result.bridgeCalls.push(entry);
  await checkpoint(`${label}:send-before`);await delegate._pageProxySession.send('Emulation.setActiveAndFocused',{});entry.acknowledged=true;await checkpoint(`${label}:send-after`);
 }
 await step('clear-override-before-sensor',async()=>{await clearOverride(original,'original');await clearOverride(auxiliary,'auxiliary');});
 sealed=true;
 const states=async()=>{const values=await Promise.all([original,auxiliary].map(page=>page.evaluate(()=>({focused:document.hasFocus(),visibility:document.visibilityState,timeOrigin:performance.timeOrigin,url:location.href}))));const value={phase,original:values[0],auxiliary:values[1]};result.states.push(value);return value;};
 await step('native-baseline-before-sensor',async()=>{await original.bringToFront();await waitFor(async()=>{const value=await states();return value.original.focused&&value.original.visibility==='visible'&&!value.auxiliary.focused;},'baseline original focus');});
 const baseline=result.states.at(-1).original;originalDocument=await original.evaluateHandle(()=>document);
 const prefix='QA_WEBKIT_NATIVE_LIFECYCLE:';
 original.on('console',message=>{if(!message.text().startsWith(prefix))return;try{result.events.push({...JSON.parse(message.text().slice(prefix.length)),phase,receivedAtMs:Date.now()-started});}catch{result.events.push({phase,invalidSensorMessage:true});}});
 await step('sensor-install',()=>original.evaluate(prefix=>{const observe=event=>console.debug(prefix+JSON.stringify({type:event.type,trusted:event.isTrusted,visibility:document.visibilityState,focused:document.hasFocus(),timeOrigin:performance.timeOrigin}));window.addEventListener('focus',observe);window.addEventListener('blur',observe);document.addEventListener('visibilitychange',observe);},prefix));
 await step('auxiliary-activation',async()=>{await auxiliary.bringToFront();await waitFor(async()=>{const value=await states();return !value.original.focused&&value.auxiliary.focused;},'original loses native focus under auxiliary');});
 await step('original-activation',async()=>{await original.bringToFront();await waitFor(async()=>{const value=await states();return value.original.focused&&value.original.visibility==='visible'&&!value.auxiliary.focused&&result.events.some(event=>event.phase==='original-activation'&&event.trusted&&event.visibility==='visible'&&event.focused&&(event.type==='focus'||event.type==='visibilitychange'));},'original native trusted visible return');});
 result.sameDocument=await originalDocument.evaluate(value=>value===document);assert.equal(result.sameDocument,true);
 const final=(await states()).original;assert.equal(final.timeOrigin,baseline.timeOrigin);assert.equal(final.url,baseline.url);
 result.cookiesAtEnd=await context.cookies();assert.deepEqual(result.cookiesAtEnd,[]);assert.deepEqual(result.externalAttempts,[]);assert.equal(result.requests.some(request=>request.hasCookie),false);assert.equal(context.pages().length,2);assert.equal(result.bridgeCalls.length,2);assert.equal(result.bridgeCalls.every(call=>call.acknowledged&&call.phase==='clear-override-before-sensor'&&Object.keys(call.params).length===0),true);
 result.passed=true;
}catch(error){result.error={name:error.name,message:error.message,phase};process.exitCode=1;}
finally{
 phase='teardown';try{await originalDocument?.dispose();await step('close-browser',async()=>{await context?.close();await browser?.close();},7000);result.cleanup.browserClosed=true;}catch(error){result.cleanup.browserError=error.message;result.passed=false;process.exitCode=1;}
 try{if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}result.cleanup.serverClosed=true;}catch(error){result.cleanup.serverError=error.message;result.passed=false;process.exitCode=1;}
 await finishWrite();process.stdout.write(JSON.stringify({passed:result.passed,pid:process.pid,error:result.error??null,bridgeCalls:result.bridgeCalls,events:result.events,cleanup:result.cleanup})+'\n');
}

