import test from 'node:test';
import assert from 'node:assert/strict';
import {handlePersonalBankRequest} from '../server/personal-bank.ts';
import {BANK_FIXTURE_ITEM,BANK_FIXTURE_OWNER,bankFixtureSecrets} from '../src/bank-cli.ts';

for(const stage of ['auth','authenticated'] as const)for(const status of [300,301,302,303,307,308,399])test(`personal bank uses edge-compatible manual redirect and rejects ${status} at ${stage} without reading or following`,async()=>{
 const target='https://redirect-canary.fixture.invalid/private?token=synthetic-never-expose',secret='synthetic-provider-body-never-expose';
 const calls:string[]=[],redirects:(RequestRedirect|undefined)[]=[];let reads=0,cancelled=0,locationReads=0,lengthReads=0;
 const provider:typeof globalThis.fetch=async(input,init)=>{
  const url=new URL(String(input));calls.push(url.origin+url.pathname);redirects.push(init?.redirect);
  if(stage==='authenticated'&&url.pathname==='/auth')return Response.json({apiKey:'qa-unit-token'});
  const stream=new ReadableStream<Uint8Array>({start(controller){controller.enqueue(new TextEncoder().encode(secret));},pull(){reads++;},cancel(){cancelled++;}},{highWaterMark:0});
  const response=new Response(stream,{status,headers:{Location:target,'Content-Type':'application/json','Content-Length':'999999999'}}),get=response.headers.get.bind(response.headers);
  response.headers.get=name=>{if(name.toLowerCase()==='location')locationReads++;if(name.toLowerCase()==='content-length')lengthReads++;return get(name);};return response;
 };
 const request=new Request('https://folego.fixture/api/bank/sync',{method:'POST',headers:{'Content-Type':'application/json','X-Finance-App':'1'},body:JSON.stringify({itemId:BANK_FIXTURE_ITEM,expectedUserId:BANK_FIXTURE_OWNER})});
 const response=await handlePersonalBankRequest(request,{userId:BANK_FIXTURE_OWNER,secrets:bankFixtureSecrets(),fetch:provider});
 assert.equal(response.status,502);const raw=await response.text();assert.deepEqual(Object.keys(JSON.parse(raw)),['message']);
 assert.deepEqual(redirects,Array(stage==='auth'?1:2).fill('manual'));
 assert.deepEqual(calls,stage==='auth'?['https://api.pluggy.ai/auth']:['https://api.pluggy.ai/auth',`https://api.pluggy.ai/items/${BANK_FIXTURE_ITEM}`]);
 assert.equal(reads,0);assert.equal(cancelled,1);assert.equal(locationReads,0);assert.equal(lengthReads,0);
 for(const value of [target,secret,'qa-unit-token',BANK_FIXTURE_ITEM,BANK_FIXTURE_OWNER])assert.equal(raw.includes(value),false);
});
