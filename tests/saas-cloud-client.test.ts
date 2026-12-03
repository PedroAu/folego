import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CloudStore} from '../src/cloud.ts';
import {emptyState} from '../src/core.ts';
import type {State} from '../src/core.ts';

const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222';
const OP='33333333-3333-4333-8333-333333333333';
class MemoryStorage implements Storage {
 data=new Map<string,string>();get length(){return this.data.size;}clear(){this.data.clear();}getItem(k:string){return this.data.get(k)??null;}key(n:number){return [...this.data.keys()][n]??null;}removeItem(k:string){this.data.delete(k);}setItem(k:string,v:string){this.data.set(k,v);}
}
const state=(description='Synthetic'):State=>({...emptyState(),transactions:[{id:'t1',description,amountCents:1200,type:'expense',date:'2026-10-20',category:'Outros',source:'manual'}]});
const envelope=(accountId=A,revision=0,snapshot:State|null=null)=>({accountId,revision,snapshot,updatedAt:revision?'2026-10-20T12:00:00Z':null});
function deferred<T>(){let resolve!:(value:T)=>void;const promise=new Promise<T>(done=>{resolve=done;});return {promise,resolve};}
function fixture(storage=new MemoryStorage()){
 let owner=A,revision=0,snapshot:State|null=null;const calls:{url:string;method:string;body?:string}[]=[];
 let intercept:((url:string,options?:RequestInit)=>Promise<Response>|Response|undefined)|undefined;
 const request=(async(url,options)=>{const path=String(url);calls.push({url:path,method:options?.method??'GET',body:options?.body as string|undefined});const result=intercept?.(path,options);if(result)return result;
  assert.equal(options?.credentials,'same-origin');assert.equal(options?.cache,'no-store');assert.equal(options?.redirect,'manual');assert.equal((options?.headers as Record<string,string>)['X-Finance-App'],'1');
  if(path==='/api/capabilities')return Response.json({version:1,financeApi:'v1'});
  if(path==='/api/v1/account')return Response.json({accountId:owner,status:'active'});
  if(path==='/api/v1/finance/history')return Response.json({history:[]});
  if(path==='/api/v1/finance/snapshot'&&options?.method==='GET')return Response.json(envelope(owner,revision,snapshot));
  if(path==='/api/v1/finance/snapshot'&&options?.method==='PUT'){const body=JSON.parse(String(options.body));assert.equal(body.expectedAccountId,owner);assert.equal(body.expectedUserId,undefined);assert.equal(body.protocol,undefined);assert.equal(body.version,undefined);revision++;snapshot=body.snapshot;return Response.json(envelope(owner,revision,snapshot));}
  if(path==='/api/v1/finance/restore'){revision++;snapshot=state('Restored');return Response.json(envelope(owner,revision,snapshot));}
  throw new Error(`Unexpected route ${path}`);
 }) as typeof fetch;
 const client=new CloudStore(storage,request);return {storage,client,calls,setOwner(value:string){owner=value;revision=0;snapshot=null;},setRemote(r:number,s:State|null){revision=r;snapshot=s;},intercept(fn:typeof intercept){intercept=fn;},request};
}

test('v1 resolves capabilities then active account before touching its namespace',async()=>{
 const storage=new MemoryStorage();let accountResolved=false;const original=storage.getItem.bind(storage);storage.getItem=k=>{if(k.startsWith('folego-cloud-v2:'))assert.equal(accountResolved,true);return original(k);};
 const f=fixture(storage);f.intercept((url)=>{if(url==='/api/v1/account'){accountResolved=true;return Response.json({accountId:A,status:'active'});}});
 await f.client.refresh();assert.deepEqual(f.calls.slice(0,3).map(call=>call.url),['/api/capabilities','/api/v1/account','/api/v1/finance/snapshot']);assert.equal(f.client.protocol,'v1');assert.equal(f.client.ownerId,A);assert.equal(f.client.accountId,A);assert.equal(f.client.current?.userId,undefined);
 await f.client.write(state());assert.equal(f.client.ready,true);assert.match(storage.getItem(`folego-cloud-v2:${A}`)!,/"version":2,"protocol":"v1"/);assert.equal(storage.getItem('folego-cloud-last-account-v2'),A);assert.equal(storage.getItem(`folego-cloud-v1:${A}`),null);
});

