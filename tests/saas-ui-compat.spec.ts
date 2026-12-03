import {test,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
const KEY='folego-personal-v1';
test.beforeEach(async({page})=>{
 await page.addInitScript(key=>{const now=new Date(),today=`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;localStorage.setItem(key,JSON.stringify({version:1,transactions:[{id:'qa-current',description:'QA_CURRENT_MONTH',amountCents:10000,type:'income',date:today,category:'Renda',source:'manual'},{id:'qa-historical',description:'QA_HISTORICAL_MONTH',amountCents:2500,type:'income',date:'2020-01-20',category:'Renda',source:'manual'}],debts:[],goals:[],connections:[]}));},KEY);
 await page.goto('/');
});

test('partial and invalid month input/change retain focus, visible totals and exact persisted state',async({page},testInfo)=>{
 const month=page.getByLabel('Mês de referência'),before=await page.evaluate(key=>localStorage.getItem(key),KEY);await expect(page.locator('.main-stat')).toContainText('100,00');const observed=[];
 for(const value of ['', '2', '2020', '2020-', '2020-0', '2020-00', '2020-13', '0000-01', '2020-1', '20xx-01']){
  await month.focus();const result=await month.evaluate((node,value)=>{const element=node as HTMLInputElement;element.value=value;const actual=element.value;element.dispatchEvent(new Event('input',{bubbles:true}));element.dispatchEvent(new Event('change',{bubbles:true}));return {requested:value,actual,type:element.type,connected:element.isConnected,focused:document.activeElement===element};},value);observed.push(result);
  expect(result.connected).toBe(true);expect(result.focused).toBe(true);await expect(month).toBeFocused();await expect(page.locator('.main-stat')).toContainText('100,00');expect(await page.evaluate(key=>localStorage.getItem(key),KEY)).toBe(before);
 }
 await month.fill('2020-01');await expect(page.locator('.main-stat')).toContainText('25,00');await expect(page.locator('.main-stat')).not.toContainText('100,00');expect(await page.evaluate(key=>localStorage.getItem(key),KEY)).toBe(before);
 await testInfo.attach('native-month-event-evidence',{contentType:'application/json',body:JSON.stringify(observed,null,2)});
});

test('ordinary Tab reaches the semantic skip link and Enter focuses main without changing financial state',async({page})=>{
 const before=await page.evaluate(key=>localStorage.getItem(key),KEY),link=page.getByRole('link',{name:'Ir para conteúdo',exact:true});
 await page.keyboard.press('Tab');await expect(link).toBeFocused();await expect(link).toBeVisible();await expect(link).toHaveAttribute('href','#main');await expect(link).toHaveAttribute('tabindex','0');await page.keyboard.press('Enter');await expect(page.locator('#main')).toBeFocused();expect(await page.evaluate(key=>localStorage.getItem(key),KEY)).toBe(before);
});

test('toast has full opacity immediately and passes immediate Axe without rule suppression or settling delay',async({page},testInfo)=>{
 const before=await page.evaluate(key=>localStorage.getItem(key),KEY);await page.locator('[data-action="go-settings"]:visible').first().click();
 const observations=[];
 for(let attempt=0;attempt<3;attempt++){
  await page.getByRole('button',{name:'Abrir demonstração',exact:true}).click();const toast=page.locator('#toast');const styles=await toast.evaluate(node=>{const value=getComputedStyle(node);return {opacity:value.opacity,transition:value.transitionProperty,text:node.textContent};});observations.push(styles);
  expect(styles.opacity).toBe('1');expect(styles.transition.split(',').map(value=>value.trim())).not.toContain('opacity');await expect(toast).toHaveClass(/show/);
  const result=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();expect(result.violations.map(item=>({id:item.id,impact:item.impact,nodes:item.nodes.map(node=>node.target)}))).toEqual([]);
  expect(await page.evaluate(key=>localStorage.getItem(key),KEY)).toBe(before);await page.locator('.demo-banner').getByRole('button',{name:'Voltar aos meus dados',exact:true}).click();
 }
 await testInfo.attach('immediate-toast-evidence',{contentType:'application/json',body:JSON.stringify(observations,null,2)});
});
