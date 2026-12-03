import {test,expect} from '@playwright/test';
import type {Page} from '@playwright/test';
import {emptyState} from '../src/core.ts';
const A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',B='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',ITEM='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const SECRET='QA_PRIVATE_A_MOVEMENT',DRAFT='QA_PRIVATE_A_FORM',BANK='QA_WRONG_B_BANK_RESULT';
const state=(description:string)=>({...emptyState(),transactions:[{id:'qa-only',description,amountCents:1234,type:'expense',date:'2026-10-20',category:'Outros',source:'manual'}]});
const envelope=(accountId:string)=>({accountId,revision:1,snapshot:state(accountId===A?SECRET:'QA_PUBLIC_B_MOVEMENT'),updatedAt:'2026-10-20T12:00:00Z'});
async function nav(page:Page,section:string){await page.locator(`[data-action="go-${section}"]:visible`).first().click();}
async function checkLayout(page:Page){expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}
async function privateAbsent(page:Page){
 await expect(page.locator('#main')).not.toContainText(SECRET);await expect(page.locator('#modal')).not.toContainText(SECRET);
 expect(await page.locator('input,textarea').evaluateAll(nodes=>nodes.map(node=>(node as HTMLInputElement).value).join('\n'))).not.toContain(DRAFT);
 expect(await page.locator('input,textarea').evaluateAll(nodes=>nodes.map(node=>(node as HTMLInputElement).value).join('\n'))).not.toContain(SECRET);
}
async function fixture(page:Page,{offline=false}={}){
 let owner=A;const calls:{path:string;method:string;body:string|null}[]=[],unexpected:string[]=[];
 // Intercept every request, forbid external traffic and unknown API fallback. No personal proxy exists in QA Vite config.
 await page.route('**/*',async route=>{const req=route.request(),url=new URL(req.url());
  if(url.origin!=='http://127.0.0.1:5189'){unexpected.push(req.url());await route.abort('blockedbyclient');return;}
  if(!url.pathname.startsWith('/api/')){await route.continue();return;}
  calls.push({path:url.pathname,method:req.method(),body:req.postData()});
  const fulfill=(body:unknown,status=200)=>route.fulfill({status,contentType:'application/json',headers:{'Cache-Control':'private, no-store'},body:JSON.stringify(body)});
  if(url.pathname==='/api/capabilities'){if(offline)await route.abort('internetdisconnected');else await fulfill({version:1,financeApi:'v1'});return;}
  if(url.pathname==='/api/v1/account'){await fulfill({accountId:owner,status:'active'});return;}
  if(url.pathname==='/api/v1/finance/snapshot'&&req.method()==='GET'){await fulfill(envelope(owner));return;}
  if(url.pathname==='/api/bank/status'){await fulfill({userId:'synthetic-owner',accountId:owner,configured:true,missingKeys:[],connections:[{itemId:ITEM,institution:'QA_BANK_A',status:'UPDATED'}]});return;}
  if(url.pathname==='/api/bank/sync'){const body=req.postDataJSON();expect(body.expectedAccountId).toBe(A);expect(body.expectedUserId).toBe('synthetic-owner');await fulfill({userId:'synthetic-owner',accountId:B,itemId:ITEM,institution:'QA_BANK_A',status:'UPDATED',lastSyncedAt:'2026-10-20T12:00:00Z',transactions:state(BANK).transactions});return;}
  unexpected.push(`${req.method()} ${url.pathname}`);await fulfill({error:{message:'Unexpected synthetic endpoint'}},500);
 });
 return {calls,unexpected,setOwner(value:string){owner=value;}};
}

test('cold opening keeps personal/cache A invisible until explicit unauthenticated recovery',async({page},testInfo)=>{
 const f=await fixture(page,{offline:true});const cached=JSON.stringify({version:2,protocol:'v1',snapshot:envelope(A)}),personal=JSON.stringify(state(SECRET));
 await page.addInitScript(({cached,personal,A})=>{localStorage.setItem('folego-personal-v1',personal);localStorage.setItem(`folego-cloud-v2:${A}`,cached);localStorage.setItem('folego-cloud-last-account-v2',A);},{cached,personal,A});
 await page.goto('/browser.html');await expect(page.locator('.cloud-banner')).toContainText('Sem conexão');await privateAbsent(page);await checkLayout(page);
 await nav(page,'transactions');await privateAbsent(page);await nav(page,'settings');await privateAbsent(page);
 await page.locator('[data-action="cloud-list-local"]').click();await expect(page.getByRole('dialog')).toBeVisible();
 const open=page.getByRole('dialog').getByRole('button',{name:'Abrir cópia local',exact:true});await open.focus();await page.keyboard.press('Enter');await expect(page.getByRole('dialog')).not.toBeVisible();
 await expect(page.locator('.cloud-banner')).toContainText('Não autenticada');await nav(page,'transactions');await expect(page.locator('#main')).toContainText(SECRET);
 expect(f.calls.map(call=>call.path)).toEqual(['/api/capabilities']);expect(f.unexpected).toEqual([]);
 expect(await page.evaluate(A=>localStorage.getItem(`folego-cloud-v2:${A}`),A)).toBe(cached);expect(await page.evaluate(()=>localStorage.getItem('folego-personal-v1'))).toBe(personal);await checkLayout(page);
 if(['chromium-390','chromium-1440'].includes(testInfo.project.name))await page.screenshot({path:`qa/saas01-pwa-recovery-${testInfo.project.name}.png`,fullPage:true});
});