test('malformed/inactive account fails before namespace access and never falls back',async()=>{
 for(const account of [{accountId:'subject',status:'active'},{accountId:A,status:'suspended'},{accountId:A}]){const f=fixture();f.intercept(url=>url==='/api/v1/account'?Response.json(account):undefined);await f.client.refresh();assert.equal(f.client.current,null);assert.equal(f.client.protocol,null);assert.equal(f.client.ready,false);assert.equal(f.storage.length,0);assert.equal(f.calls.some(call=>call.url.includes('/api/cloud/')),false);}
});

test('capability unavailable/503/malformed/offline does not select protocol from stored pointers',async()=>{
 for(const response of [Response.json({version:1,financeApi:'unavailable'}),Response.json({error:{message:'Sanitized unavailable'}},{status:503}),Response.json({version:1,financeApi:'future'})]){const f=fixture();f.storage.setItem('folego-cloud-last-account-v2',A);f.storage.setItem(`folego-cloud-v2:${A}`,JSON.stringify({version:2,protocol:'v1',snapshot:envelope(A,1,state('A secret'))}));f.intercept(url=>url==='/api/capabilities'?response:undefined);await f.client.refresh();assert.equal(f.calls.length,1);assert.equal(f.client.current,null);assert.equal(f.client.ownerId,null);assert.equal(f.client.state.transactions.length,0);assert.equal(f.client.status,'error');}
});

test('v1 401/403/409/503 and parsing failure never request legacy',async()=>{
 for(const status of [401,403,409,503]){const f=fixture();f.intercept(url=>url==='/api/v1/finance/snapshot'?Response.json({error:{code:'FAIL',message:'Sanitized'}},{status}):undefined);await f.client.refresh();assert.equal(f.client.ready,false);assert.equal(f.client.current,null);assert.equal(f.calls.some(call=>call.url.includes('/api/cloud/')),false);assert.equal(f.storage.length,0);}
 const f=fixture();f.intercept(url=>url==='/api/v1/finance/snapshot'?new Response('{broken'):undefined);await f.client.refresh();assert.equal(f.client.current,null);assert.equal(f.client.status,'error');assert.equal(f.calls.some(call=>call.url.includes('/api/cloud/')),false);
});

test('snapshot owner must equal freshly resolved UUID and userId cannot stand in for it',async()=>{
 for(const wrong of [envelope(B),{...envelope(A),userId:'subject'},{userId:A,revision:0,snapshot:null,updatedAt:null}]){const f=fixture();f.intercept(url=>url==='/api/v1/finance/snapshot'?Response.json(wrong):undefined);await f.client.refresh();assert.equal(f.client.current,null);assert.equal(f.storage.length,0);}
});

test('lost acknowledgment preserves exact v1 body and retries same UUID/base after reopen',async()=>{
 const f=fixture();let first:string|undefined,fail=true;f.intercept((url,options)=>{if(url==='/api/v1/finance/snapshot'&&options?.method==='PUT'){if(!first)first=String(options.body);else assert.equal(options.body,first);f.setRemote(1,state());if(fail)throw new Error('lost ack');return Response.json(envelope(A,1,state()));}});
 await f.client.refresh();await assert.rejects(()=>f.client.write(state()));const raw=f.storage.getItem(`folego-cloud-v2:${A}:pending`);assert.ok(raw);assert.equal(JSON.parse(raw).body,first);assert.equal(f.client.current?.revision,0);
 const reopened=new CloudStore(f.storage,f.request);await reopened.refresh();assert.equal(reopened.status,'conflict');assert.equal(reopened.current?.revision,0);assert.ok(reopened.pending);fail=false;await reopened.retry();assert.equal(reopened.current?.revision,1);assert.equal(reopened.pending,null);assert.equal(f.storage.getItem(`folego-cloud-v2:${A}:pending`),null);
});

test('offline cold opening and demo exit never authenticate cached copy or pending',async()=>{
 const f=fixture();f.setRemote(3,state('Own old cache'));await f.client.refresh();const original=f.storage.getItem(`folego-cloud-v2:${A}`);let calls=0;const reopened=new CloudStore(f.storage,(async()=>{calls++;throw new Error('offline');}) as typeof fetch);await reopened.refresh();assert.equal(reopened.current,null);assert.equal(reopened.protocol,null);assert.equal(reopened.ownerId,null);assert.equal(reopened.state.transactions.length,0);assert.equal(reopened.ready,false);assert.equal(calls,1);
 reopened.openLocalCopy(`v1:${A}`);assert.equal((reopened.current as {revision:number}|null)?.revision,3);assert.equal(reopened.state.transactions[0].description,'Own old cache');assert.equal(reopened.ownerId,null);assert.equal(reopened.protocol,null);assert.equal(reopened.ready,false);assert.match(reopened.message,/Cópia local.*Não autenticada/);await assert.rejects(()=>reopened.write(state()),/Sincronize/);assert.equal(calls,1);assert.equal(f.storage.getItem(`folego-cloud-v2:${A}`),original);
 reopened.resumeFromCache();assert.equal(reopened.current,null);assert.equal(reopened.ownerId,null);
});

