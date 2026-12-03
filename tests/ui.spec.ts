import {test,expect} from '@playwright/test';
import type {Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
const KEY='folego-personal-v1';
async function saved(page:Page){return page.evaluate(key=>JSON.parse(localStorage.getItem(key)||'{"transactions":[],"debts":[],"goals":[]}'),KEY);}
async function nav(page:Page,label:string){if(label==='Dados e ajustes'){await page.getByRole('button',{name:label,exact:true}).first().click();return;}await page.getByRole('navigation',{name:'Navegação principal',exact:true}).getByRole('button',{name:label,exact:true}).click();}
async function addTx(page:Page,description:string,amount:string,type='Despesa'){
  await page.getByRole('button',{name:'Novo movimento',exact:true}).click();
  const dialog=page.getByRole('dialog');await dialog.getByLabel('Descrição',{exact:true}).fill(description);
  await dialog.getByLabel('Valor (R$)',{exact:true}).fill(amount);await dialog.getByRole('combobox',{name:'Tipo',exact:true}).selectOption({label:type});
  await dialog.getByRole('button',{name:'Salvar',exact:true}).click();await expect(dialog).not.toBeVisible();
}
test.beforeEach(async({page})=>{await page.goto('/');});
test('empty initial state, month totals and reload persistence',async({page})=>{
  await expect(page.getByRole('heading',{name:'Vamos dar o primeiro passo?'})).toBeVisible();
  expect((await saved(page)).transactions).toHaveLength(0);
  await addTx(page,'Receita QA','1.000,00','Receita');await addTx(page,'Mercado QA','150,25');
  expect((await saved(page)).transactions).toHaveLength(2);
  await expect(page.locator('.main-stat')).toContainText('849,75');await page.reload();
  await expect(page.locator('.main-stat')).toContainText('849,75');
  await page.getByLabel('Mês de referência').fill('2020-01');await expect(page.locator('.main-stat')).toContainText('—');
});
test('invalid amount and cancel preserve state; deletion requires confirmation',async({page})=>{
  await page.getByRole('button',{name:'Novo movimento',exact:true}).click();const dialog=page.getByRole('dialog');
  await dialog.getByLabel('Descrição',{exact:true}).fill('Inválido QA');await dialog.getByLabel('Valor (R$)',{exact:true}).fill('-10');
  await dialog.getByRole('button',{name:'Salvar',exact:true}).click();await expect(dialog.getByRole('alert')).not.toBeEmpty();
  expect((await saved(page)).transactions).toHaveLength(0);await dialog.getByRole('button',{name:'Cancelar',exact:true}).click();
  expect((await saved(page)).transactions).toHaveLength(0);await addTx(page,'Excluir QA','25,00');await nav(page,'Movimentos');
  await page.getByRole('button',{name:'Excluir Excluir QA',exact:true}).click();await dialog.getByRole('button',{name:'Cancelar',exact:true}).click();
  expect((await saved(page)).transactions).toHaveLength(1);await page.getByRole('button',{name:'Excluir Excluir QA',exact:true}).click();
  await dialog.getByRole('button',{name:'Confirmar',exact:true}).click();expect((await saved(page)).transactions).toHaveLength(0);
});
test('debt payment links existing expense once and preserves history',async({page})=>{
  await addTx(page,'Pagamento já lançado QA','100,00');await nav(page,'Dívidas');
  await page.getByRole('button',{name:'Adicionar dívida',exact:true}).first().click();const dialog=page.getByRole('dialog');
  await dialog.getByLabel('Nome da dívida').fill('Empréstimo QA');await dialog.getByLabel('Saldo atual (R$)').fill('1.000,00');
  await dialog.getByRole('button',{name:'Salvar',exact:true}).click();await page.getByRole('button',{name:'Registrar pagamento',exact:true}).click();
  await dialog.getByLabel('Valor que reduziu o saldo (R$)').fill('100,00');const txId=(await saved(page)).transactions[0].id;
  await dialog.getByRole('combobox',{name:'Vincular despesa já registrada',exact:true}).selectOption(txId);await dialog.getByRole('button',{name:'Registrar',exact:true}).click();
  const state=await saved(page);expect(state.transactions).toHaveLength(1);expect(state.debts[0].balanceCents).toBe(90000);
  expect(state.transactions[0].debtId).toBe(state.debts[0].id);await nav(page,'Visão geral');await expect(page.locator('.stats')).toContainText('100,00');
  await nav(page,'Dívidas');await page.getByRole('button',{name:'Excluir dívida Empréstimo QA'}).click();
  await dialog.getByRole('button',{name:'Confirmar',exact:true}).click();await expect(dialog.getByRole('alert')).toContainText('preserve o histórico');
  expect((await saved(page)).debts).toHaveLength(1);
});
test('goal contribution persisted as transfer once',async({page})=>{
  await nav(page,'Construir');await page.getByRole('button',{name:'Nova meta',exact:true}).click();const dialog=page.getByRole('dialog');
  await dialog.getByLabel('Nome da meta').fill('Reserva QA');await dialog.getByLabel('Objetivo (R$)').fill('1.000,00');
  await dialog.getByRole('button',{name:'Salvar',exact:true}).click();await page.getByRole('button',{name:'Registrar aporte',exact:true}).click();
  await dialog.getByLabel('Valor destinado à meta (R$)').fill('100,00');await dialog.getByRole('button',{name:'Registrar',exact:true}).click();
  const state=await saved(page);expect(state.goals[0].savedCents).toBe(10000);expect(state.transactions).toHaveLength(1);
  expect(state.transactions[0].type).toBe('transfer');await page.reload();expect((await saved(page)).goals[0].savedCents).toBe(10000);
});
test('demo isolation preserves personal records including reload',async({page})=>{
  await addTx(page,'Pessoal QA','10,00');const personal=await saved(page);await nav(page,'Dados e ajustes');
  await page.getByRole('button',{name:'Abrir demonstração',exact:true}).click();await expect(page.locator('.demo-banner')).toContainText('valores fictícios');
  await nav(page,'Visão geral');await addTx(page,'Só demo QA','99,00');expect(await saved(page)).toEqual(personal);
  await page.reload();await expect(page.locator('.demo-banner')).toBeVisible();
  await page.getByRole('button',{name:'Voltar aos meus dados',exact:true}).click();expect(await saved(page)).toEqual(personal);
  await expect(page.locator('.demo-banner')).toHaveCount(0);
});
test('invalid backups preserve current records; valid import cancel preserves current records',async({page})=>{
  await addTx(page,'Preservar QA','45,00');await nav(page,'Dados e ajustes');const personal=await saved(page);
  for(const content of ['not-json',JSON.stringify({...personal,version:999}),JSON.stringify({...personal,transactions:[{...personal.transactions[0],amountCents:-1}]})]){
    await page.locator('#backup-file').setInputFiles({name:'qa-invalid.json',mimeType:'application/json',buffer:Buffer.from(content)});
    await expect(page.locator('#toast')).toHaveClass(/show/);expect(await saved(page)).toEqual(personal);
  }
  await page.locator('#backup-file').setInputFiles({name:'qa-valid.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({...personal,transactions:[]}))});
  await expect(page.getByRole('dialog')).toBeVisible();await page.getByRole('dialog').getByRole('button',{name:'Cancelar',exact:true}).click();
  expect(await saved(page)).toEqual(personal);
});
test('bank not configured is honest and no connect available',async({page})=>{
  await nav(page,'Bancos');await expect(page.getByRole('status').filter({hasText:'Conexão ainda não configurada'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Conectar banco',exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'Como ativar a conexão'}).click();await expect(page.getByRole('dialog')).toContainText('Pluggy');
});
test('keyboard skip link and dialog escape',async({page})=>{
  await page.keyboard.press('Tab');await expect(page.getByRole('link',{name:'Ir para conteúdo'})).toBeFocused();
  await page.keyboard.press('Enter');await expect(page.locator('#main')).toBeFocused();
  await page.getByRole('button',{name:'Novo movimento',exact:true}).click();
  await expect(page.getByRole('dialog').getByRole('button',{name:'Fechar',exact:true})).toBeFocused();
  await page.keyboard.press('Tab');await expect(page.getByLabel('Descrição',{exact:true})).toBeFocused();
  await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).not.toBeVisible();expect((await saved(page)).transactions).toHaveLength(0);
});
test('own-account transfer does not reduce available amount',async({page})=>{
  await addTx(page,'Receita QA','1.000,00','Receita');await addTx(page,'Transferência interna QA','200,00','Transferência entre minhas contas');
  await expect(page.locator('.main-stat')).toContainText('1.000,00');
});
test('storage write failure and corrupted load preserve original data',async({page})=>{
  await addTx(page,'Persistido QA','25,00');const before=await saved(page);
  await page.evaluate(key=>{const setItem=Storage.prototype.setItem;Storage.prototype.setItem=function(k:string,v:string){if(k===key)throw new DOMException('Quota QA','QuotaExceededError');return setItem.call(this,k,v);};},KEY);
  await page.getByRole('button',{name:'Novo movimento',exact:true}).click();const dialog=page.getByRole('dialog');
  await dialog.getByLabel('Descrição',{exact:true}).fill('Falha QA');await dialog.getByLabel('Valor (R$)',{exact:true}).fill('20,00');
  await dialog.getByRole('button',{name:'Salvar',exact:true}).click();await expect(dialog.getByRole('alert')).not.toBeEmpty();expect(await saved(page)).toEqual(before);
  await page.reload();await page.evaluate(key=>localStorage.setItem(key,'{"broken":true}'),KEY);await page.reload();
  await expect(page.getByRole('alert')).toContainText('arquivo original foi preservado');
  expect(await page.evaluate(key=>localStorage.getItem(key),KEY)).toBe('{"broken":true}');
});
test('inconsistent backup links are rejected before confirmation',async({page})=>{
  await addTx(page,'Preservado QA','25,00');const before=await saved(page);await nav(page,'Dados e ajustes');
  const invalid={...before,debts:[{id:'qa-debt',name:'Dívida QA',originalCents:100000,balanceCents:100000,rate:null,minimumCents:0,dueDay:10}],
    goals:[{id:'qa-goal',name:'Meta QA',targetCents:100000,savedCents:0,monthlyCents:0}],
    transactions:[{...before.transactions[0],debtId:'qa-debt',goalId:'qa-goal'}]};
  await page.locator('#backup-file').setInputFiles({name:'qa-link-invalid.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(invalid))});
  await expect(page.getByRole('dialog')).not.toBeVisible();expect(await saved(page)).toEqual(before);
});
test('manual movement editing updates money description date and category',async({page})=>{
  await addTx(page,'Editar QA','25,00');await nav(page,'Movimentos');await page.getByRole('button',{name:'Editar Editar QA',exact:true}).click();
  const dialog=page.getByRole('dialog');await dialog.getByLabel('Descrição',{exact:true}).fill('Editado QA');
  await dialog.getByLabel('Valor (R$)',{exact:true}).fill('40,05');await dialog.getByLabel('Data',{exact:true}).fill('2020-01-15');
  await dialog.getByRole('combobox',{name:'Categoria',exact:true}).selectOption({label:'Alimentação'});
  await dialog.getByRole('button',{name:'Salvar',exact:true}).click();const state=await saved(page);
  expect(state.transactions).toHaveLength(1);expect(state.transactions[0]).toMatchObject({description:'Editado QA',amountCents:4005,date:'2020-01-15',category:'Alimentação'});
  await expect(page.getByText('Editado QA',{exact:true})).toHaveCount(0);await page.getByLabel('Mês de referência').fill('2020-01');
  await expect(page.getByText('Editado QA',{exact:true})).toBeVisible();
});
test('debt editing preserves existing linked payments and adds no transaction',async({page})=>{
  await nav(page,'Dívidas');await page.getByRole('button',{name:'Adicionar dívida',exact:true}).first().click();let dialog=page.getByRole('dialog');
  await dialog.getByLabel('Nome da dívida').fill('Editar dívida QA');await dialog.getByLabel('Saldo atual (R$)').fill('1.000,00');
  await dialog.getByRole('button',{name:'Salvar',exact:true}).click();await page.getByRole('button',{name:'Registrar pagamento',exact:true}).click();
  await dialog.getByLabel('Valor que reduziu o saldo (R$)').fill('100,00');await dialog.getByRole('button',{name:'Registrar',exact:true}).click();
  const before=await saved(page);await page.getByRole('button',{name:'Editar dívida Editar dívida QA',exact:true}).click();dialog=page.getByRole('dialog');
  await dialog.getByLabel('Nome da dívida').fill('Dívida atualizada QA');await dialog.getByLabel('Saldo atualizado no banco (R$)').fill('950,00');
  await dialog.getByLabel('Taxa de juros ao mês (%)',{exact:true}).fill('2,5');await dialog.getByLabel('Pagamento mínimo mensal (R$)').fill('50,00');
  await dialog.getByLabel('Dia de vencimento').fill('20');await dialog.getByRole('button',{name:'Salvar',exact:true}).click();
  const after=await saved(page);expect(after.transactions).toEqual(before.transactions);expect(after.debts[0]).toMatchObject({name:'Dívida atualizada QA',balanceCents:95000,rate:2.5,minimumCents:5000,dueDay:20});
});
test('goal empty initial values accepted and contribution links existing outgoing movement',async({page})=>{
  await addTx(page,'Aporte existente QA','100,00');await nav(page,'Construir');await page.getByRole('button',{name:'Nova meta',exact:true}).click();
  const dialog=page.getByRole('dialog');await dialog.getByLabel('Nome da meta').fill('Meta vazia QA');await dialog.getByLabel('Objetivo (R$)').fill('1.000,00');
  await dialog.getByLabel('Já guardado (R$)').fill('');await dialog.getByLabel('Aporte mensal planejado (R$)').fill('');
  await dialog.getByRole('button',{name:'Salvar',exact:true}).click();expect((await saved(page)).goals[0]).toMatchObject({savedCents:0,monthlyCents:0});
  await page.getByRole('button',{name:'Registrar aporte',exact:true}).click();await dialog.getByLabel('Valor destinado à meta (R$)').fill('100,00');
  await dialog.getByRole('combobox',{name:'Vincular saída já registrada',exact:true}).selectOption((await saved(page)).transactions[0].id);
  await dialog.getByRole('button',{name:'Registrar',exact:true}).click();const state=await saved(page);expect(state.transactions).toHaveLength(1);
  expect(state.transactions[0]).toMatchObject({type:'transfer',goalId:state.goals[0].id});expect(state.goals[0].savedCents).toBe(10000);
});
test('bank fixture reconciles manual payment once without applying debt reduction again',async({page})=>{
  await nav(page,'Dívidas');await page.getByRole('button',{name:'Adicionar dívida',exact:true}).first().click();const dialog=page.getByRole('dialog');
  await dialog.getByLabel('Nome da dívida').fill('Conciliar QA');await dialog.getByLabel('Saldo atual (R$)').fill('1.000,00');
  await dialog.getByRole('button',{name:'Salvar',exact:true}).click();await page.getByRole('button',{name:'Registrar pagamento',exact:true}).click();
  await dialog.getByLabel('Valor que reduziu o saldo (R$)').fill('100,00');await dialog.getByRole('button',{name:'Registrar',exact:true}).click();
  const before=await saved(page),manualId=before.transactions[0].id;
  await page.evaluate(({key,state})=>{const bank={...state.transactions[0],id:'pluggy:qa-fixture',description:'Banco fixture QA',source:'bank',accountId:'qa-account'};delete bank.debtId;state.transactions.push(bank);localStorage.setItem(key,JSON.stringify(state));},{key:KEY,state:before});
  await page.reload();await nav(page,'Movimentos');await page.getByRole('button',{name:'Classificar Banco fixture QA',exact:true}).click();
  await dialog.getByRole('combobox',{name:'Conciliar pagamento ou aporte manual',exact:true}).selectOption(manualId);await dialog.getByRole('button',{name:'Salvar',exact:true}).click();
  const after=await saved(page);expect(after.transactions).toHaveLength(1);expect(after.transactions[0]).toMatchObject({id:'pluggy:qa-fixture',source:'bank',debtId:before.debts[0].id});
  expect(after.debts[0].balanceCents).toBe(90000);await nav(page,'Visão geral');await expect(page.locator('.stats')).toContainText('100,00');
});
test('first online load caches app assets and works offline without banking API cache',async({page,context})=>{
  await page.evaluate(()=>navigator.serviceWorker.ready);await expect.poll(async()=>page.evaluate(async()=>{
    const urls=(await Promise.all((await caches.keys()).map(async k=>(await(await caches.open(k)).keys()).map(r=>r.url)))).flat();
    return {assets:urls.some(u=>u.includes('/assets/')&&u.endsWith('.js')),bank:urls.some(u=>u.includes('/api/'))};
  })).toEqual({assets:true,bank:false});
  await context.setOffline(true);await page.reload();await expect(page.getByRole('heading',{name:'Seu dinheiro, com direção.'})).toBeVisible();
  await addTx(page,'Offline QA','10,00');expect((await saved(page)).transactions).toHaveLength(1);
});
for(const width of [320,390,1440])test(`all pages and dialog no horizontal overflow + axe at ${width}`,async({page})=>{
  await page.setViewportSize({width,height:1000});const names=['Visão geral','Movimentos','Dívidas','Construir','Bancos','Dados e ajustes'];
  const issues=[];
  for(const name of names){
    const navigation=page.getByRole('navigation',{name:width<768?'Navegação no celular':'Navegação principal',exact:true});
    const label=width<768?(name==='Visão geral'?'Início':name==='Dados e ajustes'?'Dados':name):name;
    if(name==='Dados e ajustes'&&width>=768)await page.getByRole('button',{name:'Dados e ajustes',exact:true}).first().click();else await navigation.getByRole('button',{name:label,exact:true}).click();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),name).toBe(true);
    const result=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();
    for(const v of result.violations)issues.push({page:name,id:v.id,impact:v.impact,nodes:v.nodes.map(n=>n.target)});
  }
  await test.info().attach('axe-violations',{body:JSON.stringify(issues,null,2),contentType:'application/json'});
  expect(issues).toEqual([]);
});
for(const width of [320,390,1440])test(`demo content and forms no overflow + axe at ${width}`,async({page})=>{
  await page.setViewportSize({width,height:1000});await page.getByRole('button',{name:'Explorar demonstração',exact:true}).click();
  const issues=[];
  for(const label of ['Início','Movimentos','Dívidas','Construir']){
    const navigation=page.getByRole('navigation',{name:width<768?'Navegação no celular':'Navegação principal',exact:true});
    await navigation.getByRole('button',{name:width>=768&&label==='Início'?'Visão geral':label,exact:true}).click();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),label).toBe(true);
    const result=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();
    for(const v of result.violations)issues.push({page:label,id:v.id,impact:v.impact,nodes:v.nodes.map(n=>n.target)});
    const open=label==='Início'||label==='Movimentos'?'Novo movimento':label==='Dívidas'?'Adicionar dívida':'Nova meta';
    await page.getByRole('button',{name:open,exact:true}).first().click();
    const dialogResult=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();
    for(const v of dialogResult.violations)issues.push({page:`${label} dialog`,id:v.id,impact:v.impact,nodes:v.nodes.map(n=>n.target)});
    const bounds=await page.getByRole('dialog').boundingBox();expect(bounds).not.toBeNull();expect(bounds!.x).toBeGreaterThanOrEqual(0);expect(bounds!.x+bounds!.width).toBeLessThanOrEqual(width);
    await page.getByRole('dialog').getByRole('button',{name:'Cancelar',exact:true}).click();
  }
  await test.info().attach('axe-demo-violations',{body:JSON.stringify(issues,null,2),contentType:'application/json'});
  expect(issues).toEqual([]);
});
test('console and requests have no unexpected errors on main local journey',async({page})=>{
  const errors:string[]=[],failed:string[]=[];
  page.on('pageerror',error=>errors.push(error.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  page.on('response',r=>{if(r.status()>=400)failed.push(`${r.status()} ${r.url()}`);});page.on('requestfailed',r=>failed.push(r.url()));
  await page.reload();await addTx(page,'Smoke QA','12,34');for(const name of ['Movimentos','Dívidas','Construir','Bancos','Dados e ajustes'])await nav(page,name);
  expect(errors).toEqual([]);expect(failed).toEqual([]);
});