test('A form is erased when fresh authorization detects B, without financial mutation',async({page})=>{
 const f=await fixture(page);await page.goto('/browser.html');await expect(page.locator('.cloud-banner')).toContainText('Sincronizado');
 await nav(page,'transactions');await page.getByRole('button',{name:`Editar ${SECRET}`,exact:true}).click();const dialog=page.getByRole('dialog');await expect(dialog.getByLabel('Descrição',{exact:true})).toHaveValue(SECRET);await dialog.getByLabel('Descrição',{exact:true}).fill(DRAFT);
 // Simulate server-side identity switch while A's editor remains open; submitting must detect it before PUT.
 f.setOwner(B);await dialog.getByRole('button',{name:'Salvar',exact:true}).click();await expect(dialog).not.toBeVisible();await expect(page.locator('#modal')).toBeEmpty();await privateAbsent(page);
 await nav(page,'settings');await page.locator('[data-action="cloud-refresh"]').click();await expect(page.locator('.cloud-banner')).toContainText('Sincronizado');await nav(page,'transactions');await expect(page.locator('#main')).toContainText('QA_PUBLIC_B_MOVEMENT');await privateAbsent(page);
 expect(f.calls.filter(call=>['PUT','POST'].includes(call.method))).toEqual([]);expect(f.unexpected).toEqual([]);
 expect(await page.evaluate(A=>localStorage.getItem(`folego-cloud-v2:${A}`),A)).toContain(SECRET);
 const edit=page.getByRole('button',{name:'Editar QA_PUBLIC_B_MOVEMENT',exact:true});await edit.focus();await page.keyboard.press('Enter');await expect(page.getByRole('dialog')).toBeVisible();await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).not.toBeVisible();await checkLayout(page);
});

test('bank response for B cannot import into A or display returned transactions',async({page})=>{
 const f=await fixture(page);await page.goto('/browser.html');await expect(page.locator('.cloud-banner')).toContainText('Sincronizado');await nav(page,'banks');await expect(page.getByRole('heading',{name:'QA_BANK_A',exact:true})).toBeVisible();await page.getByRole('button',{name:'Buscar movimentos',exact:true}).click();
 await expect(page.getByRole('alert').filter({hasText:'conta autenticada mudou'})).toBeVisible();await expect(page.locator('#main')).not.toContainText(BANK);
 expect(f.calls.filter(call=>call.path==='/api/bank/sync')).toHaveLength(1);expect(f.calls.filter(call=>call.path.includes('/finance/')&&call.method!=='GET')).toEqual([]);expect(f.unexpected).toEqual([]);
 await nav(page,'transactions');await expect(page.locator('#main')).toContainText(SECRET);await expect(page.locator('#main')).not.toContainText(BANK);await checkLayout(page);
});

test('repeated cancelled import dialogs create no recovery or pending writes and claim no saved backup',async({page})=>{
 const f=await fixture(page);let downloads=0;page.on('download',()=>{downloads++;});
 await page.goto('/browser.html');await expect(page.locator('.cloud-banner')).toContainText('Sincronizado');await nav(page,'settings');
 const before=await page.evaluate(()=>Object.fromEntries(Object.entries(localStorage)));
 for(let i=0;i<8;i++){
  await page.locator('#backup-file').setInputFiles({name:`cancel-${i}.json`,mimeType:'application/json',buffer:Buffer.from(JSON.stringify(state(`QA_CANCELLED_${i}`)))});
  const dialog=page.getByRole('dialog');await expect(dialog).toBeVisible();await expect(dialog).toContainText('Ao confirmar');await expect(dialog).not.toContainText('foi preservado');
  await dialog.getByRole('button',{name:'Cancelar',exact:true}).click();await expect(dialog).not.toBeVisible();
 }
 expect(await page.evaluate(()=>Object.fromEntries(Object.entries(localStorage)))).toEqual(before);expect(downloads).toBe(0);expect(f.calls.filter(call=>call.method!=='GET')).toEqual([]);expect(f.unexpected).toEqual([]);await checkLayout(page);
});