test('refresh invalidates old epoch immediately and delayed A load cannot display over B',async()=>{
 const f=fixture();const old=deferred<Response>(),started=deferred<boolean>();let delay=true;f.intercept((url)=>{if(url==='/api/v1/finance/snapshot'&&delay){delay=false;started.resolve(true);return old.promise;}});
 const a=f.client.refresh();await started.promise;f.setOwner(B);await f.client.refresh();assert.equal(f.client.accountId,B);old.resolve(Response.json(envelope(A,4,state('Hidden A'))));await a;assert.equal(f.client.accountId,B);assert.equal(f.client.state.transactions.length,0);assert.equal(f.storage.getItem(`folego-cloud-v2:${A}`),null);
});

for(const operation of ['write','restore'] as const)test(`A to B during inflight ${operation} leaves A pending and rejects old response`,async()=>{
 const f=fixture();await f.client.refresh();const old=deferred<Response>(),started=deferred<boolean>();f.intercept((_url,options)=>{if(options?.method===(operation==='write'?'PUT':'POST')){started.resolve(true);return old.promise;}});
 const promise=operation==='write'?f.client.write(state('A draft')):f.client.restore(1);const rejected=assert.rejects(()=>promise,/mudou/);await started.promise;const pending=f.storage.getItem(`folego-cloud-v2:${A}:pending`);assert.ok(pending);f.setOwner(B);await f.client.refresh();assert.equal(f.client.accountId,B);assert.equal(f.client.current?.revision,0);assert.equal(f.client.pending,null);old.resolve(Response.json(envelope(A,1,state('Old A'))));await rejected;assert.equal(f.client.accountId,B);assert.equal(f.client.state.transactions.length,0);assert.equal(f.storage.getItem(`folego-cloud-v2:${A}:pending`),pending);assert.equal(f.storage.getItem(`folego-cloud-v2:${B}:pending`),null);
});

test('old A save response cannot remove B pending or replace B error status',async()=>{
 const f=fixture();await f.client.refresh();const old=deferred<Response>(),started=deferred<boolean>();f.intercept((_url,options)=>{if(options?.method==='PUT'){started.resolve(true);return old.promise;}});const promise=f.client.write(state('A'));const rejected=assert.rejects(()=>promise);await started.promise;
 const pendingB=JSON.stringify({version:2,protocol:'v1',body:JSON.stringify({baseRevision:0,mutationId:OP,expectedAccountId:B,snapshot:state('B draft'),reason:'save'})});f.storage.setItem(`folego-cloud-v2:${B}:pending`,pendingB);f.setOwner(B);await f.client.refresh();assert.equal(f.client.status,'conflict');old.resolve(Response.json(envelope(A,1,state('A'))));await rejected;assert.equal(f.client.accountId,B);assert.equal(f.client.pending?.expectedAccountId,B);assert.equal(f.client.status,'conflict');assert.equal(f.storage.getItem(`folego-cloud-v2:${B}:pending`),pendingB);
});

test('revalidation owner change clears memory without sending persisted A operation to B',async()=>{
 const f=fixture();await f.client.refresh();f.setOwner(B);await assert.rejects(()=>f.client.write(state('A draft')),/mudou/);assert.equal(f.client.current,null);assert.equal(f.client.ownerId,null);assert.ok(f.storage.getItem(`folego-cloud-v2:${A}:pending`));assert.equal(f.calls.filter(call=>call.method==='PUT').length,0);assert.equal(f.storage.getItem(`folego-cloud-v2:${B}:pending`),null);
});

test('protocol change before mutation fails closed and preserves original v1 pending',async()=>{
 const f=fixture();await f.client.refresh();f.intercept(url=>url==='/api/capabilities'?Response.json({version:1,financeApi:'legacy'}):undefined);await assert.rejects(()=>f.client.write(state()),/protocolo/);assert.equal(f.client.current,null);assert.ok(f.storage.getItem(`folego-cloud-v2:${A}:pending`));assert.equal(f.calls.some(call=>call.url.includes('/api/cloud/')),false);assert.equal(f.calls.filter(call=>call.method==='PUT').length,0);
});

