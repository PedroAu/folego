import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CloudStore as BaseCloudStore} from '../src/cloud.ts';
import {emptyState} from '../src/core.ts';
import type {State} from '../src/core.ts';
class MemoryStorage implements Storage {
 data=new Map<string,string>();get length(){return this.data.size;}clear(){this.data.clear();}getItem(k:string){return this.data.get(k)??null;}key(n:number){return [...this.data.keys()][n]??null;}removeItem(k:string){this.data.delete(k);}setItem(k:string,v:string){this.data.set(k,v);}
}
// Existing cases exercise the legacy adapter; capabilities is now an explicit authenticated prerequisite.
class CloudStore extends BaseCloudStore {
 constructor(storage:Storage,request:typeof fetch){super(storage,((url,options)=>String(url)==='/api/capabilities'?Promise.resolve(Response.json({version:1,financeApi:'legacy'})):request(url,options)) as typeof fetch);}
}
const state=(description='Teste'):State=>({...emptyState(),transactions:[{id:'t1',description,amountCents:12345,type:'expense',date:'2026-10-12',category:'Outros',source:'manual'}]});
const envelope=(revision=0,snapshot:State|null=null,userId='owner')=>({userId,revision,snapshot,updatedAt:revision?'2026-10-12T12:00:00Z':null});
test('client saves with same-origin credentials and scopes cache to server identity',async()=>{
 const storage=new MemoryStorage();let saved=false;
 const client=new CloudStore(storage,(async(_url,options)=>{
  assert.equal(options?.credentials,'same-origin');assert.equal(options?.cache,'no-store');
  if(options?.method==='PUT'){const body=JSON.parse(String(options.body));assert.equal(body.baseRevision,0);assert.ok(body.mutationId);assert.equal(body.userId,undefined);assert.equal(body.expectedUserId,'owner');saved=true;return Response.json(envelope(1,body.snapshot));}return Response.json(envelope());
 }) as typeof fetch);
 await client.refresh();await client.write(state());assert.equal(saved,true);assert.equal(client.status,'ready');assert.equal(client.current?.revision,1);assert.equal(client.pending,null);assert.match(storage.getItem('folego-cloud-v1:owner')!,/Teste/);assert.equal(storage.getItem('folego-cloud-v1:owner:pending'),null);
});
test('lost acknowledgment survives reload and retries the identical mutation',async()=>{
 const storage=new MemoryStorage();let attempted:string|undefined;let fail=true;let puts=0;
 const request=(async(_url,options)=>{
  if(options?.method==='PUT'){puts++;if(!attempted)attempted=String(options.body);else assert.equal(String(options.body),attempted);if(fail)throw new TypeError('network');return Response.json(envelope(1,state()));}
  return Response.json(envelope(puts?1:0,puts?state():null));
 }) as typeof fetch;
 const first=new CloudStore(storage,request);await first.refresh();await assert.rejects(()=>first.write(state()));assert.equal(first.current?.revision,0);assert.ok(first.pending);assert.equal(first.status,'offline');
 const reopened=new CloudStore(storage,request);await reopened.refresh();assert.ok(reopened.pending);assert.equal(reopened.current?.revision,0);fail=false;await reopened.retry();assert.equal(reopened.pending,null);assert.equal(reopened.current?.revision,1);assert.equal(puts,2);
});
test('conflicting write preserves acknowledged cache and attempted draft',async()=>{
 const storage=new MemoryStorage();let remote=0;
 const client=new CloudStore(storage,(async(_url,options)=>options?.method==='PUT'?Response.json({message:'Conflito',revision:2},{status:409}):Response.json(envelope(remote,remote?state('Outro aparelho'):null))) as typeof fetch);
 await client.refresh();remote=2;await assert.rejects(()=>client.write(state('Meu rascunho')));assert.equal(client.status,'conflict');assert.equal(client.current?.revision,0);assert.equal(client.pending?.snapshot?.transactions[0].description,'Meu rascunho');
 await assert.rejects(()=>client.write(state('Alterado')),/operação pendente/);
 await client.loadCloud();assert.equal(client.current?.revision,2);assert.equal(client.pending,null);assert.equal(client.state.transactions[0].description,'Outro aparelho');
});
test('cold offline requires explicit local recovery without claiming authentication or synchronization',async()=>{
 const storage=new MemoryStorage();const a=new CloudStore(storage,(async()=>Response.json(envelope(3,state()))) as typeof fetch);await a.refresh();
 const b=new CloudStore(storage,(async()=>{throw new TypeError('network');}) as typeof fetch);await b.refresh();assert.equal(b.status,'offline');assert.equal(b.ready,false);assert.equal(b.current,null);assert.equal(b.state.transactions.length,0);assert.equal(b.protocol,null);assert.equal(b.ownerId,null);const raw=storage.getItem('folego-cloud-v1:owner');b.openLocalCopy('legacy:owner');assert.equal((b.current as {revision:number}|null)?.revision,3);assert.equal(b.state.transactions.length,1);assert.equal(b.ready,false);assert.equal(b.protocol,null);assert.equal(b.ownerId,null);assert.match(b.message,/Cópia local.*Não autenticada/);assert.equal(storage.getItem('folego-cloud-v1:owner'),raw);await assert.rejects(()=>b.write(state()),/Sincronize/);
});
test('401 clears visible data and never falls back to another account cache',async()=>{
 const storage=new MemoryStorage();const a=new CloudStore(storage,(async()=>Response.json(envelope(3,state()))) as typeof fetch);await a.refresh();
 const b=new CloudStore(storage,(async()=>Response.json({message:'Entre'},{status:401})) as typeof fetch);await b.refresh();assert.equal(b.status,'auth');assert.equal(b.current,null);assert.equal(b.state.transactions.length,0);
});
test('switching authenticated accounts uses separate state and pending namespaces',async()=>{
 const storage=new MemoryStorage();let user='one';
 const client=new CloudStore(storage,(async()=>Response.json(envelope(user==='one'?1:0,user==='one'?state():null,user))) as typeof fetch);await client.refresh();user='two';await client.refresh();assert.equal(client.current?.userId,'two');assert.equal(client.state.transactions.length,0);assert.ok(storage.getItem('folego-cloud-v1:one'));
});
test('lost restore acknowledgment persists operation and retries the same UUID after reload',async()=>{
 const storage=new MemoryStorage();let firstBody:string|undefined;let fail=true;let posts=0;
 const request=(async(_url,options)=>{
  if(options?.method==='POST'){posts++;if(!firstBody)firstBody=String(options.body);else assert.equal(String(options.body),firstBody);if(fail)throw new TypeError('network');return Response.json(envelope(4,state('Recuperado')));}
  return Response.json(envelope(posts?4:3,state(posts?'Recuperado':'Atual')));
 }) as typeof fetch;
 const a=new CloudStore(storage,request);await a.refresh();await assert.rejects(()=>a.restore(1));assert.equal(a.pending?.restoreRevision,1);assert.equal(a.current?.revision,3);
 const b=new CloudStore(storage,request);await b.refresh();fail=false;await b.retry();assert.equal(posts,2);assert.equal(b.current?.revision,4);assert.equal(b.pending,null);
});
test('damaged pending data is retained and blocks writes until explicit recovery',async()=>{
 const storage=new MemoryStorage();storage.setItem('folego-cloud-v1:owner:pending','{broken');
 const client=new CloudStore(storage,(async()=>Response.json(envelope(1,state()))) as typeof fetch);await client.refresh();
 assert.equal(client.status,'error');assert.equal(client.damagedPending,'{broken');assert.match(client.message,/arquivo foi preservado/);await assert.rejects(()=>client.write(state()),/Recupere/);assert.equal(storage.getItem('folego-cloud-v1:owner:pending'),'{broken');
 await client.loadCloud();assert.equal(client.damagedPending,null);assert.equal(client.status,'ready');
});
test('authentication redirects require login and never display cached records as current',async()=>{
 const storage=new MemoryStorage();const a=new CloudStore(storage,(async()=>Response.json(envelope(3,state()))) as typeof fetch);await a.refresh();
 const b=new CloudStore(storage,(async(_url,options)=>{assert.equal(options?.redirect,'manual');return new Response(null,{status:302,headers:{Location:'/signin-with-chatgpt'}});}) as typeof fetch);
 await b.refresh();assert.equal(b.status,'auth');assert.equal(b.current,null);assert.match(b.message,/Entre novamente/);
});
