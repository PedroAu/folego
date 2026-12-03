import {test,expect,webkit,devices} from '@playwright/test';
import type {Page,BrowserContext,APIRequestContext} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {emptyState} from '../src/core.ts';
import type {State} from '../src/core.ts';
import {hostedBase,resetHostedLegacy,blockHostedExternalRequests} from './helpers/saas-hosted-control.ts';
const BASE=hostedBase(),LEGACY='folego-personal-v1';
interface Remote{userId:string;revision:number;snapshot:State|null;updatedAt:string|null}
const fixture=(name:string):State=>({...emptyState(),transactions:[{id:randomUUID(),description:name,amountCents:12500,type:'income',date:'2026-10-12',category:'Renda',source:'manual'}]});
async function remote(request:APIRequestContext):Promise<Remote>{const response=await request.get(`${BASE}/api/cloud/snapshot`);expect(response.status()).toBe(200);return response.json();}
async function seed(request:APIRequestContext,state=emptyState()){
  const current=await remote(request);const response=await request.put(`${BASE}/api/cloud/snapshot`,{headers:{'X-Finance-App':'1'},data:{expectedUserId:current.userId,baseRevision:current.revision,mutationId:randomUUID(),snapshot:state,reason:'save'}});
  expect(response.status(),await response.text()).toBe(200);return await response.json() as Remote;
}
async function signin(page:Page){await page.goto(`${BASE}/signin-with-chatgpt?return_to=/`);await expect(page.getByRole('heading',{name:'Seu dinheiro, com direção.'})).toBeVisible();}
async function nav(page:Page,label:string){
 const mobile=(page.viewportSize()?.width??1440)<761;
 if(label==='Dados'){await page.getByRole('button',{name:mobile?'Dados':'Dados e ajustes',exact:true}).first().click();return;}
 const name=label==='Início'&&!mobile?'Visão geral':label;
 await page.getByRole('navigation',{name:mobile?'Navegação no celular':'Navegação principal',exact:true}).getByRole('button',{name,exact:true}).click();
}
async function ready(page:Page){await nav(page,'Dados');await expect(page.getByRole('heading',{name:'Seu banco privado na nuvem'})).toBeVisible();await expect(page.getByRole('status').filter({hasText:/Sincronizado|Salvo na nuvem/}).first()).toBeVisible();}
async function addTx(page:Page,name:string,amount='25,00'){
 await nav(page,'Início');await page.getByRole('button',{name:'Novo movimento',exact:true}).click();const dialog=page.getByRole('dialog');
 await dialog.getByLabel('Descrição',{exact:true}).fill(name);await dialog.getByLabel('Valor (R$)',{exact:true}).fill(amount);
 await dialog.getByRole('button',{name:'Salvar',exact:true}).click();await expect(dialog).not.toBeVisible();
}
async function pending(page:Page){return page.evaluate(()=>Object.entries(localStorage).filter(([k])=>k.endsWith(':pending')).map(([key,value])=>({key,value:JSON.parse(value)})));}
test.beforeEach(async({context})=>{await blockHostedExternalRequests(context);});
test.beforeAll(async()=>{await resetHostedLegacy();});
test('unauthenticated and forged client identity headers are denied by actual local routes',async({request})=>{
 for(const path of ['snapshot','history']){const response=await request.get(`${BASE}/api/cloud/${path}`,{headers:{'oai-authenticated-user-id':'synthetic-victim','oai-authenticated-user-email':'fixture@example.invalid'}});expect(response.status()).toBe(401);}
 const response=await request.post(`${BASE}/api/cloud/restore`,{headers:{'X-Finance-App':'1','oai-authenticated-user-id':'synthetic-victim'},data:{baseRevision:0,mutationId:randomUUID(),restoreRevision:1}});expect(response.status()).toBe(401);
});
test('empty cloud preserves legacy records and explicit migration creates first revision',async({page,context})=>{
 const original=fixture('Legado QA');await page.addInitScript(({key,state})=>localStorage.setItem(key,JSON.stringify(state)),{key:LEGACY,state:original});
 await signin(page);await ready(page);expect((await remote(context.request)).revision).toBe(0);
 expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)!),LEGACY)).toEqual(original);
 await page.getByRole('button',{name:'Importar registros deste aparelho',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Confirmar',exact:true}).click();
 await expect(page.getByRole('dialog')).not.toBeVisible();const current=await remote(context.request);expect(current.revision).toBe(1);expect(current.snapshot).toEqual(original);
 expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)!),LEGACY)).toEqual(original);await page.reload();await ready(page);
});
test('Chromium computer and WebKit iPhone read confirmed revisions after explicit pull',async({page,context})=>{
 await signin(page);await seed(context.request);await page.reload();await ready(page);
 const browser=await webkit.launch();const phoneContext=await browser.newContext({...devices['iPhone 13'],serviceWorkers:'block',locale:'pt-BR',timezoneId:'America/Sao_Paulo'});await blockHostedExternalRequests(phoneContext);const phone=await phoneContext.newPage();
 try{await signin(phone);await ready(phone);expect((await remote(phoneContext.request)).userId).toBe((await remote(context.request)).userId);
  await addTx(page,'Computador QA','100,05');await nav(phone,'Dados');await phone.getByRole('button',{name:'Sincronizar agora',exact:true}).click();await nav(phone,'Movimentos');await expect(phone.getByText('Computador QA',{exact:true})).toBeVisible();
  await addTx(phone,'iPhone QA','20,00');await nav(page,'Dados');await page.getByRole('button',{name:'Sincronizar agora',exact:true}).click();await nav(page,'Movimentos');await expect(page.getByText('iPhone QA',{exact:true})).toBeVisible();
  const current=await remote(context.request);expect(current.snapshot?.transactions).toHaveLength(2);await page.reload();await nav(page,'Movimentos');await expect(page.getByText('Computador QA',{exact:true})).toBeVisible();
 }finally{await phoneContext.close();await browser.close();}
});
test('stale second device preserves pending draft and remote version; loading cloud saves recovery copy',async({page,context,browser})=>{
 await signin(page);await seed(context.request);await page.reload();await ready(page);
 const second=await browser.newContext({serviceWorkers:'block'});await blockHostedExternalRequests(second);const other=await second.newPage();try{
  await signin(other);await ready(other);await nav(other,'Início');await other.getByRole('button',{name:'Novo movimento',exact:true}).click();const dialog=other.getByRole('dialog');
  await dialog.getByLabel('Descrição',{exact:true}).fill('Conflito pendente QA');await dialog.getByLabel('Valor (R$)',{exact:true}).fill('30,00');
  await addTx(page,'Confirmado remoto QA','40,00');await dialog.getByRole('button',{name:'Salvar',exact:true}).click();await expect(dialog.getByRole('alert')).toContainText('outro dispositivo');
  const attempted=await pending(other);expect(attempted).toHaveLength(1);const pendingRaw=await other.evaluate(key=>localStorage.getItem(key),attempted[0].key);const remoteBefore=await remote(context.request);expect(attempted[0].value.snapshot.transactions[0].description).toBe('Conflito pendente QA');
  expect((await remote(context.request)).snapshot?.transactions[0].description).toBe('Confirmado remoto QA');
  await dialog.getByRole('button',{name:'Cancelar',exact:true}).click();await nav(other,'Dados');await expect(other.getByRole('button',{name:'Baixar cópia pendente',exact:true})).toBeVisible();
  await other.getByRole('button',{name:'Carregar versão da nuvem',exact:true}).click();await other.getByRole('dialog').getByRole('button',{name:'Confirmar',exact:true}).click();
  await expect(other.getByRole('dialog')).not.toBeVisible();expect(await pending(other)).toEqual([]);
  const recoveryKey=`folego-cloud-recovery-legacy:${remoteBefore.userId}`;
  expect(await other.evaluate(key=>localStorage.getItem(key),recoveryKey)).toBe(pendingRaw);
  expect(await remote(context.request)).toEqual(remoteBefore);
  await other.getByRole('button',{name:'Gerenciar backups de recuperação',exact:true}).click();await other.getByRole('dialog').getByRole('button',{name:'Conferir backup para limpeza',exact:true}).click();
  const downloading=other.waitForEvent('download');await other.getByRole('dialog').getByRole('button',{name:'Baixar backup preservado',exact:true}).click();const download=await downloading;
  expect(await readFile((await download.path())!,'utf8')).toBe(pendingRaw);
  expect(await other.evaluate(key=>localStorage.getItem(key),recoveryKey)).toBe(pendingRaw);await other.keyboard.press('Escape');
  await nav(other,'Movimentos');await expect(other.getByText('Confirmado remoto QA',{exact:true})).toBeVisible();
 }finally{await second.close();}
});
test('lost write response retries same operation without another revision',async({page,context})=>{
 await signin(page);const initial=await seed(context.request);await page.reload();await ready(page);let intercepted=false;
 await page.route('**/api/cloud/snapshot',async route=>{if(route.request().method()==='PUT'&&!intercepted){intercepted=true;const response=await route.fetch();expect(response.status()).toBe(200);await route.abort('failed');return;}await route.continue();});
 await nav(page,'Início');await page.getByRole('button',{name:'Novo movimento',exact:true}).click();const dialog=page.getByRole('dialog');await dialog.getByLabel('Descrição',{exact:true}).fill('Resposta perdida QA');await dialog.getByLabel('Valor (R$)',{exact:true}).fill('12,34');await dialog.getByRole('button',{name:'Salvar',exact:true}).click();
 await expect(dialog.getByRole('alert')).toContainText('cópia');expect((await remote(context.request)).revision).toBe(initial.revision+1);const attempted=await pending(page);expect(attempted).toHaveLength(1);
 await dialog.getByRole('button',{name:'Cancelar',exact:true}).click();await page.unroute('**/api/cloud/snapshot');await nav(page,'Dados');await page.getByRole('button',{name:'Sincronizar agora',exact:true}).click();
 await expect.poll(async()=>pending(page)).toEqual([]);expect((await remote(context.request)).revision).toBe(initial.revision+1);expect((await remote(context.request)).snapshot?.transactions).toHaveLength(1);
});
test('offline save preserves pending and reconnect explicitly saves expected revision',async({page,context})=>{
 await signin(page);const initial=await seed(context.request);await page.reload();await ready(page);await nav(page,'Início');await context.setOffline(true);
 await page.getByRole('button',{name:'Novo movimento',exact:true}).click();const dialog=page.getByRole('dialog');await dialog.getByLabel('Descrição',{exact:true}).fill('Offline QA');await dialog.getByLabel('Valor (R$)',{exact:true}).fill('10,00');await dialog.getByRole('button',{name:'Salvar',exact:true}).click();
 await expect(dialog.getByRole('alert')).toContainText('cópia');expect((await pending(page))[0].value.baseRevision).toBe(initial.revision);await dialog.getByRole('button',{name:'Cancelar',exact:true}).click();
 await context.setOffline(false);await nav(page,'Dados');await page.getByRole('button',{name:'Sincronizar agora',exact:true}).click();await expect.poll(async()=>pending(page)).toEqual([]);
 expect((await remote(context.request)).snapshot?.transactions[0].description).toBe('Offline QA');
});
test('demo activation editing and reload isolate personal data; exit freshly bootstraps without writes',async({page,context})=>{
 await signin(page);await seed(context.request,fixture('Pessoal QA'));await page.reload();await ready(page);const before=await remote(context.request);const calls:string[]=[];
 page.on('request',request=>{if(/\/api\/(cloud|v1|capabilities)(?:\/|$)/.test(new URL(request.url()).pathname))calls.push(`${request.method()} ${new URL(request.url()).pathname}`);});
 await page.getByRole('button',{name:'Abrir demonstração',exact:true}).click();await addTx(page,'Demo isolada QA','50,00');await page.reload();await expect(page.locator('.demo-banner')).toBeVisible();
 expect(calls).toEqual([]);
 await page.locator('.demo-banner').getByRole('button',{name:'Voltar aos meus dados',exact:true}).click();await ready(page);
 expect(calls).toContain('GET /api/capabilities');expect(calls).toContain('GET /api/cloud/snapshot');
 expect(calls.every(call=>['GET /api/capabilities','GET /api/cloud/snapshot','GET /api/cloud/health'].includes(call))).toBe(true);expect(await remote(context.request)).toEqual(before);
 await nav(page,'Movimentos');await expect(page.getByText('Pessoal QA',{exact:true})).toBeVisible();
});
test('history restore creates revision and keeps previous current snapshot',async({page,context})=>{
 await signin(page);const first=await seed(context.request,fixture('Versão anterior QA'));const second=await seed(context.request,fixture('Versão recente QA'));await page.reload();await ready(page);
 await page.getByRole('button',{name:'Histórico de versões',exact:true}).click();const entry=page.getByRole('dialog').locator('.history-entry').filter({hasText:`Versão ${first.revision} `});
 await entry.getByRole('button',{name:'Restaurar',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Confirmar',exact:true}).click();await expect(page.getByRole('dialog')).not.toBeVisible();
 const current=await remote(context.request);expect(current.revision).toBe(second.revision+1);expect(current.snapshot).toEqual(first.snapshot);
 const history=await (await context.request.get(`${BASE}/api/cloud/history`)).json();expect(history.history.some((v:{revision:number})=>v.revision===second.revision)).toBe(true);
});
test('backup import obeys CAS and creates recovery history',async({page,context})=>{
 await signin(page);const before=await seed(context.request);await page.reload();await ready(page);const imported=fixture('Backup cloud QA');
 await page.locator('#backup-file').setInputFiles({name:'cloud-qa.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(imported))});await page.getByRole('dialog').getByRole('button',{name:'Confirmar',exact:true}).click();
 await expect(page.getByRole('dialog')).not.toBeVisible();const current=await remote(context.request);expect(current.revision).toBe(before.revision+1);expect(current.snapshot).toEqual(imported);
 const history=await (await context.request.get(`${BASE}/api/cloud/history`)).json();expect(history.history[0].reason).toBe('import');
});
test('authenticated identity mismatch rejects save before mutating D1',async({page,context})=>{
 await signin(page);const before=await seed(context.request,fixture('Conta correta QA'));
 const response=await context.request.put(`${BASE}/api/cloud/snapshot`,{headers:{'X-Finance-App':'1'},data:{expectedUserId:'another-qa-account',baseRevision:before.revision,mutationId:randomUUID(),snapshot:fixture('Conta incorreta QA'),reason:'save'}});
 expect(response.status()).toBe(409);expect(await remote(context.request)).toEqual(before);
});
test('corrupt legacy data is preserved with explicit recovery download',async({page,context})=>{
 await page.addInitScript(key=>localStorage.setItem(key,'{"synthetic":"broken legacy"}'),LEGACY);
 await signin(page);await seed(context.request);await page.reload();await ready(page);
 await expect(page.getByRole('alert').filter({hasText:'cópia antiga'})).toBeVisible();
 expect(await page.evaluate(key=>localStorage.getItem(key),LEGACY)).toBe('{"synthetic":"broken legacy"}');
 const downloading=page.waitForEvent('download');await page.getByRole('button',{name:'Baixar arquivo para recuperação',exact:true}).click();const download=await downloading;
 expect(await readFile((await download.path())!,'utf8')).toBe('{"synthetic":"broken legacy"}');
});
test('damaged pending operation blocks writes and allows raw recovery',async({page,context})=>{
 await signin(page);const before=await seed(context.request,fixture('Salvo antes QA'));await page.reload();await ready(page);
 const pendingKey=`folego-cloud-v1:${before.userId}:pending`,raw='{"synthetic":"broken pending"}';
 await page.evaluate(({key,value})=>localStorage.setItem(key,value),{key:pendingKey,value:raw});await page.reload();await nav(page,'Dados');
 await expect(page.getByRole('button',{name:'Baixar operação para recuperação',exact:true})).toBeVisible();
 const downloading=page.waitForEvent('download');await page.getByRole('button',{name:'Baixar operação para recuperação',exact:true}).click();const download=await downloading;expect(await readFile((await download.path())!,'utf8')).toBe(raw);
 await nav(page,'Início');await page.getByRole('button',{name:'Novo movimento',exact:true}).click();const dialog=page.getByRole('dialog');await dialog.getByLabel('Descrição',{exact:true}).fill('Não salvar QA');await dialog.getByLabel('Valor (R$)',{exact:true}).fill('5,00');await dialog.getByRole('button',{name:'Salvar',exact:true}).click();
 await expect(dialog.getByRole('alert')).toContainText('operação pendente');expect(await remote(context.request)).toEqual(before);expect(await page.evaluate(key=>localStorage.getItem(key),pendingKey)).toBe(raw);
});
test('lost restore response retries recorded operation without another revision',async({page,context})=>{
 await signin(page);const first=await seed(context.request,fixture('Restaurar alvo QA'));const second=await seed(context.request,fixture('Antes de restaurar QA'));await page.reload();await ready(page);let intercepted=false;
 await page.route('**/api/cloud/restore',async route=>{if(!intercepted){intercepted=true;const response=await route.fetch();expect(response.status()).toBe(200);await route.abort('failed');return;}await route.continue();});
 await page.getByRole('button',{name:'Histórico de versões',exact:true}).click();const entry=page.getByRole('dialog').locator('.history-entry').filter({hasText:`Versão ${first.revision} `});await entry.getByRole('button',{name:'Restaurar',exact:true}).click();
 const dialog=page.getByRole('dialog');await dialog.getByRole('button',{name:'Confirmar',exact:true}).click();await expect(dialog.getByRole('alert')).toContainText('cópia');
 const attempted=await pending(page);expect(attempted).toHaveLength(1);expect(attempted[0].value.restoreRevision).toBe(first.revision);expect((await remote(context.request)).revision).toBe(second.revision+1);
 await dialog.getByRole('button',{name:'Cancelar',exact:true}).click();await page.unroute('**/api/cloud/restore');await nav(page,'Dados');await page.getByRole('button',{name:'Sincronizar agora',exact:true}).click();
 await expect.poll(async()=>pending(page)).toEqual([]);const after=await remote(context.request);expect(after.revision).toBe(second.revision+1);expect(after.snapshot).toEqual(first.snapshot);
});
for(const width of [320,390])test(`cloud settings and history WebKit axe + overflow at ${width}`,async({page,context})=>{
 await signin(page);await seed(context.request,fixture('Acessibilidade QA'));
 const browser=await webkit.launch();const phoneContext:BrowserContext=await browser.newContext({...devices['iPhone 13'],serviceWorkers:'block',viewport:{width,height:844},locale:'pt-BR'});await blockHostedExternalRequests(phoneContext);const phone=await phoneContext.newPage();
 try{await signin(phone);await ready(phone);expect(await phone.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  const settings=await new AxeBuilder({page:phone}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();expect(settings.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)}))).toEqual([]);
  await phone.getByRole('button',{name:'Histórico de versões',exact:true}).click();const history=await new AxeBuilder({page:phone}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();expect(history.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)}))).toEqual([]);
  const bounds=await phone.getByRole('dialog').boundingBox();expect(bounds!.x).toBeGreaterThanOrEqual(0);expect(bounds!.x+bounds!.width).toBeLessThanOrEqual(width);
  await phone.screenshot({path:`qa/saas-01-hosted-runtime-checkpoint/cloud-webkit-${width}.png`,fullPage:true});
 }finally{await phoneContext.close();await browser.close();}
});