test('storage quota blocks import and pending discard; cleanup requires saved-file proof and explicit confirmation',async({page})=>{
 const f=await fixture(page),oldKey='folego-import-recovery-historical-qa',oldRaw='{"qa":"original"}',pendingKey=`folego-cloud-v2:${A}:pending`,activeRaw=' { QA_ACTIVE_PENDING_RAW ',importKey=`folego-import-recovery-v1:${A}`;
 await page.addInitScript(({oldKey,oldRaw})=>{
  localStorage.setItem(oldKey,oldRaw);const original=Storage.prototype.setItem;
  Storage.prototype.setItem=function(key,value){const mode=(window as Window&{__qaStorageFault?:string}).__qaStorageFault;if((mode==='pending'&&key.endsWith(':pending'))||(mode==='recovery'&&key.startsWith('folego-cloud-recovery-')))throw new DOMException('Synthetic quota','QuotaExceededError');return original.call(this,key,value);};
 },{oldKey,oldRaw});
 await page.goto('/browser.html');await expect(page.locator('.cloud-banner')).toContainText('Sincronizado');await nav(page,'settings');
 await page.evaluate(()=>{(window as Window&{__qaStorageFault?:string}).__qaStorageFault='pending';});
 await page.locator('#backup-file').setInputFiles({name:'quota.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(state('QA_IMPORT_INPUT')))});
 let dialog=page.getByRole('dialog');await dialog.getByRole('button',{name:'Confirmar',exact:true}).click();await expect(dialog.getByRole('alert')).toContainText('preservar a tentativa');
 expect(f.calls.filter(call=>call.method==='PUT')).toEqual([]);expect(await page.evaluate(key=>localStorage.getItem(key),importKey)).toContain('QA_IMPORT_INPUT');expect(await page.evaluate(key=>localStorage.getItem(key),oldKey)).toBe(oldRaw);
 await dialog.getByRole('button',{name:'Cancelar',exact:true}).click();
 await page.evaluate(({pendingKey,activeRaw})=>{(window as Window&{__qaStorageFault?:string}).__qaStorageFault='none';localStorage.setItem(pendingKey,activeRaw);},{pendingKey,activeRaw});
 await page.locator('[data-action="cloud-refresh"]').click();await expect(page.locator('.cloud-banner')).toContainText('Não foi possível ler a operação pendente');
 const cache=await page.evaluate(A=>localStorage.getItem(`folego-cloud-v2:${A}`),A);
 await page.evaluate(()=>{(window as Window&{__qaStorageFault?:string}).__qaStorageFault='recovery';});
 await page.locator('[data-action="cloud-load"]').click();dialog=page.getByRole('dialog');await dialog.getByRole('button',{name:'Confirmar',exact:true}).click();await expect(dialog.getByRole('alert')).toContainText('Nenhuma alteração foi enviada');
 expect(await page.evaluate(key=>localStorage.getItem(key),pendingKey)).toBe(activeRaw);expect(await page.evaluate(A=>localStorage.getItem(`folego-cloud-v2:${A}`),A)).toBe(cache);
 await dialog.getByRole('button',{name:'Cancelar',exact:true}).click();await page.locator('[data-action="recovery-list"]').click();await page.locator(`[data-action="recovery-review"][data-id="${oldKey}"]`).click();
 dialog=page.getByRole('dialog');const remove=dialog.getByRole('button',{name:'Remover cópia local conferida',exact:true});await expect(remove).toBeDisabled();
 const downloadEvent=page.waitForEvent('download');await dialog.getByRole('button',{name:'Baixar backup preservado',exact:true}).click();await downloadEvent;await expect(remove).toBeDisabled();
 await page.locator('#recovery-proof').setInputFiles({name:'wrong.json',mimeType:'application/json',buffer:Buffer.from('x'.repeat(Buffer.byteLength(oldRaw)))});await expect(dialog.locator('#recovery-proof-result')).toContainText('não corresponde');await expect(remove).toBeDisabled();
 await page.locator('#recovery-proof').setInputFiles({name:'verified.json',mimeType:'application/json',buffer:Buffer.from(oldRaw)});await expect(remove).toBeEnabled();await remove.click();dialog=page.getByRole('dialog');await expect(dialog).toContainText('Remover somente esta cópia');expect(await page.evaluate(key=>localStorage.getItem(key),oldKey)).toBe(oldRaw);
 await dialog.getByRole('button',{name:'Cancelar',exact:true}).click();expect(await page.evaluate(key=>localStorage.getItem(key),oldKey)).toBe(oldRaw);expect(await page.evaluate(key=>localStorage.getItem(key),pendingKey)).toBe(activeRaw);
 expect(await page.evaluate(()=>Object.keys(localStorage).filter(key=>key.startsWith('folego-import-recovery-')))).toHaveLength(2);expect(f.calls.filter(call=>call.method!=='GET')).toEqual([]);expect(f.unexpected).toEqual([]);await checkLayout(page);
});
