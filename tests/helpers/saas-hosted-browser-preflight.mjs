import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {chromium,expect} from '@playwright/test';
import {hostedControl,hostedBase,blockHostedExternalRequests} from './saas-hosted-control.ts';

// This is a separate gate before the 31 journeys: API/shell hash alone cannot prove HOSTED client mode.
const destination=fileURLToPath(new URL('../../qa/saas-01-hosted-runtime-checkpoint/',import.meta.url));
await mkdir(destination,{recursive:true});
const hello=await hostedControl('hello'),base=hostedBase();
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({serviceWorkers:'block',viewport:{width:1440,height:1000}});
await blockHostedExternalRequests(context);await context.tracing.start({screenshots:true,snapshots:true});
const page=await context.newPage(),requests=[];
page.on('request',request=>{const path=new URL(request.url()).pathname;if(path.startsWith('/api/'))requests.push({method:request.method(),path});});
let passed=false;
try{
 await page.goto(base+'/signin-with-chatgpt?return_to=/');
 await expect(page.getByRole('heading',{name:'Seu dinheiro, com direção.',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Dados e ajustes',exact:true}).first().click();
 await expect(page.getByRole('heading',{name:'Seu banco privado na nuvem',exact:true})).toBeVisible();
 await expect(page.getByRole('status').filter({hasText:/Sincronizado|Salvo na nuvem/}).first()).toBeVisible();
 assert.ok(requests.some(request=>request.method==='GET'&&request.path==='/api/capabilities'),'HOSTED bootstrap must resolve capabilities');
 assert.ok(requests.some(request=>request.method==='GET'&&request.path==='/api/cloud/snapshot'),'HOSTED bootstrap must read the real cloud adapter');
 assert.ok(requests.every(request=>request.method==='GET'),'Preflight must never mutate financial records');
 const current=await context.request.get(base+'/api/cloud/snapshot');assert.equal(current.status(),200);assert.deepEqual(await current.json(),{userId:'local_seedy',revision:0,snapshot:null,updatedAt:null});
 passed=true;
 await writeFile(join(destination,'browser-preflight.json'),JSON.stringify({passed,manifestHash:hello.manifestHash,hostedCloudVisible:true,requests},null,2)+'\n');
 process.stdout.write('HOSTED browser preflight passed before legacy journeys.\n');
}catch(error){
 await page.screenshot({path:join(destination,'browser-preflight-failure.png'),fullPage:true});
 await writeFile(join(destination,'browser-preflight.json'),JSON.stringify({passed,manifestHash:hello.manifestHash,error:error.message,requests},null,2)+'\n');
 throw error;
}finally{
 await context.tracing.stop(passed?{}:{path:join(destination,'browser-preflight-failure-trace.zip')});await context.close();await browser.close();
}
