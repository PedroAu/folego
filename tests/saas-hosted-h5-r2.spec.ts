import AxeBuilder from '@axe-core/playwright';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import type {BrowserContext,Page,Request,Response,TestInfo} from '@playwright/test';
import {test,expect} from './helpers/saas-hosted-h5-r2-fixture.ts';
import type {H5} from './helpers/saas-hosted-h5-r2-fixture.ts';

const A='H5_SENTINEL_A',B='H5_SENTINEL_B',DRAFT='H5_PRIVATE_A_DRAFT',BPENDING='H5_PRIVATE_B_PENDING';
const ITEM='11111111-1111-4111-8111-111111111111';
const SNAPSHOT='/api/v1/finance/snapshot';
const LIFECYCLE_AUXILIARY_PATH='/__qa_lifecycle_auxiliary';
const LIFECYCLE_AUXILIARY_CSP="default-src 'none'; script-src 'none'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const cacheKey=(accountId:string)=>`folego-cloud-v2:${accountId}`;
const pendingKey=(accountId:string)=>`${cacheKey(accountId)}:pending`;
const recoveryKey=(accountId:string)=>`folego-cloud-recovery-v1:${accountId}`;
const stages={auth:1,item:1,'accounts:1':1,'accounts:2':1,'transactions:1':1,'transactions:final':1};
type Call={path:string;method:string;body:string|null};
type LifecycleEvent={type:string;trusted:boolean;visibility:string;focus:boolean;phase:string;eventTime:number};