test('401 and 403 during mutation remove visible authenticated data, preserve namespace bytes',async()=>{
 for(const status of [401,403]){const f=fixture();await f.client.refresh();f.intercept((_url,options)=>options?.method==='PUT'?Response.json({error:{message:'Denied'}},{status}):undefined);await assert.rejects(()=>f.client.write(state()));assert.equal(f.client.status,'auth');assert.equal(f.client.ownerId,null);assert.equal(f.client.current,null);assert.equal(f.client.pending,null);assert.ok(f.storage.getItem(`folego-cloud-v2:${A}:pending`));assert.ok(f.storage.getItem(`folego-cloud-v2:${A}`));}
});

test('stale import confirmation is invalidated by owner, epoch, and remote revision',async()=>{
 const f=fixture();await f.client.refresh();const confirmation=f.client.capture();await f.client.refresh();await assert.rejects(()=>f.client.write(state(),'import',confirmation),/mudou/);assert.equal(f.calls.filter(call=>call.method==='PUT').length,0);
 const current=f.client.capture();f.setRemote(2,state('Changed remotely'));await assert.rejects(()=>f.client.write(state(),'import',current),/versão mudou/);assert.equal(f.client.current?.revision,2);assert.equal(f.client.status,'conflict');assert.equal(f.storage.getItem(`folego-cloud-v2:${A}:pending`),null);assert.equal(f.calls.filter(call=>call.method==='PUT').length,0);
 await f.client.refresh();const a=f.client.capture();f.setOwner(B);await f.client.refresh();await assert.rejects(()=>f.client.write(state(),'import',a),/mudou/);assert.equal(f.storage.getItem(`folego-cloud-v2:${B}:pending`),null);
});

test('confirmed current import revalidates revision and writes one CAS operation',async()=>{
 const f=fixture();await f.client.refresh();await f.client.write(state('Imported'),'import',f.client.capture());assert.equal(f.client.current?.revision,1);assert.equal(f.calls.filter(call=>call.method==='PUT').length,1);assert.equal(f.client.state.transactions[0].description,'Imported');
});

test('history uses selected v1 transport and discards response after epoch change',async()=>{
 const f=fixture();await f.client.refresh();assert.deepEqual(await f.client.history(),[]);const old=deferred<Response>(),started=deferred<boolean>();f.intercept(url=>{if(url==='/api/v1/finance/history'){started.resolve(true);return old.promise;}});const promise=f.client.history(),rejected=assert.rejects(()=>promise,/mudou/);await started.promise;f.setOwner(B);await f.client.refresh();old.resolve(Response.json({history:[{revision:1}]}));await rejected;assert.equal(f.client.accountId,B);
});

test('legacy orphan caches/pending/personal source are never copied into account namespace',async()=>{
 const f=fixture();const raw=JSON.stringify({userId:'subject-old',revision:1,snapshot:state('Old personal'),updatedAt:'2026-10-20'}),pending='{broken legacy attempt';f.storage.setItem('folego-cloud-v1:subject-old',raw);f.storage.setItem('folego-cloud-v1:subject-old:pending',pending);f.storage.setItem('folego-personal-v1',JSON.stringify(state('Orphan personal')));await f.client.refresh();assert.equal(f.client.pending,null);assert.equal(f.client.state.transactions.length,0);assert.equal(f.storage.getItem('folego-cloud-v1:subject-old'),raw);assert.equal(f.storage.getItem('folego-cloud-v1:subject-old:pending'),pending);assert.match(f.client.exportLocalCopy('legacy:subject-old'),/broken legacy attempt/);assert.equal(f.calls.filter(call=>call.method==='PUT').length,0);
});

test('legacy pending replay under v1 keeps original endpoint, raw order, mutation UUID and base',async()=>{
 const f=fixture();const raw=`{ "reason":"save", "snapshot":${JSON.stringify(state('Original'))}, "expectedUserId":"subject-old", "mutationId":"${OP}", "baseRevision":7 }`;
 f.storage.setItem('folego-cloud-v1:subject-old:pending',raw);await f.client.refresh();let puts=0;f.intercept((url,options)=>{if(url==='/api/cloud/snapshot'){if(options?.method==='PUT'){puts++;assert.equal(options.body,raw);return Response.json({userId:'subject-old',revision:8,snapshot:state('Original'),updatedAt:'2026-10-20'});}return Response.json({userId:'subject-old',revision:8,snapshot:state('Original'),updatedAt:'2026-10-20'});}});
 await f.client.retryLegacyPending('legacy:subject-old');assert.equal(puts,1);assert.equal(f.storage.getItem('folego-cloud-v1:subject-old:pending'),null);assert.equal(f.client.accountId,A);assert.equal(f.calls.filter(call=>call.method==='PUT'&&call.url.includes('/api/v1/')).length,0);
});

