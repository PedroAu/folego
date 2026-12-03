import {test,expect} from '@playwright/test';
import type {APIRequestContext,BrowserContext,Page,TestInfo} from '@playwright/test';
import {createHash,randomUUID} from 'node:crypto';
import {emptyState} from '../src/core.ts';
const BASE='http://127.0.0.1:5190',A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',B='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const PREFIX='folego-shell-',SECRET='QA_SW_PRIVATE_A_RECORD';
const state=()=>({...emptyState(),transactions:[{id:'qa-sw-only',description:SECRET,amountCents:1234,type:'expense',date:'2026-10-20',category:'Outros',source:'manual'}]});
type FixtureState={release:string;requests:{path:string;method:string;bodyHash?:string;mutationId?:string}[];accounts:Record<string,{revision:number}>;artifacts:Record<string,{paths:string[];release:string;root:string}>};
const control=async(request:APIRequestContext,body:Record<string,unknown>)=>{const response=await request.post(`${BASE}/__qa/control`,{data:body});expect(response.status()).toBe(200);};
const serverState=async(request:APIRequestContext):Promise<FixtureState>=>await(await request.get(`${BASE}/__qa/state`)).json();
async function cacheInfo(page:Page){return page.evaluate(async()=>{const result:Record<string,{url:string;sha256:string}[]>={};for(const name of await caches.keys()){const cache=await caches.open(name);result[name]=[];for(const req of await cache.keys()){const body=await(await cache.match(req))!.arrayBuffer(),digest=await crypto.subtle.digest('SHA-256',body);result[name].push({url:req.url,sha256:Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')});}result[name].sort((a,b)=>a.url.localeCompare(b.url));}return result;});}
async function registration(page:Page){return page.evaluate(async()=>{const reg=await navigator.serviceWorker.getRegistration();return {controller:navigator.serviceWorker.controller?.scriptURL??null,scope:reg?.scope??null,active:reg?.active?.state??null,waiting:reg?.waiting?.state??null,installing:reg?.installing?.state??null};});}
async function boot(page:Page){await page.goto('/');expect(await page.evaluate(()=>typeof navigator.serviceWorker)).toBe('object');await expect.poll(async()=>(await registration(page)).active).toBe('activated');await page.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));if(!(await registration(page)).controller)await page.reload();await expect.poll(async()=>(await registration(page)).controller).toBe(`${BASE}/sw.js`);await expect(page.locator('#main')).toBeVisible();}
async function nav(page:Page,section:string){await page.locator(`[data-action="go-${section}"]:visible`).first().click();}
async function record(page:Page,request:APIRequestContext,testInfo:TestInfo){const remote=await serverState(request);await testInfo.attach('native-sw-evidence',{contentType:'application/json',body:JSON.stringify({registration:await registration(page),cache:await cacheInfo(page),requests:remote.requests},null,2)});}
async function beginUpdate(page:Page){await page.evaluate(async()=>{const reg=(await navigator.serviceWorker.getRegistration())!;const events:string[]=[];(window as Window&{__qaSwEvents?:string[]}).__qaSwEvents=events;reg.addEventListener('updatefound',()=>{const worker=reg.installing!;events.push(worker.state);worker.addEventListener('statechange',()=>events.push(worker.state));});await reg.update();});}
async function activateNaturally(page:Page,context:BrowserContext){await page.close();expect(context.pages()).toHaveLength(0);const next=await context.newPage();await boot(next);return next;}
test.beforeEach(async({request})=>{await control(request,{reset:true});});

test('SW01 SW10 SW11 production registration, exact precache, manifest and real PNG dimensions',async({page,request},testInfo)=>{
 await boot(page);const remote=await serverState(request),expected=remote.artifacts.A,cache=await cacheInfo(page),name=PREFIX+expected.release;
 expect((await registration(page)).scope).toBe(BASE+'/');expect(Object.keys(cache).filter(key=>key.startsWith(PREFIX))).toEqual([name]);expect(cache[name].map(entry=>new URL(entry.url).pathname).sort()).toEqual([...expected.paths].sort());
 const root=cache[name].find(entry=>new URL(entry.url).pathname==='/')!;expect(root.sha256).toBe(createHash('sha256').update(expected.root).digest('hex'));
 const manifest=await page.evaluate(async()=>await(await fetch('/manifest.webmanifest')).json());expect(manifest).toMatchObject({lang:'pt-BR',start_url:'/',scope:'/',display:'standalone'});
 const icons=await page.evaluate(async()=>{const dimensions=[];for(const size of [192,512]){const image=new Image();image.src=`/icon-${size}.png`;await new Promise<void>((yes,no)=>{image.onload=()=>yes();image.onerror=()=>no(Error('Real PNG failed'));});dimensions.push([image.naturalWidth,image.naturalHeight]);}return dimensions;});expect(icons).toEqual([[192,192],[512,512]]);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await record(page,request,testInfo);
});

test('SW02 SW03 private HTTP200/no-store, queries, unknown routes and other origin never cache or fallback',async({page,context,request},testInfo)=>{
 await boot(page);const remote=await serverState(request),asset=remote.artifacts.A.paths.find(path=>path.startsWith('/assets/'))!;
 const forbidden=['/api','/api/capabilities','/api/v1/account','/api/v1/finance/snapshot','/api/v1/finance/history','/api/bank/status','/export','/download','/session-alias','/signin-with-chatgpt?return_to=private','/signout-with-chatgpt','/callback?code=synthetic','/assets/not-in-build.js','/?account=private','/?','/icon.svg?',`${asset}?private=1`];
 const before=await cacheInfo(page);for(const path of forbidden){const response=await page.evaluate(async path=>{const response=await fetch(path,{cache:'no-store'});return {status:response.status,contentType:response.headers.get('Content-Type')};},path);expect(response.status).toBe(200);}
 expect(await page.evaluate(async()=>await(await fetch('http://127.0.0.1:5191/cross-origin')).text())).toContain('EXTERNAL_ORIGIN_SYNTHETIC');
 for(const method of ['POST','PUT'])expect(await page.evaluate(async method=>(await fetch('/api',{method,body:'synthetic-no-financial-effect'})).status,method)).toBe(200);
 expect(await cacheInfo(page)).toEqual(before);await context.setOffline(true);
 for(const path of forbidden){expect(await page.evaluate(async path=>{try{await fetch(path,{cache:'no-store'});return 'unexpected-response';}catch{return 'network-rejected';}},path)).toBe('network-rejected');}
 await expect(page.goto('/export')).rejects.toThrow();await context.setOffline(false);await page.goto('/');await record(page,request,testInfo);
});

test('SW04 unexpected private root and protected assets never replace the verified shell',async({page,context,request},testInfo)=>{
 await boot(page);const remote=await serverState(request),name=PREFIX+remote.artifacts.A.release,before=await cacheInfo(page);
 await control(request,{rootMode:'private200'});expect(await page.evaluate(async()=>await(await fetch('/')).text())).toContain('PRIVATE_ROOT_UNEXPECTED');expect(await cacheInfo(page)).toEqual(before);
 for(const mode of ['401','500','redirect']){await control(request,{rootMode:mode});const response=await page.evaluate(async()=>{const response=await fetch('/',{redirect:'manual'});return {status:response.status,type:response.type};});expect(mode==='redirect'?response.type==='opaqueredirect'||response.status===302:response.status===Number(mode)).toBe(true);expect(await cacheInfo(page)).toEqual(before);}
 await control(request,{rootMode:'normal',failAsset:'/icon.svg',assetMode:'privateSame'});await page.evaluate(async name=>{await(await caches.open(name)).delete('/icon.svg');},name);expect(await page.evaluate(async()=>{const response=await fetch('/icon.svg',{cache:'no-store'});return response.headers.get('Cache-Control');})).toContain('no-store');expect(await page.evaluate(async name=>Boolean(await(await caches.open(name)).match('/icon.svg')),name)).toBe(false);
 await control(request,{rootMode:'private200',failAsset:null});await context.setOffline(true);await page.reload();await expect(page.locator('#main')).toBeVisible();await expect(page.locator('body')).not.toContainText('PRIVATE_ROOT_UNEXPECTED');await context.setOffline(false);await record(page,request,testInfo);
});

test('SW04 initial install rejects unexpected200, redirect and HTTP error without activating partial cache',async({browser,request},testInfo)=>{
 for(const mode of ['private200','redirect','401','500']){await control(request,{installRootMode:mode});const context=await browser.newContext({serviceWorkers:'allow',baseURL:BASE});const page=await context.newPage();try{
  const count=(await serverState(request)).requests.filter(row=>row.path==='/').length;await page.goto('/');
  await expect.poll(async()=>(await serverState(request)).requests.filter(row=>row.path==='/').length).toBeGreaterThanOrEqual(count+2);
  await expect.poll(async()=>{const value=await registration(page);return value.installing===null&&value.active===null;}).toBe(true);
  await expect.poll(async()=>Object.keys(await cacheInfo(page)).filter(name=>name.startsWith(PREFIX))).toEqual([]);expect((await registration(page)).controller).toBe(null);
  await record(page,request,testInfo);
 }finally{await context.close();}}
});

test('SW05 cold offline shell hides personal A until explicit unauthenticated local recovery',async({page,context,request},testInfo)=>{
 await control(request,{seed:{accountId:A,revision:3,snapshot:state()}});await boot(page);await expect(page.locator('.cloud-banner')).toContainText('Sincronizado');
 await page.evaluate(raw=>localStorage.setItem('folego-personal-v1',raw),JSON.stringify(state()));const cached=await page.evaluate(A=>localStorage.getItem(`folego-cloud-v2:${A}`),A);expect(cached).toContain(SECRET);
 await context.setOffline(true);await page.reload();await expect(page.locator('.cloud-banner')).toContainText('Sem conexão');await nav(page,'transactions');await expect(page.locator('#main')).not.toContainText(SECRET);await expect(page.locator('#modal')).not.toContainText(SECRET);
 await nav(page,'settings');await page.locator('[data-action="cloud-list-local"]').click();await page.getByRole('dialog').getByRole('button',{name:'Abrir cópia local',exact:true}).click();await expect(page.locator('.cloud-banner')).toContainText('Não autenticada');await nav(page,'transactions');await expect(page.locator('#main')).toContainText(SECRET);expect(await page.evaluate(A=>localStorage.getItem(`folego-cloud-v2:${A}`),A)).toBe(cached);
 await context.setOffline(false);expect((await serverState(request)).requests.filter(row=>row.method==='PUT')).toEqual([]);await record(page,request,testInfo);
});

test('SW06 uncertain operation survives offline cold reload and reconnect retries identical body once',async({page,context,request},testInfo)=>{
 await boot(page);await expect(page.locator('.cloud-banner')).toContainText('Sincronizado');await control(request,{dropAck:true});await page.getByRole('button',{name:'Novo movimento',exact:true}).click();const dialog=page.getByRole('dialog');await dialog.getByLabel('Descrição',{exact:true}).fill('QA_SW_UNCERTAIN_PENDING');await dialog.getByLabel('Valor (R$)',{exact:true}).fill('12,34');await dialog.getByRole('button',{name:'Salvar',exact:true}).click();await expect(dialog.getByRole('alert')).toContainText('cópia');
 const pendingKey=`folego-cloud-v2:${A}:pending`,raw=await page.evaluate(key=>localStorage.getItem(key),pendingKey);expect(raw).not.toBeNull();const operation=JSON.parse(JSON.parse(raw!).body);expect(operation).toMatchObject({expectedAccountId:A,baseRevision:0});expect(operation.mutationId).toMatch(/^[a-f0-9-]{36}$/);
 await context.setOffline(true);await page.reload();await expect(page.locator('.cloud-banner')).toContainText('Sem conexão');expect(await page.evaluate(key=>localStorage.getItem(key),pendingKey)).toBe(raw);
 await control(request,{dropAck:false});await context.setOffline(false);await page.reload();await expect(page.locator('.cloud-banner')).toContainText('pendente');expect(await page.evaluate(key=>localStorage.getItem(key),pendingKey)).toBe(raw);await nav(page,'settings');await page.locator('[data-action="cloud-refresh"]').click();await expect(page.locator('.cloud-banner')).toContainText(/Sincronizado|Salvo/);expect(await page.evaluate(key=>localStorage.getItem(key),pendingKey)).toBe(null);
 const remote=await serverState(request),puts=remote.requests.filter(row=>row.method==='PUT');expect(puts.length).toBeGreaterThanOrEqual(2);expect(new Set(puts.map(row=>row.bodyHash)).size).toBe(1);expect(new Set(puts.map(row=>row.mutationId))).toEqual(new Set([operation.mutationId]));expect(remote.accounts[A].revision).toBe(1);await record(page,request,testInfo);
});

test('SW07 SW08 natural waiting and activation preserve all pending/recovery bytes and foreign caches',async({context,request},testInfo)=>{
 let page=await context.newPage();await boot(page);await expect(page.locator('.cloud-banner')).toContainText('Sincronizado');const remote=await serverState(request),oldName=PREFIX+remote.artifacts.A.release,newName=PREFIX+remote.artifacts.B.release;
 const cacheA=await page.evaluate(A=>localStorage.getItem(`folego-cloud-v2:${A}`),A);expect(cacheA).not.toBeNull();
 const preserved={[`folego-cloud-v2:${A}`]:cacheA!,[`folego-cloud-v2:${B}`]:JSON.stringify({version:2,protocol:'v1',snapshot:{accountId:B,revision:7,snapshot:emptyState(),updatedAt:null}}),[`folego-cloud-v2:${A}:pending`]:JSON.stringify({version:2,protocol:'v1',body:JSON.stringify({expectedAccountId:A,baseRevision:0,mutationId:randomUUID(),snapshot:emptyState(),reason:'save'})}),[`folego-cloud-v2:${B}:pending`]:' { QA_B_PENDING_RAW ',[`folego-import-recovery-v1:${A}`]:'QA_RECOVERY_A_RAW'};
 await page.evaluate(async preserved=>{for(const [key,value]of Object.entries(preserved))localStorage.setItem(key,value);await(await caches.open('qa-foreign-cache')).put('/',new Response('FOREIGN_CACHE_SENTINEL'));for(const name of ['folego-cloud-v1','folego-cloud-v2'])await(await caches.open(name)).put('/legacy-shell',new Response('OLD_LEGACY_SHELL'));},preserved);
 await control(request,{release:'B'});await beginUpdate(page);await expect.poll(async()=>(await registration(page)).waiting).toBe('installed');expect((await registration(page)).active).toBe('activated');expect(Object.keys(await cacheInfo(page))).toContain(oldName);expect(Object.keys(await cacheInfo(page))).toContain(newName);
 expect(await page.evaluate(keys=>Object.fromEntries(keys.map(key=>[key,localStorage.getItem(key)])),Object.keys(preserved))).toEqual(preserved);await record(page,request,testInfo);
 page=await activateNaturally(page,context);await expect.poll(async()=>Object.keys(await cacheInfo(page)).includes(oldName)).toBe(false);const cache=await cacheInfo(page);expect(Object.keys(cache)).toContain(newName);expect(Object.keys(cache)).toContain('qa-foreign-cache');for(const name of ['folego-cloud-v1','folego-cloud-v2'])expect(Object.keys(cache)).not.toContain(name);expect(cache[newName].map(row=>new URL(row.url).pathname).sort()).toEqual([...remote.artifacts.B.paths].sort());expect(await page.evaluate(keys=>Object.fromEntries(keys.map(key=>[key,localStorage.getItem(key)])),Object.keys(preserved))).toEqual(preserved);
 await context.setOffline(true);await page.reload();await expect(page.locator('#main')).toBeVisible();await expect(page.locator('body')).not.toContainText('FOREIGN_CACHE_SENTINEL');await context.setOffline(false);expect((await serverState(request)).requests.filter(row=>row.method==='PUT')).toEqual([]);await record(page,request,testInfo);
});

test('SW09 incomplete B install leaves A intact offline; explicit retry can later activate B',async({context,request},testInfo)=>{
 let page=await context.newPage();await boot(page);const remote=await serverState(request),oldName=PREFIX+remote.artifacts.A.release,newName=PREFIX+remote.artifacts.B.release,before=await cacheInfo(page);
 await control(request,{release:'B',failAsset:'/assets/qa-release-B.txt',assetMode:'404'});await beginUpdate(page);await expect.poll(async()=>await page.evaluate(()=>(window as Window&{__qaSwEvents?:string[]}).__qaSwEvents??[])).toContain('redundant');expect((await registration(page)).waiting).toBe(null);expect((await cacheInfo(page))[oldName]).toEqual(before[oldName]);expect(Object.keys(await cacheInfo(page))).not.toContain(newName);
 await context.setOffline(true);await page.reload();await expect(page.locator('#main')).toBeVisible();expect((await cacheInfo(page))[oldName]).toEqual(before[oldName]);await context.setOffline(false);
 await control(request,{failAsset:null});await beginUpdate(page);await expect.poll(async()=>(await registration(page)).waiting).toBe('installed');page=await activateNaturally(page,context);await expect.poll(async()=>Object.keys(await cacheInfo(page)).includes(newName)).toBe(true);await record(page,request,testInfo);
});

test('SW minor browser-canonical reserved/space/Unicode asset URLs remain available offline',async({page,context,request},testInfo)=>{
 await boot(page);const paths=['/assets/qa@+$&,;=:[].js','/assets/space name.css','/assets/nested/qa-ç.js'];
 const hashes=await page.evaluate(async paths=>{const result=[];for(const raw of paths){const response=await fetch(raw,{cache:'no-store'});const digest=await crypto.subtle.digest('SHA-256',await response.arrayBuffer());result.push({url:new URL(raw,location.href).href,status:response.status,hash:Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')});}return result;},paths);
 for(const response of hashes)expect(response.status).toBe(200);
 const cached=(await cacheInfo(page))[(PREFIX+(await serverState(request)).artifacts.A.release)];for(const response of hashes)expect(cached).toContainEqual({url:response.url,sha256:response.hash});
 await context.setOffline(true);const offline=await page.evaluate(async paths=>{const result=[];for(const raw of paths){const response=await fetch(raw,{cache:'no-store'});const digest=await crypto.subtle.digest('SHA-256',await response.arrayBuffer());result.push({url:new URL(raw,location.href).href,status:response.status,hash:Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')});}return result;},paths);expect(offline).toEqual(hashes);await context.setOffline(false);await record(page,request,testInfo);
});

test('SW04 exact digest rejects unexpected no-store200 root even without private header',async({page,context,request},testInfo)=>{
 await boot(page);const before=await cacheInfo(page);await control(request,{rootMode:'unexpected200'});
 const network=await page.evaluate(async()=>{const response=await fetch('/',{cache:'no-store'});return {status:response.status,control:response.headers.get('Cache-Control'),body:await response.text()};});expect(network.status).toBe(200);expect(network.control).toBe('no-store');expect(network.body).toContain('NONPRIVATE_UNEXPECTED_ROOT_SENTINEL');expect(await cacheInfo(page)).toEqual(before);
 await context.setOffline(true);await page.reload();await expect(page.locator('#main')).toBeVisible();await expect(page.locator('body')).not.toContainText('NONPRIVATE_UNEXPECTED_ROOT_SENTINEL');expect(await cacheInfo(page)).toEqual(before);await context.setOffline(false);await record(page,request,testInfo);
});