function calls(page:Page){const result:Call[]=[];page.on('request',(request:Request)=>{const path=new URL(request.url()).pathname;if(path.startsWith('/api/'))result.push({path,method:request.method(),body:request.postData()});});return result;}
const puts=(observed:Call[])=>observed.filter(call=>call.path===SNAPSHOT&&call.method==='PUT');
async function raw(page:Page,key:string){return await page.evaluate(key=>localStorage.getItem(key),key);}
async function nav(page:Page,section:string){await page.locator(`[data-action="go-${section}"]:visible`).first().click();}
async function refresh(page:Page){await nav(page,'settings');await page.locator('[data-action="cloud-refresh"]').click();}
async function loaded(page:Page,h5:H5){await page.goto(h5.origin);await expect(page.locator('.cloud-banner')).toContainText('Sincronizado');}
async function visibleMarker(page:Page,marker:string){await nav(page,'transactions');await expect(page.locator('#main')).toContainText(marker);}
async function absentA(page:Page,cleanModal=true){
  for(const marker of [A,DRAFT,'Banco sintético','Conta sintética','Cartão sintético']){await expect(page.locator('#main')).not.toContainText(marker);await expect(page.locator('#modal')).not.toContainText(marker);}
  const values=await page.locator('input,textarea').evaluateAll(nodes=>nodes.map(node=>(node as HTMLInputElement).value).join('\n'));
  expect(values).not.toContain(A);expect(values).not.toContain(DRAFT);
  await expect(page.locator(`[data-action="sync-bank"][data-id="${ITEM}"]`)).toHaveCount(0);
  await expect(page.locator('.connection').filter({hasText:'Conexão 1'})).toHaveCount(0);
  if(await page.locator('#bank-owner-code').count())await expect(page.locator('#bank-owner-code')).not.toHaveValue('local_seedy');
  if(cleanModal)await expect(page.locator('#modal')).toBeEmpty();
  if(await page.locator('#search').count())await expect(page.locator('#search')).toHaveValue('');
}
async function layout(page:Page){
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  const boxes=await page.locator('dialog[open],dialog[open] input:not([hidden]),dialog[open] select,dialog[open] textarea').evaluateAll(nodes=>nodes.map(node=>{const r=node.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:innerWidth,height:innerHeight};}));
  for(const box of boxes){expect(box.left).toBeGreaterThanOrEqual(0);expect(box.right).toBeLessThanOrEqual(box.width);expect(box.top).toBeGreaterThanOrEqual(0);expect(box.bottom).toBeLessThanOrEqual(box.height);}
}
async function accessible(page:Page,label:string,info:TestInfo){
  await layout(page);const results=await new AxeBuilder({page}).analyze();
  await info.attach(`axe-${label}`,{body:JSON.stringify(results.violations),contentType:'application/json'});
  expect(results.violations,`Axe ${label}`).toEqual([]);
}
async function keyboardFocus(page:Page){
  await page.keyboard.press('Tab');
  expect(await page.evaluate(()=>{const element=document.activeElement;if(!(element instanceof HTMLElement))return false;const style=getComputedStyle(element),rect=element.getBoundingClientRect();return element!==document.body&&rect.width>0&&rect.height>0&&(style.outlineStyle!=='none'&&parseFloat(style.outlineWidth)>0||style.boxShadow!=='none');})).toBe(true);
}
async function edit(page:Page,marker:string,draft:string){
  await visibleMarker(page,marker);const editor=page.getByRole('button',{name:`Editar ${marker}`,exact:true});await editor.focus();await page.keyboard.press('Enter');
  const dialog=page.getByRole('dialog');await expect(dialog).toBeVisible();await dialog.getByLabel('Descrição',{exact:true}).fill(draft);await layout(page);return dialog;
}
async function save(page:Page){await page.getByRole('dialog').getByRole('button',{name:'Salvar',exact:true}).click();}
async function closeError(page:Page){await expect(page.getByRole('dialog').getByRole('alert')).not.toBeEmpty();await page.getByRole('dialog').getByRole('button',{name:'Cancelar',exact:true}).click();}
async function reconnectWhileModal(page:Page,context:BrowserContext){
  await expect(page.getByRole('dialog')).toBeVisible();
  const prefix='H5_READ_ONLY_ONLINE:';
  const observed=page.waitForEvent('console',{predicate:message=>message.text().startsWith(prefix),timeout:3000});observed.catch(()=>{});
  await page.evaluate(prefix=>window.addEventListener('online',event=>console.debug(prefix+JSON.stringify({trusted:event.isTrusted,online:navigator.onLine,modalOpen:document.querySelector<HTMLDialogElement>('#modal')!.open})),{once:true}),prefix);
  await context.setOffline(false);const event=JSON.parse((await observed).text().slice(prefix.length));
  expect(event).toEqual({trusted:true,online:true,modalOpen:true});
  await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  await expect(page.getByRole('dialog')).toBeVisible();await test.info().attach('real-online-while-modal',{body:JSON.stringify(event),contentType:'application/json'});
}
async function switchTo(page:Page,h5:H5,context:BrowserContext,label:'A'|'B'){
  const pending={A:await raw(page,pendingKey(h5.accounts.A)),B:await raw(page,pendingKey(h5.accounts.B))},observed=calls(page);
  const account=page.waitForResponse(async response=>new URL(response.url()).pathname==='/api/v1/account'&&response.status()===200&&(await response.json()).accountId===h5.accounts[label]);account.catch(()=>{});
  await h5.setSession(context,label);await refresh(page);await responseConsumed(await account);
  // Native lifecycle events may already bootstrap the destination; an intermediate banner is not the security contract.
  await expect(page.locator('.cloud-banner')).toContainText(/Sincronize com sua conta para consultar seus registros\.|Sincronizado|salvamento pendente/);
  if((await page.locator('.cloud-banner').textContent())!.includes('Sincronize com sua conta para consultar seus registros.'))await refresh(page);
  await expect(page.locator('.cloud-banner')).toContainText(/Sincronizado|salvamento pendente/);
  await expect(page.locator('#modal')).toBeEmpty();await visibleMarker(page,label==='A'?A:B);await expect(page.locator('#main')).not.toContainText(label==='A'?B:A);
  const values=await page.locator('input,textarea').evaluateAll(nodes=>nodes.map(node=>(node as HTMLInputElement).value).join('\n'));expect(values).not.toContain(label==='A'?BPENDING:DRAFT);
  expect(JSON.parse((await raw(page,cacheKey(h5.accounts[label])))!).snapshot.accountId).toBe(h5.accounts[label]);
  for(const who of ['A','B'] as const)expect(await raw(page,pendingKey(h5.accounts[who]))).toBe(pending[who]);expect(puts(observed)).toEqual([]);
}
async function makePendingB(page:Page,h5:H5,context:BrowserContext){
  await h5.setSession(context,'B');await loaded(page,h5);await edit(page,B,BPENDING);await context.setOffline(true);
  try{await save(page);await expect(page.getByRole('dialog').getByRole('alert')).not.toBeEmpty();const value=await raw(page,pendingKey(h5.accounts.B));expect(value).toContain(BPENDING);await reconnectWhileModal(page,context);await page.getByRole('dialog').getByRole('button',{name:'Cancelar',exact:true}).click();return value!;}
  finally{if(await page.evaluate(()=>!navigator.onLine))await context.setOffline(false);}
}
async function prepareAWithPendingB(page:Page,h5:H5,context:BrowserContext){const pending=await makePendingB(page,h5,context);await switchTo(page,h5,context,'A');await visibleMarker(page,A);return pending;}
async function bank(page:Page,imported=false){await nav(page,'banks');await expect(page.getByRole('button',{name:'Buscar movimentos',exact:true})).toBeEnabled();await expect(page.locator(`[data-action="sync-bank"][data-id="${ITEM}"]`)).toBeVisible();await expect(page.locator('.connection')).toContainText(imported?'Banco sintético':'Conexão 1');await page.locator('[data-action="bank-help"]').click();await expect(page.locator('#bank-owner-code')).toHaveValue('local_seedy');await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).not.toBeVisible();}
async function responseConsumed(response:Response){
  expect(await response.finished()).toBeNull();
  await response.frame().page().evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
}
async function realLifecycle(page:Page,context:BrowserContext,h5:H5,info:TestInfo,auxiliaryPath='/'){
  const events:LifecycleEvent[]=[],restoration:Record<string,unknown>={};
  const commands:{page:string;method:string;params:{enabled:boolean}}[]=[];
  const originalTimeOrigin=await page.evaluate(()=>performance.timeOrigin);
  const state=(target:Page)=>target.evaluate(()=>({visibility:document.visibilityState,focus:document.hasFocus()}));
  let auxiliary:Page|undefined,phase='sensor-installed';
  const navigateAuxiliary=async()=>{
    const response=await auxiliary!.goto(h5.origin+auxiliaryPath);
    const headers=await response?.allHeaders();
    restoration.auxiliaryDocument={url:auxiliary!.url(),status:response?.status(),contentType:headers?.['content-type'],csp:headers?.['content-security-policy'],cacheControl:headers?.['cache-control'],setCookiePresent:headers?.['set-cookie']!==undefined};
    if(auxiliaryPath===LIFECYCLE_AUXILIARY_PATH){
      expect(response?.status()).toBe(200);expect(headers?.['content-type']).toBe('text/html; charset=utf-8');expect(headers?.['content-security-policy']).toBe(LIFECYCLE_AUXILIARY_CSP);expect(headers?.['cache-control']).toBe('no-store');expect(headers?.['x-content-type-options']).toBe('nosniff');expect(headers?.['referrer-policy']).toBe('no-referrer');expect(headers?.['set-cookie']).toBeUndefined();expect(auxiliary!.url()).toBe(h5.origin+LIFECYCLE_AUXILIARY_PATH);expect(new URL(auxiliary!.url()).origin).toBe(h5.origin);
    }
  };
  if(context.browser()!.browserType().name()==='chromium'){
    auxiliary=await context.newPage();await navigateAuxiliary();
    restoration.before={original:await state(page),auxiliary:await state(auxiliary)};
    const sessions:import('@playwright/test').CDPSession[]=[];
    for(const [name,target] of [['original',page],['auxiliary',auxiliary]] as const){
      const session=await context.newCDPSession(target),command={page:name,method:'Emulation.setFocusEmulationEnabled' as const,params:{enabled:false}};
      await session.send(command.method,command.params);commands.push(command);sessions.push(session);
    }
    // The context owns these sessions until it closes; do not re-enable or force activity to manufacture an event.
    context.once('close',()=>{sessions.length=0;});
    restoration.after={original:await state(page),auxiliary:await state(auxiliary)};
  }
  const prefix='H5_READ_ONLY_LIFECYCLE:';
  const listener=(message:import('@playwright/test').ConsoleMessage)=>{if(message.text().startsWith(prefix))events.push({phase,...JSON.parse(message.text().slice(prefix.length))});};
  page.on('console',listener);
  // Only passive sensors after driver restoration; no global function, application import or lifecycle dispatch.
  await page.evaluate(prefix=>{const observe=(event:Event)=>console.debug(prefix+JSON.stringify({type:event.type,trusted:event.isTrusted,visibility:document.visibilityState,focus:document.hasFocus(),eventTime:performance.timeOrigin+event.timeStamp}));window.addEventListener('focus',observe);document.addEventListener('visibilitychange',observe);},prefix);
  if(!auxiliary)auxiliary=await context.newPage();
  try{
    if(!commands.length)await navigateAuxiliary();
    phase='auxiliary-activation';await auxiliary.bringToFront();restoration.underAuxiliary={original:await state(page),auxiliary:await state(auxiliary)};
    phase='original-activation';await page.bringToFront();
    await expect.poll(()=>events.filter(event=>event.phase==='original-activation'&&event.trusted&&event.visibility==='visible'&&event.focus&&(event.type==='focus'||event.type==='visibilitychange')).length,{timeout:1500}).toBeGreaterThan(0);
    expect(await page.evaluate(()=>document.visibilityState)).toBe('visible');expect(await page.evaluate(()=>document.hasFocus())).toBe(true);
    expect(await page.evaluate(()=>performance.timeOrigin)).toBe(originalTimeOrigin);restoration.returned={original:await state(page),auxiliary:await state(auxiliary)};
  }finally{
    phase='teardown';await info.attach('real-lifecycle-events',{body:JSON.stringify(events),contentType:'application/json'});
    await info.attach('native-focus-restoration',{body:JSON.stringify({commands,states:restoration,originalTimeOrigin,originalDocumentAlive:await page.locator('#main').count()===1}),contentType:'application/json'});
    page.off('console',listener);await auxiliary.close();
  }
  return events;
}
async function cloudBytes(page:Page){
  return await page.evaluate(()=>Object.fromEntries(Object.entries(localStorage).filter(([key])=>key.startsWith('folego-')).sort(([left],[right])=>left.localeCompare(right))));
}
async function editorView(page:Page){
  return await page.getByRole('dialog').evaluate(dialog=>({
    fields:Array.from(dialog.querySelectorAll<HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement>('input,select,textarea')).map(field=>({name:field.name,value:field.value,disabled:field.disabled})),
    buttons:Array.from(dialog.querySelectorAll<HTMLButtonElement>('button')).map(button=>({text:button.textContent,disabled:button.disabled})),
    active:document.activeElement instanceof HTMLElement?{tag:document.activeElement.tagName,id:document.activeElement.id,name:document.activeElement.getAttribute('name')}:null,
    selection:document.activeElement instanceof HTMLInputElement?{start:document.activeElement.selectionStart,end:document.activeElement.selectionEnd,direction:document.activeElement.selectionDirection}:null,
    html:dialog.innerHTML,
  }));
}
async function sameOwnerIdentity(page:Page,context:BrowserContext,h5:H5,info:TestInfo){
  const requests:Request[]=[],listen=(request:Request)=>{if(request.method()==='GET'&&new URL(request.url()).pathname==='/api/v1/account')requests.push(request);};
  page.on('request',listen);
  try{
    const events=await realLifecycle(page,context,h5,info,LIFECYCLE_AUXILIARY_PATH);
    const event=events.find(event=>event.phase==='original-activation'&&event.trusted&&event.visibility==='visible'&&event.focus&&(event.type==='focus'||event.type==='visibilitychange'))!;
    await expect.poll(()=>requests.filter(request=>request.timing().startTime>=event.eventTime).length).toBeGreaterThan(0);
    const request=requests.find(request=>request.timing().startTime>=event.eventTime)!,response=await request.response();expect(response).not.toBeNull();expect(response!.status()).toBe(200);expect((await response!.json()).accountId).toBe(h5.accounts.A);
    await responseConsumed(response!);
    await info.attach('same-owner-identity-correlation',{body:JSON.stringify({page:'original',path:new URL(request.url()).pathname,method:request.method(),requestStartTime:request.timing().startTime,eventTime:event.eventTime,status:response!.status(),accountId:h5.accounts.A,responseFinished:true,renderingOpportunity:'two animation frames'}),contentType:'application/json'});
  }finally{page.off('request',listen);}
}
function identityOnly(observed:Call[]){
  expect(observed.length).toBeGreaterThan(0);
  expect(observed.every(call=>call.method==='GET'&&['/api/capabilities','/api/v1/account'].includes(call.path)),'Original document performs identity reads only during same-owner lifecycle').toBe(true);
  expect(observed.some(call=>call.path==='/api/v1/account')).toBe(true);
}
async function representative(page:Page,info:TestInfo,label:string){if([390,1440].includes(info.project.use.viewport?.width??0))await page.screenshot({path:info.outputPath(`${label}.png`),fullPage:true});}