test('wrong identity or pruned legacy retry is retained without fallback or new mutation',async()=>{
 for(const mode of ['wrong-owner','pruned']){const f=fixture(),raw=JSON.stringify({expectedUserId:'old-subject',baseRevision:4,mutationId:OP,restoreRevision:2});f.storage.setItem('folego-cloud-v1:old-subject:pending',raw);await f.client.refresh();f.intercept((url,options)=>url.startsWith('/api/cloud/')?options?.method==='POST'?Response.json({message:'Resultado podado; reconcilie'},{status:409}):Response.json({userId:mode==='wrong-owner'?'different':'old-subject',revision:9,snapshot:null,updatedAt:'2026-10-20'}):undefined);await assert.rejects(()=>f.client.retryLegacyPending('legacy:old-subject'));assert.equal(f.storage.getItem('folego-cloud-v1:old-subject:pending'),raw);assert.equal(f.calls.filter(call=>call.method==='PUT').length,0);if(mode==='wrong-owner')assert.equal(f.calls.filter(call=>call.method==='POST').length,0);else assert.equal(f.calls.find(call=>call.method==='POST')?.body,raw);}
});

test('explicit load cloud archives exact damaged/pending bytes before removal',async()=>{
 const f=fixture();const raw='{broken v2 operation';f.storage.setItem(`folego-cloud-v2:${A}:pending`,raw);await f.client.refresh();assert.equal(f.client.damagedPending,raw);await f.client.loadCloud();assert.equal(f.client.ready,true);assert.equal(f.storage.getItem(`folego-cloud-v2:${A}:pending`),null);assert.equal(f.storage.getItem(`folego-cloud-recovery-v1:${A}`),raw);
});

test('oversized streamed response fails closed without writing namespace or fallback',async()=>{
 const f=fixture();f.intercept(url=>url==='/api/v1/finance/snapshot'?new Response(new ReadableStream({start(controller){controller.enqueue(new Uint8Array(10_000_001));controller.close();}})):undefined);await f.client.refresh();assert.equal(f.client.current,null);assert.equal(f.client.status,'error');assert.equal(f.storage.length,0);assert.equal(f.calls.some(call=>call.url.includes('/api/cloud/')),false);
});

for(const operation of ['history','loadCloud','legacy'] as const)test(`authorization removed during ${operation} clears visible state and preserves source`,async()=>{
 const f=fixture();const raw=JSON.stringify({expectedUserId:'old-subject',baseRevision:0,mutationId:OP,restoreRevision:1});f.storage.setItem('folego-cloud-v1:old-subject:pending',raw);await f.client.refresh();
 f.intercept((url)=>{if((operation==='history'&&url.endsWith('/history'))||(operation==='loadCloud'&&url==='/api/v1/finance/snapshot')||(operation==='legacy'&&url==='/api/cloud/snapshot'))return Response.json({error:{message:'Revoked'}},{status:403});});
 await assert.rejects(()=>operation==='history'?f.client.history():operation==='loadCloud'?f.client.loadCloud():f.client.retryLegacyPending('legacy:old-subject'));assert.equal(f.client.current,null);assert.equal(f.client.ownerId,null);assert.equal(f.client.status,'auth');assert.equal(f.storage.getItem('folego-cloud-v1:old-subject:pending'),raw);
});

test('late unauthorized A response never clears ready B',async()=>{
 const f=fixture();await f.client.refresh();const old=deferred<Response>(),started=deferred<boolean>();f.intercept((url)=>{if(url.endsWith('/history')){started.resolve(true);return old.promise;}});const promise=f.client.history(),rejected=assert.rejects(()=>promise);await started.promise;f.setOwner(B);await f.client.refresh();old.resolve(Response.json({error:{message:'Old revoked request'}},{status:401}));await rejected;assert.equal(f.client.accountId,B);assert.equal(f.client.ready,true);assert.equal(f.client.status,'ready');
});

