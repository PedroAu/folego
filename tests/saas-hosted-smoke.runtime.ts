import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {hostedControl,hostedBase} from './helpers/saas-hosted-control.ts';
import type {HostedCounts} from './helpers/saas-hosted-control.ts';

// Explicit runtime gate: missing handshake fails closed. Not included in the unit-test glob.
test('hosted legacy adapters, shell release, authentication and unconfigured bank smoke',async()=>{
 const base=hostedBase(),hello=await hostedControl('hello');
 const counts=()=>hostedControl<HostedCounts>('counts');
 assert.equal(hello.ephemeral,true);assert.equal(hello.migrations.reapplied,false);
 const root=await fetch(base);assert.equal(root.status,200);assert.equal(createHash('sha256').update(Buffer.from(await root.arrayBuffer())).digest('hex'),hello.releaseHashes['/']);
 const asset=Object.keys(hello.releaseHashes).find(path=>path.startsWith('/assets/'));assert.ok(asset);const assetResponse=await fetch(base+asset);assert.equal(assetResponse.status,200);assert.equal(createHash('sha256').update(Buffer.from(await assetResponse.arrayBuffer())).digest('hex'),hello.releaseHashes[asset]);
 const health=await fetch(base+'/api/cloud/health');assert.equal(health.status,200);assert.match(health.headers.get('cache-control')??'',/no-store/);assert.equal((await health.json()).ready,true);
 const before=(await counts()).tables;
 const headerCases:Record<string,string>[]=[{},{'OAI-Authenticated-User-ID':'victim','OAI-Authenticated-User-Email':'victim@example.invalid'},{cookie:'folego_qa_session=forged'},{cookie:'folego_qa_session=fake; folego_qa_session=fake'}];
 for(const headers of headerCases){
  const response=await fetch(base+'/api/cloud/snapshot',{headers});assert.equal(response.status,401);assert.match(response.headers.get('cache-control')??'',/no-store/);
 }
 assert.deepEqual((await counts()).tables,before);
 const login=await fetch(base+'/signin-with-chatgpt?return_to=/',{redirect:'manual'});assert.equal(login.status,302);const cookie=login.headers.get('set-cookie')!.split(';')[0];
 const current=await fetch(base+'/api/cloud/snapshot',{headers:{cookie,'OAI-Authenticated-User-ID':'victim','OAI-Authenticated-User-Email':'victim@example.invalid'}});assert.equal(current.status,200);assert.deepEqual(await current.json(),{userId:'local_seedy',revision:0,snapshot:null,updatedAt:null});
 const capabilities=await fetch(base+'/api/capabilities',{headers:{cookie}});assert.equal(capabilities.status,200);assert.equal((await capabilities.json()).financeApi,'legacy');
 const bank=await fetch(base+'/api/bank/status',{headers:{cookie}});assert.equal(bank.status,200);assert.equal((await bank.json()).configured,false);
 await fetch(base+'/signout-with-chatgpt',{headers:{cookie},redirect:'manual'});assert.equal((await fetch(base+'/api/cloud/snapshot',{headers:{cookie}})).status,401);
 assert.deepEqual((await counts()).tables,before);assert.equal((await counts()).counters.realNetwork,0);assert.equal((await counts()).counters.outboundDenied,0);
 await assert.rejects(hostedControl('hello',{...process.env,FOLEGO_QA_RUN_ID:'other-run'}),/mismatch/);
});