test.afterEach(async({h5})=>{expect(h5.requests.filter(call=>call.path.startsWith('/api/cloud')),'No legacy API fallback').toEqual([]);});

test('H5-00 client preflight uses capabilities → account → snapshot without legacy fallback',async({page,h5},info)=>{
  const observed=calls(page);await loaded(page,h5);await visibleMarker(page,A);
  expect(observed.filter(call=>call.method==='GET').map(call=>call.path).slice(0,3)).toEqual(['/api/capabilities','/api/v1/account',SNAPSHOT]);
  expect(puts(observed)).toEqual([]);expect(observed.some(call=>call.path.startsWith('/api/cloud'))).toBe(false);
  expect(h5.accounts.A).not.toBe(h5.accounts.B);await accessible(page,'loaded',info);await representative(page,info,'loaded');
});

for(const mode of ['online','offline'] as const)test(`H5-01 ${mode} cache cannot authenticate; explicit local recovery is unauthenticated`,async({page,context,h5},info)=>{
  const snapshot=await h5.snapshot('A'),cached=JSON.stringify({version:2,protocol:'v1',snapshot}),personal=JSON.stringify(snapshot.snapshot),legacy=JSON.stringify({userId:'synthetic-legacy-A',revision:1,snapshot:snapshot.snapshot,updatedAt:snapshot.updatedAt});
  const anonymous=await h5.createContext(page.context().browser()!);const cold=await anonymous.newPage();const observed=calls(cold);
  try{
    await cold.addInitScript(({accountId,cached,personal,legacy})=>{localStorage.setItem(`folego-cloud-v2:${accountId}`,cached);localStorage.setItem('folego-cloud-last-account-v2',accountId);localStorage.setItem('folego-personal-v1',personal);localStorage.setItem('folego-cloud-v1:synthetic-legacy-A',legacy);},{accountId:h5.accounts.A,cached,personal,legacy});
    await cold.goto(h5.origin);await expect(cold.locator('.cloud-banner')).toContainText(/Entre|autentic|conta/i);await absentA(cold);
    if(mode==='offline'){await anonymous.setOffline(true);await refresh(cold);await expect(cold.locator('.cloud-banner')).toContainText('Sem conexão');await absentA(cold);}
    await nav(cold,'settings');await cold.locator('[data-action="cloud-list-local"]').click();await accessible(cold,'blocked-local-copies',info);
    const open=cold.locator(`[data-action="cloud-open-local"][data-id="v1:${h5.accounts.A}"]`);await open.focus();await cold.keyboard.press('Enter');
    await expect(cold.getByRole('dialog')).not.toBeVisible();await expect(cold.locator('.cloud-banner')).toContainText('Não autenticada');await visibleMarker(cold,A);
    await edit(cold,A,DRAFT);await save(cold);await expect(cold.getByRole('dialog').getByRole('alert')).not.toBeEmpty();
    expect(puts(observed)).toEqual([]);expect(observed.some(call=>call.path.startsWith('/api/cloud'))).toBe(false);
    expect(await raw(cold,cacheKey(h5.accounts.A))).toBe(cached);expect(await raw(cold,'folego-personal-v1')).toBe(personal);expect(await raw(cold,'folego-cloud-v1:synthetic-legacy-A')).toBe(legacy);await layout(cold);
  }finally{await anonymous.close();await context.setOffline(false);}
});