test('changed pending in same namespace is never overwritten or removed after old acknowledgment',async()=>{
 const f=fixture();await f.client.refresh();const old=deferred<Response>(),started=deferred<boolean>();f.intercept((_url,options)=>{if(options?.method==='PUT'){started.resolve(true);return old.promise;}});const promise=f.client.write(state('Attempt A')),rejected=assert.rejects(()=>promise,/operação local mudou/);await started.promise;const other=JSON.stringify({version:2,protocol:'v1',body:JSON.stringify({expectedAccountId:A,baseRevision:0,mutationId:OP,snapshot:state('Other local pending'),reason:'save'})});f.storage.setItem(`folego-cloud-v2:${A}:pending`,other);old.resolve(Response.json(envelope(A,1,state('Attempt A'))));await rejected;assert.equal(f.storage.getItem(`folego-cloud-v2:${A}:pending`),other);assert.equal(f.client.current?.revision,0);await assert.rejects(()=>f.client.retry(),/preservar a tentativa/);assert.equal(f.storage.getItem(`folego-cloud-v2:${A}:pending`),other);
});

// Synthetic byte accounting for deterministic quota failures; it does not model a browser's real quota.
class QuotaStorage extends MemoryStorage {
 limit=6_000;writes=0;
 bytes(){return [...this.data].reduce((sum,[key,value])=>sum+new TextEncoder().encode(key+value).byteLength,0);}
 override setItem(key:string,value:string){this.writes++;const old=this.getItem(key),size=this.bytes()-new TextEncoder().encode(key+(old??'')).byteLength+new TextEncoder().encode(key+value).byteLength+(old===null?new TextEncoder().encode(key).byteLength:0);if(size>this.limit)throw new DOMException('Synthetic storage quota','QuotaExceededError');super.setItem(key,value);}
}

test('100 import confirmation preparations/cancellations do not write recovery or use quota',async()=>{
 const storage=new QuotaStorage(),f=fixture(storage);await f.client.refresh();const before=[...storage.data],writes=storage.writes,bytes=storage.bytes();for(let i=0;i<100;i++){const ticket=f.client.prepareImport(state('Candidate'),'Synthetic file',f.client.capture());assert.equal(ticket.occupied,false);assert.ok(Object.isFrozen(ticket));assert.equal(f.client.recoveryCopies().length,0);}assert.deepEqual([...storage.data],before);assert.equal(storage.writes,writes);assert.equal(storage.bytes(),bytes);assert.equal(f.calls.some(call=>call.method==='PUT'),false);
});

test('confirmed imports reserve one slot and never overwrite a different backup across many confirmations',async()=>{
 const storage=new QuotaStorage(),f=fixture(storage);await f.client.refresh();const original=f.client.prepareImport(state('First import'),'Synthetic file');await f.client.confirmImport(original);const slot=`folego-import-recovery-v1:${A}`,raw=storage.getItem(slot);assert.equal(raw,original.backup);const count=storage.length;
 for(let i=0;i<12;i++){const next=f.client.prepareImport(state(`Import ${i}`),'Synthetic file');assert.equal(next.occupied,true);await assert.rejects(()=>f.client.confirmImport(next),/Já existe um backup diferente/);assert.equal(storage.getItem(slot),raw);assert.equal(storage.length,count);}
 assert.equal(f.calls.filter(call=>call.method==='PUT').length,1);assert.equal(f.client.recoveryCopies().length,1);assert.equal(f.client.state.transactions[0].description,'First import');
});

test('import slot quota failure is actionable and sends no mutation without recoverable backup',async()=>{
 const storage=new QuotaStorage(),f=fixture(storage);await f.client.refresh();const before=[...storage.data];const ticket=f.client.prepareImport(state(),'Synthetic file');storage.limit=storage.bytes()+10;await assert.rejects(()=>f.client.confirmImport(ticket),/preservar o backup.*Nenhuma alteração foi enviada/);assert.deepEqual([...storage.data],before);assert.equal(f.calls.some(call=>call.method==='PUT'),false);assert.equal(f.client.pending,null);assert.equal(f.client.ready,true);
});

test('confirmed backup fitting but pending exceeding quota still blocks every PUT and keeps recovery',async()=>{
 const storage=new QuotaStorage(),f=fixture(storage);await f.client.refresh();const ticket=f.client.prepareImport(state(),'Synthetic file'),slotBytes=new TextEncoder().encode(ticket.slot+ticket.backup).byteLength;storage.limit=storage.bytes()+slotBytes+5;await assert.rejects(()=>f.client.confirmImport(ticket),/preservar a tentativa de salvamento/);assert.equal(storage.getItem(ticket.slot),ticket.backup);assert.equal(storage.getItem(`folego-cloud-v2:${A}:pending`),null);assert.equal(f.calls.some(call=>call.method==='PUT'),false);assert.equal(f.client.current?.revision,0);
});

