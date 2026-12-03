import {test,expect,webkit,devices} from '@playwright/test';
import type {Page,APIRequestContext} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {DatabaseSync} from 'node:sqlite';
import {readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {emptyState} from '../src/core.ts';
import type {State,Transaction} from '../src/core.ts';
const BASE='http://127.0.0.1:5173',USER='local_seedy',ITEM='11111111-1111-4111-8111-111111111111';
const WHEN='2026-10-13T13:14:15.000Z';
interface Remote{userId:string;revision:number;snapshot:State|null;updatedAt:string|null}
interface BankReply{status?:number;body:unknown}
interface BankCall{method:string;path:string;body:Record<string,unknown>|null}
const tx=(id='purchase-qa',amountCents=12345):Transaction=>({id:`pluggy:${id}`,description:'Compra bancária sintética QA',amountCents,type:'expense',date:'2026-10-13',category:'Importado',source:'bank',accountId:'account-qa'});
const synced=(transactions:Transaction[]=[tx()])=>({userId:USER,itemId:ITEM,institution:'Banco Sintético QA',status:'UPDATED',lastSyncedAt:WHEN,providerUpdatedAt:WHEN,transactions,accounts:[{id:'account-qa',name:'Conta sintética',type:'BANK',currencyCode:'BRL'}],skippedAccounts:1,skippedTransactions:2});
const linkedFixture=():State=>({...emptyState(),
 debts:[{id:'debt-qa',name:'Dívida QA',balanceCents:8000,originalCents:10000,rate:1,minimumCents:1000,dueDay:15}],
 goals:[{id:'goal-qa',name:'Reserva QA',targetCents:10000,savedCents:3000,monthlyCents:1000}],
 transactions:[{...tx('classified-qa',5000),category:'Lazer'},
 {...tx('debt-payment-qa',2000),category:'Dívidas',debtId:'debt-qa'},
 {...tx('goal-contribution-qa',3000),type:'transfer',category:'Reserva',goalId:'goal-qa'}],
 connections:[{itemId:ITEM,institution:'Banco Sintético QA',status:'UPDATED',lastSyncedAt:WHEN}]});
async function remote(request:APIRequestContext):Promise<Remote>{const response=await request.get(`${BASE}/api/cloud/snapshot`);expect(response.status()).toBe(200);const current=await response.json() as Remote;expect(current.userId,'only authorized local fixture identity').toBe(USER);return current;}
async function seed(request:APIRequestContext,snapshot=emptyState()):Promise<Remote>{const current=await remote(request);const response=await request.put(`${BASE}/api/cloud/snapshot`,{headers:{'X-Finance-App':'1'},data:{expectedUserId:USER,baseRevision:current.revision,mutationId:randomUUID(),snapshot,reason:'save'}});expect(response.status(),await response.text()).toBe(200);return response.json();}
async function signin(page:Page){await page.goto(`${BASE}/signin-with-chatgpt?return_to=/`);await expect(page.getByRole('heading',{name:'Seu dinheiro, com direção.'})).toBeVisible();}
async function nav(page:Page,label:string){const mobile=(page.viewportSize()?.width??1440)<761;if(label==='Dados'){await page.getByRole('button',{name:mobile?'Dados':'Dados e ajustes',exact:true}).first().click();return;}await page.getByRole('navigation',{name:mobile?'Navegação no celular':'Navegação principal',exact:true}).getByRole('button',{name:label,exact:true}).click();}
async function ready(page:Page){await nav(page,'Dados');await expect(page.getByRole('heading',{name:'Seu banco privado na nuvem'})).toBeVisible();await expect(page.getByRole('status').filter({hasText:/Sincronizado|Salvo na nuvem/}).first()).toBeVisible();}
async function banks(page:Page){await nav(page,'Bancos');await expect(page.getByRole('heading',{name:'Contas conectadas',exact:true})).toBeVisible();}
async function pending(page:Page){return page.evaluate(()=>Object.entries(localStorage).filter(([key])=>key.endsWith(':pending')).map(([key,value])=>({key,value:JSON.parse(value)})));}
async function mockBank(page:Page,configured=true){
 const mock:{configured:boolean;calls:BankCall[];reply:(body:Record<string,unknown>|null,count:number)=>Promise<BankReply>|BankReply}={configured,calls:[],reply:()=>({body:synced()})};
 await page.route('**/api/bank/**',async route=>{
  const request=route.request(),path=new URL(request.url()).pathname,method=request.method();const body=method==='POST'?request.postDataJSON() as Record<string,unknown>:null;mock.calls.push({method,path,body});
  let reply:BankReply;
  if(path==='/api/bank/status'&&method==='GET')reply={body:{userId:USER,mode:'personal',configured:mock.configured,configurationError:false,missingKeys:mock.configured?[]:['PLUGGY_CLIENT_ID','PLUGGY_CLIENT_SECRET','PLUGGY_PERSONAL_ITEM_IDS','PLUGGY_OWNER_USER_ID'],connections:mock.configured?[{itemId:ITEM,institution:'Conexão 1',status:'READY'}]:[]}};
  else if(path==='/api/bank/sync'&&method==='POST')reply=await mock.reply(body,mock.calls.filter(call=>call.path==='/api/bank/sync').length);
  else reply={status:405,body:{message:'Synthetic QA: operation not authorized'}};
  await route.fulfill({status:reply.status??200,contentType:'application/json',headers:{'Cache-Control':'no-store'},body:JSON.stringify(reply.body)});
 });return mock;
}
const syncCalls=(mock:{calls:BankCall[]})=>mock.calls.filter(call=>call.method==='POST'&&call.path==='/api/bank/sync');
async function initialize(page:Page,request:APIRequestContext,state=emptyState()){await signin(page);const before=await seed(request,state);await page.reload();await ready(page);return before;}
async function resetLocalFixture(){
 let found=0;for(const path of (await readdir('.wrangler/state',{recursive:true})).filter(v=>v.endsWith('.sqlite'))){const db=new DatabaseSync(join('.wrangler/state',path));try{
  if(!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='cloud_current'").get())continue;
  // Explicit authorization covers this local synthetic identity only, never remote/personal data.
  db.exec('BEGIN IMMEDIATE');for(const table of ['cloud_current','cloud_history','cloud_mutations'])db.prepare(`DELETE FROM ${table} WHERE user_id = ?`).run(USER);db.exec('COMMIT');found++;
 }finally{db.close();}}expect(found).toBe(1);
}
test.beforeAll(resetLocalFixture);
test('actual routes reject anonymous and forged identity; authenticated missing configuration is honest',async({request,page,context})=>{
 const headerCases:Record<string,string>[]=[{},{'oai-authenticated-user-id':USER,'oai-authenticated-user-email':'qa@example.invalid'}];
 for(const headers of headerCases){
  expect((await request.get(`${BASE}/api/bank/status`,{headers})).status()).toBe(401);
  expect((await request.post(`${BASE}/api/bank/sync`,{headers:{...headers,'X-Finance-App':'1'},data:{itemId:ITEM,expectedUserId:USER}})).status()).toBe(401);
 }
 await signin(page);const response=await context.request.get(`${BASE}/api/bank/status`);expect(response.status()).toBe(200);const status=await response.json();expect(status.userId).toBe(USER);expect(status.configured).toBe(false);expect(status.connections).toEqual([]);expect(status.mode).toBe('personal');expect(response.headers()['cache-control']).toContain('no-store');
});
test('missing configuration guide has official links and readonly account code without secret inputs',async({page,context})=>{
 await mockBank(page,false);await initialize(page,context.request);await banks(page);await expect(page.getByRole('status').filter({hasText:'Conexão ainda não configurada'})).toBeVisible();await expect(page.getByRole('button',{name:'Buscar movimentos',exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:'Como ativar a conexão',exact:true}).click();const dialog=page.getByRole('dialog');await expect(dialog.getByRole('heading',{name:'Conectar seus bancos ao Fôlego',exact:true})).toBeVisible();
 await expect(dialog.getByRole('link',{name:/^Criar conta no Meu Pluggy/})).toHaveAttribute('href','https://meu.pluggy.ai');await expect(dialog.getByRole('link',{name:/^Abrir Dashboard Pluggy/})).toHaveAttribute('href','https://dashboard.pluggy.ai');
 const code=dialog.getByLabel('Código da sua conta no Fôlego',{exact:true});await expect(code).toHaveValue(USER);await expect(code).toHaveAttribute('readonly','');await expect(dialog.getByRole('button',{name:'Copiar código',exact:true})).toBeVisible();
 await expect(dialog).toContainText(/cinco|5/);await expect(dialog).toContainText(/24 horas|diária|diário|diariamente/);await expect(dialog.locator('input[type=password]')).toHaveCount(0);await expect(dialog.locator('input:not([readonly])')).toHaveCount(0);
 await page.keyboard.press('Escape');await expect(dialog).not.toBeVisible();
});
test('configured connection is ready, then confirmed import persists provenance and last consultation after reload',async({page,context})=>{
 const mock=await mockBank(page);await initialize(page,context.request);await banks(page);await expect(page.getByText('Pronta para importar',{exact:true})).toBeVisible();expect((await remote(context.request)).snapshot?.connections).toEqual([]);
 await page.getByRole('button',{name:'Buscar movimentos',exact:true}).click();await expect.poll(async()=>((await remote(context.request)).snapshot?.transactions.length)).toBe(1);
 expect(syncCalls(mock)[0].body).toEqual({itemId:ITEM,expectedUserId:USER});const current=await remote(context.request);expect(current.snapshot?.transactions[0]).toEqual(tx());expect(current.snapshot?.connections[0]).toEqual({itemId:ITEM,institution:'Banco Sintético QA',status:'UPDATED',lastSyncedAt:WHEN});
 await page.reload();await ready(page);await banks(page);await expect(page.getByText('Última consulta:',{exact:false})).toBeVisible();await expect(page.getByRole('button',{name:'Remover do Fôlego',exact:true})).toBeVisible();await nav(page,'Movimentos');await expect(page.getByText(tx().description,{exact:true})).toBeVisible();
});
test('repeated and corrected import preserves classification, debt payment and goal contribution without duplicates',async({page,context})=>{
 const initial=linkedFixture(),mock=await mockBank(page);mock.reply=()=>({body:synced([ {...tx('classified-qa',5500),description:'Correção sintética QA'},tx('debt-payment-qa',2000),tx('goal-contribution-qa',3000)])});
 await initialize(page,context.request,initial);await banks(page);for(let i=0;i<2;i++){const before=await remote(context.request);await page.getByRole('button',{name:'Buscar movimentos',exact:true}).click();await expect.poll(async()=>(await remote(context.request)).revision).toBe(before.revision+1);}
 const state=(await remote(context.request)).snapshot!;expect(state.transactions).toHaveLength(3);expect(state.transactions[0]).toMatchObject({amountCents:5500,category:'Lazer',description:'Correção sintética QA'});expect(state.transactions.slice(1)).toEqual(initial.transactions.slice(1));expect(state.debts).toEqual(initial.debts);expect(state.goals).toEqual(initial.goals);expect(syncCalls(mock)).toHaveLength(2);
});
test('changed amount of linked bank payment is rejected before persistence',async({page,context})=>{
 const mock=await mockBank(page);mock.reply=()=>({body:synced([tx('debt-payment-qa',2100)])});const before=await initialize(page,context.request,linkedFixture());await banks(page);await page.getByRole('button',{name:'Buscar movimentos',exact:true}).click();await expect(page.getByRole('alert')).toContainText('Banco alterou valor');expect(await remote(context.request)).toEqual(before);expect(await pending(page)).toEqual([]);
});
for(const scenario of [{name:'upstream failure',status:502,message:'O provedor não concluiu a consulta. Nenhuma importação foi concluída.'},{name:'server account mismatch',status:409,message:'A conta autenticada mudou. Recarregue a conta correta antes de importar.'}])test(`${scenario.name} keeps records and last successful consultation`,async({page,context})=>{
 const mock=await mockBank(page);mock.reply=()=>({status:scenario.status,body:{message:scenario.message}});const before=await initialize(page,context.request,linkedFixture());await banks(page);await page.getByRole('button',{name:'Buscar movimentos',exact:true}).click();await expect(page.getByRole('alert')).toContainText(scenario.message);expect(await remote(context.request)).toEqual(before);expect(await pending(page)).toEqual([]);
});
test('successful HTTP response from another identity cannot import into current cloud account',async({page,context})=>{
 const mock=await mockBank(page);mock.reply=()=>({body:{...synced(),userId:'another-synthetic-account'}});const before=await initialize(page,context.request);await banks(page);await page.getByRole('button',{name:'Buscar movimentos',exact:true}).click();await expect(page.getByRole('alert')).toContainText(/conta autenticada mudou/i);expect(await remote(context.request)).toEqual(before);expect(await pending(page)).toEqual([]);
});
test('provider lookup is busy and cannot save or request twice before completion',async({page,context})=>{
 const mock=await mockBank(page);let release=()=>{};const waiting=new Promise<void>(resolve=>{release=resolve;});mock.reply=async()=>{await waiting;return{body:synced()};};const before=await initialize(page,context.request);await banks(page);
 try{await page.getByRole('button',{name:'Buscar movimentos',exact:true}).click();await expect.poll(()=>syncCalls(mock).length).toBe(1);await expect(page.getByRole('status').filter({hasText:/Consultando/}).first()).toBeVisible();expect(await remote(context.request)).toEqual(before);await expect(page.getByRole('button',{name:'Buscar movimentos',exact:true})).toBeDisabled();release();await expect.poll(async()=>(await remote(context.request)).revision).toBe(before.revision+1);expect(syncCalls(mock)).toHaveLength(1);}finally{release();}
});
test('failed cloud save keeps bank import pending and explicit retry confirms it',async({page,context})=>{
 await mockBank(page);const before=await initialize(page,context.request);await banks(page);await page.route('**/api/cloud/snapshot',async route=>{if(route.request().method()==='PUT')await route.abort('failed');else await route.continue();});
 await page.getByRole('button',{name:'Buscar movimentos',exact:true}).click();await expect(page.getByRole('alert')).toContainText(/cópia|preservad/i);expect(await remote(context.request)).toEqual(before);const attempted=await pending(page);expect(attempted).toHaveLength(1);expect(attempted[0].value.snapshot.transactions).toEqual([tx()]);expect(attempted[0].value.snapshot.connections[0].lastSyncedAt).toBe(WHEN);
 await page.unroute('**/api/cloud/snapshot');await nav(page,'Dados');await page.getByRole('button',{name:'Sincronizar agora',exact:true}).click();await expect.poll(()=>pending(page)).toEqual([]);expect((await remote(context.request)).snapshot?.transactions).toEqual([tx()]);
});
test('stale cloud revision preserves remote records and bank attempt without overwriting',async({page,context})=>{
 const mock=await mockBank(page);let release=()=>{};const waiting=new Promise<void>(resolve=>{release=resolve;});mock.reply=async()=>{await waiting;return{body:synced()};};await initialize(page,context.request);await banks(page);
 try{await page.getByRole('button',{name:'Buscar movimentos',exact:true}).click();await expect.poll(()=>syncCalls(mock).length).toBe(1);const newer=await seed(context.request,{...emptyState(),transactions:[{...tx('other-device-qa'),description:'Outro aparelho QA',source:'manual',category:'Outros'}]});release();await expect(page.getByRole('alert')).toContainText(/outro dispositivo/i);expect(await remote(context.request)).toEqual(newer);expect((await pending(page))[0].value.snapshot.transactions).toEqual([tx()]);}finally{release();}
});
test('removing app link preserves transactions and never revokes the provider',async({page,context})=>{
 const mock=await mockBank(page);const before=await initialize(page,context.request,{...emptyState(),transactions:[tx()],connections:[{itemId:ITEM,institution:'Banco Sintético QA',status:'UPDATED',lastSyncedAt:WHEN}]});await banks(page);mock.calls.length=0;
 await page.getByRole('button',{name:'Remover do Fôlego',exact:true}).click();const dialog=page.getByRole('dialog');await expect(dialog).toContainText(/Meu Pluggy|revog/i);await dialog.getByRole('button',{name:'Confirmar',exact:true}).click();await expect(dialog).not.toBeVisible();const current=await remote(context.request);expect(current.revision).toBe(before.revision+1);expect(current.snapshot?.transactions).toEqual([tx()]);expect(current.snapshot?.connections).toEqual([]);expect(mock.calls.filter(call=>call.method!=='GET')).toEqual([]);await expect(page.getByText('Pronta para importar',{exact:true})).toBeVisible();
});
test('empty provider result never claims live connected bank movements',async({page,context})=>{
 const mock=await mockBank(page);mock.reply=()=>({body:synced([])});await initialize(page,context.request);await banks(page);await page.getByRole('button',{name:'Buscar movimentos',exact:true}).click();await expect.poll(()=>syncCalls(mock).length).toBe(1);await expect(page.getByRole('status').filter({hasText:/Consultando/})).toHaveCount(0);expect((await remote(context.request)).snapshot?.transactions).toEqual([]);await expect(page.getByText(/Banco conectado|conta conectada com sucesso/i)).toHaveCount(0);
});
test('demo banks guide configuration check reload and exit emit no bank requests',async({page,context})=>{
 const mock=await mockBank(page);await initialize(page,context.request);const before=await remote(context.request);await page.getByRole('button',{name:'Abrir demonstração',exact:true}).click();mock.calls.length=0;
 await banks(page);await page.getByRole('button',{name:'Verificar configuração',exact:true}).click();await page.getByRole('button',{name:'Como ativar a conexão',exact:true}).click();await page.keyboard.press('Escape');await expect(page.getByRole('button',{name:'Buscar movimentos',exact:true})).toHaveCount(0);
 await page.reload();await expect(page.locator('.demo-banner')).toBeVisible();await banks(page);await page.locator('.demo-banner').getByRole('button',{name:'Voltar aos meus dados',exact:true}).click();expect(mock.calls).toEqual([]);expect(await remote(context.request)).toEqual(before);
});
for(const width of [320,390])test(`WebKit bank guide ready and saved cards at ${width} pass axe and viewport bounds`,async()=>{
 const browser=await webkit.launch();const context=await browser.newContext({...devices['iPhone 13'],viewport:{width,height:844},serviceWorkers:'block',locale:'pt-BR',timezoneId:'America/Sao_Paulo'});const page=await context.newPage();const mock=await mockBank(page,false);
 try{await initialize(page,context.request);await banks(page);await page.getByRole('button',{name:'Como ativar a conexão',exact:true}).click();const dialog=page.getByRole('dialog');await expect(dialog.getByLabel('Código da sua conta no Fôlego',{exact:true})).toHaveValue(USER);
  const guide=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();expect(guide.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)}))).toEqual([]);const bounds=await dialog.boundingBox();expect(bounds!.x).toBeGreaterThanOrEqual(0);expect(bounds!.x+bounds!.width).toBeLessThanOrEqual(width);await page.keyboard.press('Escape');await expect(dialog).not.toBeVisible();mock.configured=true;await page.getByRole('button',{name:'Verificar configuração',exact:true}).click();await expect(page.getByText('Pronta para importar',{exact:true})).toBeVisible();
  for(const stage of ['ready','saved']){if(stage==='saved'){await page.getByRole('button',{name:'Buscar movimentos',exact:true}).click();await expect.poll(async()=>(await remote(context.request)).snapshot?.transactions.length).toBe(1);await expect(page.locator('#toast')).toHaveCSS('opacity','1');}expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);const axe=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();expect(axe.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)}))).toEqual([]);}
 }finally{await context.close();await browser.close();}
});