test('H5-02 submitting A editor under session B erases A before any PUT',async({page,context,h5},info)=>{
  const observed=calls(page),before=await h5.fixture.observe();await loaded(page,h5);await edit(page,A,DRAFT);
  const cached=await raw(page,cacheKey(h5.accounts.A));await h5.setSession(context,'B');await save(page);
  await expect(page.getByRole('dialog')).not.toBeVisible();await absentA(page);await refresh(page);await expect(page.locator('.cloud-banner')).toContainText('Sincronizado');await visibleMarker(page,B);await absentA(page);
  expect(puts(observed)).toEqual([]);expect((await h5.fixture.observe()).financial).toEqual(before.financial);expect(await raw(page,cacheKey(h5.accounts.A))).toBe(cached);expect(await raw(page,cacheKey(h5.accounts.B))).not.toContain(A);
  await edit(page,B,'H5_B_EDITOR');await keyboardFocus(page);await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).not.toBeVisible();await accessible(page,'B',info);
});

test('H5-03 late real GET A cannot alter B cache, pending or status',async({page,context,h5},info)=>{
  const observed=calls(page),pending=await prepareAWithPendingB(page,h5,context),before=await h5.fixture.observe();await nav(page,'settings');
  const delayed=page.waitForRequest(request=>new URL(request.url()).pathname===SNAPSHOT&&request.method()==='GET');delayed.catch(()=>{});const barrier=h5.fixture.holdAppResponse('snapshot-read');
  try{await page.locator('[data-action="cloud-refresh"]').click();const oldRequest=await delayed;await barrier.entered;await h5.setSession(context,'B');await page.locator('[data-action="cloud-refresh"]').click();await expect(page.locator('.cloud-banner')).toContainText('salvamento pendente');
    const cache=await raw(page,cacheKey(h5.accounts.B)),status=await page.locator('.cloud-banner').textContent();await barrier.release();const oldResponse=await oldRequest.response();expect(oldResponse).not.toBeNull();expect((await oldResponse!.json()).accountId).toBe(h5.accounts.A);expect(JSON.stringify(await oldResponse!.json())).toContain(A);await responseConsumed(oldResponse!);
    await expect(page.locator('.cloud-banner')).toHaveText(status!);await absentA(page);expect(await raw(page,pendingKey(h5.accounts.B))).toBe(pending);expect(await raw(page,cacheKey(h5.accounts.B))).toBe(cache);
    expect(puts(observed)).toEqual([]);expect((await h5.fixture.observe()).financial).toEqual(before.financial);await accessible(page,'B-conflict',info);
  }finally{await barrier.release();}
});

test('H5-04 suspension returns real 403, clears A and preserves local bytes',async({page,context,h5},info)=>{
  const observed=calls(page);await loaded(page,h5);await visibleMarker(page,A);const cached=await raw(page,cacheKey(h5.accounts.A)),before=await h5.fixture.observe();
  await h5.fixture.setAccountStatus('A','suspended');const response=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/capabilities'&&response.status()===403);await refresh(page);expect((await (await response).json()).error.code).toBe('ACCOUNT_FORBIDDEN');
  await absentA(page);expect(await raw(page,cacheKey(h5.accounts.A))).toBe(cached);expect(puts(observed)).toEqual([]);expect((await h5.fixture.observe()).financial).toEqual(before.financial);await accessible(page,'suspended',info);
  await h5.setSession(context,'B');await refresh(page);await expect(page.locator('.cloud-banner')).toContainText('Sincronizado');await visibleMarker(page,B);await absentA(page);
});