test('many explicit loads reuse identical raw recovery slot without accumulating copies',async()=>{
 const storage=new QuotaStorage(),f=fixture(storage),raw='{unknown result raw bytes';storage.setItem(`folego-cloud-v2:${A}:pending`,raw);await f.client.refresh();await f.client.loadCloud();const slot=`folego-cloud-recovery-v1:${A}`,count=storage.length,bytes=storage.bytes();assert.equal(storage.getItem(slot),raw);
 for(let i=0;i<25;i++){storage.setItem(`folego-cloud-v2:${A}:pending`,raw);await f.client.refresh();await f.client.loadCloud();assert.equal(storage.getItem(slot),raw);assert.equal(storage.length,count);assert.equal(storage.bytes(),bytes);}
 assert.equal(f.client.recoveryCopies().length,1);
});

test('different pending cannot replace occupied recovery and source bytes stay intact until verified cleanup',async()=>{
 const storage=new QuotaStorage(),f=fixture(storage),slot=`folego-cloud-recovery-v1:${A}`,old='{old recovery retained',pending='{new damaged pending original';storage.setItem(slot,old);storage.setItem(`folego-cloud-v2:${A}:pending`,pending);await f.client.refresh();await assert.rejects(()=>f.client.loadCloud(),/Já existe um backup diferente/);assert.equal(storage.getItem(slot),old);assert.equal(storage.getItem(`folego-cloud-v2:${A}:pending`),pending);assert.equal(f.client.damagedPending,pending);
 assert.throws(()=>f.client.removeRecovery(slot,'wrong file'),/não corresponde/);assert.equal(storage.getItem(slot),old);const verified=f.client.exportRecovery(slot);f.client.removeRecovery(slot,verified);assert.equal(storage.getItem(slot),null);assert.equal(storage.getItem(`folego-cloud-v2:${A}:pending`),pending);await f.client.loadCloud();assert.equal(storage.getItem(slot),pending);assert.equal(storage.getItem(`folego-cloud-v2:${A}:pending`),null);
});

test('recovery quota failure leaves original pending/cache byte-for-byte and retry can proceed after explicit cleanup',async()=>{
 const storage=new QuotaStorage(),f=fixture(storage),pending='{pending must survive',historic='legacy bytes for explicit backup';storage.setItem('folego-import-recovery-historic-uuid',historic);storage.setItem(`folego-cloud-v2:${A}:pending`,pending);await f.client.refresh();const cache=storage.getItem(`folego-cloud-v2:${A}`);storage.limit=storage.bytes()+5;await assert.rejects(()=>f.client.loadCloud(),/preservar o backup de recuperação/);assert.equal(storage.getItem(`folego-cloud-v2:${A}:pending`),pending);assert.equal(storage.getItem(`folego-cloud-v2:${A}`),cache);assert.equal(storage.getItem('folego-import-recovery-historic-uuid'),historic);assert.equal(f.calls.some(call=>call.method==='PUT'||call.method==='POST'),false);
 f.client.removeRecovery('folego-import-recovery-historic-uuid',historic);storage.limit=6_000;await f.client.loadCloud();assert.equal(storage.getItem(`folego-cloud-recovery-v1:${A}`),pending);assert.equal(storage.getItem(`folego-cloud-v2:${A}:pending`),null);
});

test('historical recovery keys are managed explicitly without pruning financial caches/pending or other destinations',async()=>{
 const f=fixture(),keys=['folego-import-recovery-historic-uuid','folego-cloud-recovery-1720000000',`folego-cloud-recovery-legacy:subject:uuid`,`folego-import-recovery-v1:${B}`];for(const key of keys)f.storage.setItem(key,`raw:${key}`);const pending='{untouched';f.storage.setItem(`folego-cloud-v2:${B}:pending`,pending);await f.client.refresh();assert.equal(f.client.recoveryCopies().length,4);assert.throws(()=>f.client.removeRecovery(`folego-cloud-v2:${B}:pending`,pending),/Escolha um backup/);
 const old=f.client.exportRecovery(keys[0]);f.storage.setItem(keys[0],'concurrent different backup');assert.throws(()=>f.client.removeRecovery(keys[0],old),/não corresponde/);for(const key of keys.slice(1))assert.equal(f.storage.getItem(key),`raw:${key}`);assert.equal(f.storage.getItem(`folego-cloud-v2:${B}:pending`),pending);
});