test('H5-05 lost ACK retains exact A operation through B; explicit replay has one receipt',async({page,context,h5},info)=>{
  const observed=calls(page);await loaded(page,h5);await edit(page,A,DRAFT);
  const initial=await h5.snapshot('A'),b=await h5.snapshot('B'),pendingB=await raw(page,pendingKey(h5.accounts.B));
  const barrier=h5.fixture.holdAppResponse('snapshot-write');let recovery:Page|undefined;
  try{
    await save(page);await barrier.entered;const committed=await h5.snapshot('A');
    expect(committed.revision).toBe(initial.revision+1);expect(committed.snapshot!.transactions[0].description).toBe(DRAFT);
    const receipt=await h5.fixture.observe(),pending=await raw(page,pendingKey(h5.accounts.A)),body=puts(observed).at(-1)!.body;
    expect(pending).toContain(DRAFT);expect(JSON.parse(pending!).body).toBe(body);
    // Real client interruption after commit and before ACK. H5-09/10 retain their live original document.
    await page.close();await barrier.drop();await h5.setSession(context,'B');recovery=await context.newPage();const recoveredCalls=calls(recovery);
    await loaded(recovery,h5);await visibleMarker(recovery,B);await absentA(recovery);
    expect(await raw(recovery,pendingKey(h5.accounts.A))).toBe(pending);expect(await raw(recovery,pendingKey(h5.accounts.B))).toBe(pendingB);
    expect(await raw(recovery,cacheKey(h5.accounts.B))).not.toContain(A);expect(await h5.snapshot('B')).toEqual(b);
    expect(puts(observed)).toHaveLength(1);expect(puts(recoveredCalls)).toEqual([]);
    await info.attach('lost-ack-client-interruption',{body:JSON.stringify({committedRevision:committed.revision,originalDocumentClosedBeforeDrop:true,sameBrowserContext:true,pendingAExact:true,pendingBExact:true,putWhileB:0}),contentType:'application/json'});
    await h5.setSession(context,'A');await refresh(recovery);await expect(recovery.locator('.cloud-banner')).toContainText('salvamento pendente');
    expect(await raw(recovery,pendingKey(h5.accounts.A))).toBe(pending);await refresh(recovery);await expect(recovery.locator('.cloud-banner')).toContainText('Sincronizado');
    expect(await raw(recovery,pendingKey(h5.accounts.A))).toBeNull();expect(await raw(recovery,pendingKey(h5.accounts.B))).toBe(pendingB);
    expect([...puts(observed),...puts(recoveredCalls)].map(call=>call.body)).toEqual([body,body]);
    expect(await h5.snapshot('A')).toEqual(committed);expect((await h5.fixture.observe()).financial).toEqual(receipt.financial);expect(await h5.snapshot('B')).toEqual(b);
  }finally{await barrier.release();if(recovery)await recovery.close();}
});