test('cancelled import ticket is unusable after owner/epoch/revision changes and reserves no recovery slot',async()=>{
 const f=fixture();await f.client.refresh();const ticket=f.client.prepareImport(state(),'Synthetic file');f.setOwner(B);await f.client.refresh();await assert.rejects(()=>f.client.confirmImport(ticket),/mudou/);assert.equal(f.client.recoveryCopies().length,0);assert.equal(f.calls.some(call=>call.method==='PUT'),false);
});

test('identical confirmed recovery after lost import response is retained without slot churn',async()=>{
 const storage=new QuotaStorage(),f=fixture(storage);await f.client.refresh();const ticket=f.client.prepareImport(state(),'Synthetic file');let fail=true;f.intercept((_url,options)=>{if(options?.method==='PUT'&&fail)throw new Error('Synthetic lost ack');return undefined;});await assert.rejects(()=>f.client.confirmImport(ticket));const raw=storage.getItem(`folego-cloud-v2:${A}:pending`),backup=storage.getItem(ticket.slot);assert.ok(raw);assert.equal(backup,ticket.backup);assert.equal(f.client.recoveryCopies().length,1);fail=false;await f.client.retry();assert.equal(storage.getItem(`folego-cloud-v2:${A}:pending`),null);assert.equal(storage.getItem(ticket.slot),backup);assert.equal(f.client.recoveryCopies().length,1);
});

for(const failure of ['remote-revision','snapshot-network','snapshot-auth','final-auth-network'] as const)test(`import ${failure} preflight creates no slot, pending or PUT and preserves historical copies`,async()=>{
 const f=fixture();await f.client.refresh();const ticket=f.client.prepareImport(state('Incoming'),'Synthetic file');f.storage.setItem('folego-import-recovery-historic-uuid','old raw backup');let caps=0;
 f.intercept((url,options)=>{if(failure==='remote-revision'&&url==='/api/v1/finance/snapshot'&&options?.method==='GET')return Response.json(envelope(A,2,state('Remote new revision')));if(failure==='snapshot-network'&&url==='/api/v1/finance/snapshot')throw new Error('Synthetic preflight offline');if(failure==='snapshot-auth'&&url==='/api/v1/finance/snapshot')return Response.json({error:{message:'Synthetic revoked'}},{status:401});if(failure==='final-auth-network'&&url==='/api/capabilities'&&++caps===2)throw new Error('Synthetic final preflight offline');return undefined;});
 await assert.rejects(()=>f.client.confirmImport(ticket));assert.equal(f.storage.getItem(ticket.slot),null);assert.equal(f.storage.getItem(`folego-cloud-v2:${A}:pending`),null);assert.equal(f.calls.some(call=>call.method==='PUT'),false);assert.equal(f.storage.getItem('folego-import-recovery-historic-uuid'),'old raw backup');
});

test('remote preflight failure never removes or replaces a preexisting destination slot',async()=>{
 const f=fixture();await f.client.refresh();const slot=`folego-import-recovery-v1:${A}`,raw='{preexisting destination backup';f.storage.setItem(slot,raw);const ticket=f.client.prepareImport(state(),'Synthetic file');f.setRemote(4,state('Remote changed'));await assert.rejects(()=>f.client.confirmImport(ticket),/versão mudou/);assert.equal(f.storage.getItem(slot),raw);assert.equal(f.storage.getItem(`folego-cloud-v2:${A}:pending`),null);assert.equal(f.calls.some(call=>call.method==='PUT'),false);
});

test('after real PUT acknowledgment and pending cleanup a callback failure never removes recovery',async()=>{
 const f=fixture();const client=new CloudStore(f.storage,f.request,()=>{if(client.status==='ready'&&f.calls.some(call=>call.method==='PUT'))throw new Error('Synthetic UI callback failed after acknowledgment');});await client.refresh();const ticket=client.prepareImport(state('Accepted'),'Synthetic file');await assert.rejects(()=>client.confirmImport(ticket),/callback failed/);assert.equal(f.calls.filter(call=>call.method==='PUT').length,1);assert.equal(f.storage.getItem(`folego-cloud-v2:${A}:pending`),null);assert.equal(client.pending,null);assert.equal(client.current?.revision,1);assert.equal(f.storage.getItem(ticket.slot),ticket.backup);
});