test('H5-06 stale UI conflict preserves exact recovery; cleanup requires saved-file proof',async({page,browser,h5},info)=>{
  await loaded(page,h5);await edit(page,A,DRAFT);const second=await h5.createContext(browser,'A');const writer=await second.newPage();
  try{await loaded(writer,h5);await edit(writer,A,'H5_REMOTE_A_NEW');await save(writer);await expect(writer.getByRole('dialog')).not.toBeVisible();const before=await h5.fixture.observe();const conflict=page.waitForResponse(response=>new URL(response.url()).pathname===SNAPSHOT&&response.request().method()==='PUT'&&response.status()===409);await save(page);await conflict;await closeError(page);const pending=await raw(page,pendingKey(h5.accounts.A));expect(pending).toContain(DRAFT);await nav(page,'settings');
    await page.locator('[data-action="cloud-load"]').click();await accessible(page,'recovery-confirm',info);await keyboardFocus(page);await page.getByRole('dialog').getByRole('button',{name:'Cancelar',exact:true}).click();expect(await raw(page,pendingKey(h5.accounts.A))).toBe(pending);expect((await h5.fixture.observe()).financial).toEqual(before.financial);
    // Declared occupied recovery slot is local storage test mass, never an authenticated snapshot.
    const slot=recoveryKey(h5.accounts.A),occupied='{"h5":"occupied-different-recovery"}';await page.evaluate(({slot,occupied})=>localStorage.setItem(slot,occupied),{slot,occupied});await page.locator('[data-action="cloud-load"]').click();await page.getByRole('dialog').getByRole('button',{name:'Confirmar',exact:true}).click();await expect(page.getByRole('dialog').getByRole('alert')).toContainText('backup diferente');expect(await raw(page,pendingKey(h5.accounts.A))).toBe(pending);expect(await raw(page,slot)).toBe(occupied);await page.getByRole('dialog').getByRole('button',{name:'Cancelar',exact:true}).click();
    const clean=async(key:string,expected:string,remove:boolean)=>{await page.locator('[data-action="recovery-list"]').click();await page.locator(`[data-action="recovery-review"][data-id="${key}"]`).click();const dialog=page.getByRole('dialog'),removeButton=dialog.getByRole('button',{name:'Remover cópia local conferida',exact:true});await expect(removeButton).toBeDisabled();const download=page.waitForEvent('download');await dialog.getByRole('button',{name:'Baixar backup preservado',exact:true}).click();const file=await download;expect(await readFile((await file.path())!,'utf8')).toBe(expected);await page.locator('#recovery-proof').setInputFiles({name:'wrong.json',mimeType:'application/json',buffer:Buffer.from('x'.repeat(Buffer.byteLength(expected)))});await expect(removeButton).toBeDisabled();expect(await raw(page,key)).toBe(expected);await page.locator('#recovery-proof').setInputFiles({name:'saved.json',mimeType:'application/json',buffer:Buffer.from(expected)});await expect(removeButton).toBeEnabled();await removeButton.click();expect(await raw(page,key)).toBe(expected);await page.getByRole('dialog').getByRole('button',{name:'Cancelar',exact:true}).click();expect(await raw(page,key)).toBe(expected);if(remove){await page.locator('[data-action="recovery-list"]').click();await page.locator(`[data-action="recovery-review"][data-id="${key}"]`).click();await page.locator('#recovery-proof').setInputFiles({name:'saved.json',mimeType:'application/json',buffer:Buffer.from(expected)});await page.getByRole('dialog').getByRole('button',{name:'Remover cópia local conferida',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Confirmar',exact:true}).click();await expect(page.getByRole('dialog')).not.toBeVisible();expect(await raw(page,key)).toBeNull();}};
    await clean(slot,occupied,true);expect(await raw(page,pendingKey(h5.accounts.A))).toBe(pending);await page.locator('[data-action="cloud-load"]').click();await page.getByRole('dialog').getByRole('button',{name:'Confirmar',exact:true}).click();await expect(page.getByRole('dialog')).not.toBeVisible();expect(await raw(page,slot)).toBe(pending);expect(await raw(page,pendingKey(h5.accounts.A))).toBeNull();expect((await h5.fixture.observe()).financial).toEqual(before.financial);await clean(slot,pending!,true);await layout(page);
  }finally{await second.close();}
});

test('H5-07 explicit bank import uses real adapter provenance and v1 A PUT',async({page,h5},info)=>{
  const observed=calls(page);await loaded(page,h5);const initial=await h5.snapshot('A'),b=await h5.snapshot('B');await bank(page);await accessible(page,'banks',info);await keyboardFocus(page);expect(observed.filter(call=>call.path==='/api/bank/sync')).toEqual([]);expect(puts(observed)).toEqual([]);const before=await h5.fixture.observe();expect(before.counters.provider.total).toBe(0);
  await page.getByRole('button',{name:'Buscar movimentos',exact:true}).click();await expect(page.locator('.cloud-banner')).toContainText('Salvo na nuvem');const after=await h5.snapshot('A'),bankRows=after.snapshot!.transactions.filter((tx:{source:string})=>tx.source==='bank');expect(bankRows).toEqual([{id:'pluggy:movement-qa',accountId:'account-qa',description:'Despesa sintética',amountCents:1234,type:'expense',date:'2026-10-13',category:'Importado',source:'bank'}]);expect(after.revision).toBe(initial.revision+1);expect(after.snapshot!.connections).toHaveLength(1);expect(after.snapshot!.connections[0].itemId).toBe(ITEM);expect(after.snapshot!.connections[0].lastSyncedAt).toBeTruthy();
  const sync=observed.filter(call=>call.path==='/api/bank/sync');expect(sync).toHaveLength(1);expect(JSON.parse(sync[0].body!)).toEqual({itemId:ITEM,expectedUserId:'local_seedy',expectedAccountId:h5.accounts.A});expect(puts(observed)).toHaveLength(1);const body=JSON.parse(puts(observed)[0].body!);expect(body.expectedAccountId).toBe(h5.accounts.A);expect(body.expectedUserId).toBeUndefined();const audit=await h5.fixture.observe();expect(audit.counters.provider.stages).toEqual(stages);expect(audit.counters.provider.total).toBe(6);expect(audit.counters.provider.followAttempts).toBe(0);expect(audit.counters.realNetwork).toBe(0);expect(await h5.snapshot('B')).toEqual(b);
  await page.reload();await expect(page.locator('.cloud-banner')).toContainText('Sincronizado');await bank(page,true);expect(await h5.snapshot('A')).toEqual(after);await representative(page,info,'bank-imported');
});

for(const fault of ['suspension','rebind'] as const)test(`H5-08 ${fault} during final provider page rejects without partial import`,async({page,context,h5},info)=>{
  const observed=calls(page);await loaded(page,h5);await bank(page);const before=await h5.fixture.observe(),responsesBefore=h5.fixture.observeBankResponses(),b=await h5.snapshot('B'),barrier=h5.fixture.holdProvider('transactions:final');
  try{
    const result=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/bank/sync');
    await page.getByRole('button',{name:'Buscar movimentos',exact:true}).click();await barrier.entered;
    if(fault==='suspension')await h5.fixture.setAccountStatus('A','suspended');else await h5.fixture.rebindIdentity('A','B');
    await barrier.release();const response=await result,status=fault==='suspension'?403:503;expect(response.status()).toBe(status);
    // The 403 client branch stops at headers. Observe the exact same RPC payload without changing its consumption.
    const expectedBytes=Buffer.from(JSON.stringify({message:fault==='suspension'?'Esta conta não permite a consulta bancária.':'A consulta bancária não foi concluída. Seus dados foram preservados.'}));
    const responsesAfter=h5.fixture.observeBankResponses();
    expect(responsesAfter.total).toBe(responsesBefore.total+1);
    expect(responsesAfter.responses.filter(record=>record.sequence>responsesBefore.total)).toEqual([{sequence:responsesBefore.total+1,accountLabel:'A',status,bytes:expectedBytes.byteLength,sha256:createHash('sha256').update(expectedBytes).digest('hex')}]);
    await info.attach('bank-response-boundary-observation',{body:JSON.stringify({beforeTotal:responsesBefore.total,after:responsesAfter,expectedStatus:status,expectedBytes:expectedBytes.byteLength,expectedSha256:createHash('sha256').update(expectedBytes).digest('hex'),bodyEvidence:'same RPC payload at Node boundary'}),contentType:'application/json'});
    expect(observed.filter(call=>call.path==='/api/bank/sync').map(call=>call.method)).toEqual(['POST']);
    if(fault==='suspension'){await expect(page.locator('.cloud-banner')).toContainText('Sincronize com sua conta para consultar seus registros.');await absentA(page);}
    else{expect(JSON.stringify(await response.json())).not.toContain('Despesa sintética');await responseConsumed(response);await expect(page.getByRole('alert')).toContainText('A consulta bancária não foi concluída. Seus dados foram preservados.');await expect(page.getByRole('button',{name:'Buscar movimentos',exact:true})).toBeEnabled();}
    expect(puts(observed)).toEqual([]);expect(await raw(page,pendingKey(h5.accounts.A))).toBeNull();const after=await h5.fixture.observe();
    expect(after.financial).toEqual(before.financial);expect(after.counters.provider.stages).toEqual(stages);expect(after.counters.provider.total).toBe(6);expect(after.counters.provider.followAttempts).toBe(0);expect(after.counters.realNetwork).toBe(0);expect(await h5.snapshot('B')).toEqual(b);
    await h5.setSession(context,'B');await refresh(page);if((await page.locator('.cloud-banner').textContent())?.includes('Sincronize com sua conta para consultar seus registros.'))await refresh(page);
    await expect(page.locator('.cloud-banner')).toContainText('Sincronizado');await visibleMarker(page,B);await absentA(page);await nav(page,'banks');await absentA(page);
  }finally{await barrier.release();}
});

for(const operation of ['put','bank'] as const)test(`H5-${operation==='put'?'09':'10'} ${operation} inflight detects real session event before old result is released`,async({page,context,h5},info)=>{
  const observed=calls(page),pending=await prepareAWithPendingB(page,h5,context),b=await h5.snapshot('B');
  if(operation==='put')await edit(page,A,DRAFT);else await bank(page);
  const delayed=page.waitForResponse(response=>new URL(response.url()).pathname===(operation==='put'?SNAPSHOT:'/api/bank/sync')&&response.request().method()===(operation==='put'?'PUT':'POST'));delayed.catch(()=>{});const barrier=operation==='put'?h5.fixture.holdAppResponse('snapshot-write'):h5.fixture.holdProvider('transactions:final');
  try{
    if(operation==='put')await save(page);else await page.getByRole('button',{name:'Buscar movimentos',exact:true}).click();await barrier.entered;
    const committed=operation==='put'?await h5.snapshot('A'):null,baseline=await h5.fixture.observe();if(committed)expect(committed.snapshot!.transactions[0].description).toBe(DRAFT);
    await h5.setSession(context,'B');await realLifecycle(page,context,h5,info);
    // This assertion deliberately exposes the known busy/modal lifecycle gap. Never release first to make it pass.
    await expect(page.locator('.cloud-banner'),'B must be bootstrapped in the original live document before release').toContainText('salvamento pendente',{timeout:1500});await absentA(page);expect(await raw(page,pendingKey(h5.accounts.B))).toBe(pending);
    const status=await page.locator('.cloud-banner').textContent(),cache=await raw(page,cacheKey(h5.accounts.B)),count=puts(observed).length;await edit(page,B,'H5_B_EDITOR_INFLIGHT');await barrier.release();const oldResponse=await delayed;expect(oldResponse.status()).toBe(200);await responseConsumed(oldResponse);
    await expect(page.locator('.cloud-banner')).toHaveText(status!);await expect(page.getByRole('dialog')).toBeVisible();await expect(page.getByRole('dialog').getByLabel('Descrição',{exact:true})).toHaveValue('H5_B_EDITOR_INFLIGHT');await absentA(page,false);expect(await raw(page,pendingKey(h5.accounts.B))).toBe(pending);expect(await raw(page,cacheKey(h5.accounts.B))).toBe(cache);expect(puts(observed)).toHaveLength(count);expect(await h5.snapshot('B')).toEqual(b);expect((await h5.fixture.observe()).financial).toEqual(baseline.financial);if(committed)expect(await h5.snapshot('A')).toEqual(committed);
  }finally{await barrier.release();}
});

test('H5-11 same owner real lifecycle preserves the live editor, selection and every local namespace',async({page,context,h5},info)=>{
  const observed=calls(page);await prepareAWithPendingB(page,h5,context);const dialog=await edit(page,A,DRAFT);
  await dialog.locator('[name="amount"]').fill('45,67');await dialog.locator('[name="type"]').selectOption('expense');await dialog.locator('[name="category"]').selectOption('Alimentação');await dialog.locator('[name="date"]').fill('2026-10-19');
  const description=dialog.getByLabel('Descrição',{exact:true});await description.focus();await page.keyboard.press('End');for(let index=0;index<3;index++)await page.keyboard.press('Shift+ArrowLeft');
  const element=await description.elementHandle(),form=await dialog.locator('form').elementHandle(),view=await editorView(page),bytes=await cloudBytes(page),status=await page.locator('.cloud-banner').textContent(),main=await page.locator('#main').innerHTML(),a=await h5.snapshot('A'),b=await h5.snapshot('B'),baseline=await h5.fixture.observe(),offset=observed.length;
  expect(view.selection!.end!-view.selection!.start!).toBe(3);expect(await raw(page,pendingKey(h5.accounts.B))).toContain(BPENDING);
  await sameOwnerIdentity(page,context,h5,info);
  await expect(dialog).toBeVisible();expect(await element!.evaluate(input=>input.isConnected&&document.activeElement===input)).toBe(true);expect(await form!.evaluate(form=>form.isConnected)).toBe(true);
  expect(await editorView(page)).toEqual(view);await expect(page.locator('.cloud-banner')).toHaveText(status!);expect(await page.locator('#main').innerHTML()).toBe(main);expect(await cloudBytes(page)).toEqual(bytes);
  identityOnly(observed.slice(offset));expect(puts(observed)).toEqual([]);expect(await h5.snapshot('A')).toEqual(a);expect(await h5.snapshot('B')).toEqual(b);expect((await h5.fixture.observe()).financial).toEqual(baseline.financial);await layout(page);
});

test('H5-12 same owner real lifecycle preserves held PUT pending and lets its real ACK complete',async({page,context,h5},info)=>{
  const observed=calls(page);await prepareAWithPendingB(page,h5,context);await edit(page,A,DRAFT);const initial=await h5.snapshot('A'),b=await h5.snapshot('B'),before=await h5.fixture.observe(),barrier=h5.fixture.holdAppResponse('snapshot-write');
  const delayed=page.waitForResponse(response=>new URL(response.url()).pathname===SNAPSHOT&&response.request().method()==='PUT');delayed.catch(()=>{});
  try{
    await save(page);await barrier.entered;const committed=await h5.snapshot('A'),baseline=await h5.fixture.observe(),pending=await raw(page,pendingKey(h5.accounts.A)),bytes=await cloudBytes(page),view=await editorView(page),status=await page.locator('.cloud-banner').textContent(),form=await page.getByRole('dialog').locator('form').elementHandle(),offset=observed.length;
    expect(committed.revision).toBe(initial.revision+1);expect(committed.snapshot!.transactions[0].description).toBe(DRAFT);expect(puts(observed)).toHaveLength(1);expect(baseline.financial.tables.account_history.count).toBe(before.financial.tables.account_history.count!+1);expect(baseline.financial.tables.account_mutations.count).toBe(before.financial.tables.account_mutations.count!+1);
    const body=puts(observed)[0].body!,operation=JSON.parse(body);expect(JSON.parse(pending!).body).toBe(body);expect(operation.baseRevision).toBe(initial.revision);expect(operation.mutationId).toBeTruthy();expect(operation.expectedAccountId).toBe(h5.accounts.A);expect(status).toContain('Salvando no seu banco privado');await expect(page.getByRole('dialog').getByRole('button',{name:'Salvar',exact:true})).toBeDisabled();
    await sameOwnerIdentity(page,context,h5,info);
    await expect(page.getByRole('dialog')).toBeVisible();expect(await form!.evaluate(form=>form.isConnected)).toBe(true);expect(await editorView(page)).toEqual(view);await expect(page.locator('.cloud-banner')).toHaveText(status!);expect(await cloudBytes(page)).toEqual(bytes);expect(await raw(page,pendingKey(h5.accounts.A))).toBe(pending);expect(puts(observed).map(call=>call.body)).toEqual([body]);identityOnly(observed.slice(offset));expect((await h5.fixture.observe()).financial).toEqual(baseline.financial);
    await barrier.release();const response=await delayed;expect(response.status()).toBe(200);expect(await response.json()).toEqual(committed);await responseConsumed(response);
    await expect(page.getByRole('dialog')).not.toBeVisible();await expect(page.locator('.cloud-banner')).toContainText(`Salvo na nuvem · versão ${committed.revision}`);await visibleMarker(page,DRAFT);
    expect(await raw(page,pendingKey(h5.accounts.A))).toBeNull();expect(await raw(page,pendingKey(h5.accounts.B))).toBe(bytes[pendingKey(h5.accounts.B)]);expect(await raw(page,cacheKey(h5.accounts.B))).toBe(bytes[cacheKey(h5.accounts.B)]);
    const expectedBytes={...bytes,[cacheKey(h5.accounts.A)]:JSON.stringify({version:2,protocol:'v1',snapshot:committed})};delete expectedBytes[pendingKey(h5.accounts.A)];expect(await cloudBytes(page)).toEqual(expectedBytes);
    expect(puts(observed).map(call=>call.body)).toEqual([body]);expect(await h5.snapshot('A')).toEqual(committed);expect(await h5.snapshot('B')).toEqual(b);expect((await h5.fixture.observe()).financial).toEqual(baseline.financial);await layout(page);
  }finally{await barrier.release();}
});

test('H5-13 same owner real lifecycle preserves a bank operation and its normal import',async({page,context,h5},info)=>{
  const observed=calls(page);await prepareAWithPendingB(page,h5,context);await bank(page);const a=await h5.snapshot('A'),b=await h5.snapshot('B'),barrier=h5.fixture.holdProvider('transactions:final');
  const delayed=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/bank/sync'&&response.request().method()==='POST');delayed.catch(()=>{});
  try{
    await page.getByRole('button',{name:'Buscar movimentos',exact:true}).click();await barrier.entered;
    const bytes=await cloudBytes(page),status=await page.locator('.cloud-banner').textContent(),main=await page.locator('#main').innerHTML(),baseline=await h5.fixture.observe(),offset=observed.length;
    await expect(page.getByRole('button',{name:'Buscar movimentos',exact:true})).toBeDisabled();await expect(page.locator('#main')).toContainText('Consultando o serviço bancário');expect(puts(observed)).toEqual([]);
    await sameOwnerIdentity(page,context,h5,info);
    await expect(page.getByRole('button',{name:'Buscar movimentos',exact:true})).toBeDisabled();await expect(page.locator(`[data-action="sync-bank"][data-id="${ITEM}"]`)).toBeVisible();await expect(page.locator('.connection')).toContainText('Conexão 1');expect(await page.locator('#main').innerHTML()).toBe(main);await expect(page.locator('.cloud-banner')).toHaveText(status!);expect(await cloudBytes(page)).toEqual(bytes);identityOnly(observed.slice(offset));expect(puts(observed)).toEqual([]);expect((await h5.fixture.observe()).financial).toEqual(baseline.financial);
    await barrier.release();const response=await delayed;expect(response.status()).toBe(200);expect((await response.json()).accountId).toBe(h5.accounts.A);await responseConsumed(response);await expect(page.locator('.cloud-banner')).toContainText('Salvo na nuvem');
    const after=await h5.snapshot('A');expect(after.revision).toBe(a.revision+1);expect(after.snapshot!.transactions.filter(tx=>tx.source==='bank')).toEqual([{id:'pluggy:movement-qa',accountId:'account-qa',description:'Despesa sintética',amountCents:1234,type:'expense',date:'2026-10-13',category:'Importado',source:'bank'}]);expect(after.snapshot!.connections).toHaveLength(1);expect(after.snapshot!.connections[0].itemId).toBe(ITEM);expect(after.snapshot!.connections[0].lastSyncedAt).toBeTruthy();
    expect(observed.filter(call=>call.path==='/api/bank/sync').map(call=>({method:call.method,body:JSON.parse(call.body!)}))).toEqual([{method:'POST',body:{itemId:ITEM,expectedUserId:'local_seedy',expectedAccountId:h5.accounts.A}}]);expect(puts(observed)).toHaveLength(1);expect(JSON.parse(puts(observed)[0].body!).expectedAccountId).toBe(h5.accounts.A);
    const audit=await h5.fixture.observe();expect(audit.counters.provider.stages).toEqual(stages);expect(audit.counters.provider.total).toBe(6);expect(audit.counters.provider.followAttempts).toBe(0);expect(audit.counters.realNetwork).toBe(0);expect(await h5.snapshot('B')).toEqual(b);expect(await raw(page,pendingKey(h5.accounts.A))).toBeNull();expect(await raw(page,pendingKey(h5.accounts.B))).toBe(bytes[pendingKey(h5.accounts.B)]);expect(await raw(page,cacheKey(h5.accounts.B))).toBe(bytes[cacheKey(h5.accounts.B)]);await bank(page,true);await layout(page);
  }finally{await barrier.release();}
});
