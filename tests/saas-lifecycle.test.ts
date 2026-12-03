import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CloudStore} from '../src/cloud.ts';
import {emptyState,type State} from '../src/core.ts';

const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222',OP='33333333-3333-4333-8333-333333333333';
const cache=(owner:string)=>`folego-cloud-v2:${owner}`,pending=(owner:string)=>`${cache(owner)}:pending`;
class MemoryStorage implements Storage {
  data=new Map<string,string>();get length(){return this.data.size;}clear(){this.data.clear();}getItem(key:string){return this.data.get(key)??null;}key(index:number){return [...this.data.keys()][index]??null;}removeItem(key:string){this.data.delete(key);}setItem(key:string,value:string){this.data.set(key,value);}
}
const state=(description:string):State=>({...emptyState(),transactions:[{id:'synthetic',description,amountCents:1234,type:'expense',date:'2026-10-20',category:'Outros',source:'manual'}]});
const envelope=(owner:string,revision=1,snapshot=state(owner===A?'A private':'B private'),protocol='v1')=>({...protocol==='v1'?{accountId:owner}:{userId:owner},revision,snapshot,updatedAt:'2026-10-20T12:00:00Z'});
function deferred<T>(){let resolve!:(value:T)=>void;const promise=new Promise<T>(done=>{resolve=done;});return {promise,resolve};}
type Intercept=(path:string,options?:RequestInit)=>Response|Promise<Response>|undefined;
function fixture(options:{protocol?:'legacy'|'v1';owner?:string}={}){
  const storage=new MemoryStorage(),calls:{path:string;method:string;body?:string}[]=[],remotes=new Map([[A,envelope(A)],[B,envelope(B)]]);
  let protocol=options.protocol??'v1',owner=options.owner??A,intercept:Intercept|undefined,notifications=0;
  const request=(async(url,init)=>{
    const path=String(url),method=init?.method??'GET';calls.push({path,method,body:init?.body as string|undefined});
    assert.equal(init?.credentials,'same-origin');assert.equal(init?.cache,'no-store');assert.equal(init?.redirect,'manual');assert.equal((init?.headers as Record<string,string>)['X-Finance-App'],'1');
    const intercepted=intercept?.(path,init);if(intercepted)return intercepted;
    if(path==='/api/capabilities')return Response.json({version:1,financeApi:protocol});
    if(path==='/api/v1/account')return Response.json({accountId:owner,status:'active'});
    if(path.endsWith('/snapshot')){
      const remote=remotes.get(owner)??envelope(owner,1,state('Legacy private'),protocol);
      if(method==='PUT'){const body=JSON.parse(String(init?.body));assert.equal(body.expectedAccountId??body.expectedUserId,owner);const saved=envelope(owner,remote.revision+1,body.snapshot,protocol);remotes.set(owner,saved);return Response.json(saved);}
      return Response.json(remote);
    }
    throw new Error(`Unexpected unit route ${path}`);
  }) as typeof fetch;
  const client=new CloudStore(storage,request,()=>{notifications++;});
  return {client,storage,calls,get notifications(){return notifications;},setOwner(value:string){owner=value;},setProtocol(value:'legacy'|'v1'){protocol=value;},setRemote(value:ReturnType<typeof envelope>){remotes.set(owner,value);},intercept(value:Intercept|undefined){intercept=value;}};
}
const bytes=(storage:MemoryStorage)=>Object.fromEntries(storage.data);
function pendingMass(f:ReturnType<typeof fixture>,owner:string){
  const body=`{ "reason":"save", "snapshot":${JSON.stringify(state('Pending private'))}, "expectedAccountId":"${owner}", "mutationId":"${OP}", "baseRevision":1 }`;
  const raw=`{ "protocol":"v1", "body":${JSON.stringify(body)}, "version":2 }`;
  f.storage.setItem(cache(owner),JSON.stringify({version:2,protocol:'v1',snapshot:envelope(owner)}));f.storage.setItem(pending(owner),raw);return raw;
}

test('same-owner identity probe preserves editor capture, pending bytes and render state',async()=>{
  const f=fixture(),raw=pendingMass(f,A);await f.client.refresh();const before={capture:f.client.capture(),current:f.client.current,pending:f.client.pending,status:f.client.status,message:f.client.message,bytes:bytes(f.storage),notifications:f.notifications,calls:f.calls.length};
  f.setRemote(envelope(A,99,state('Remote revision changed without editor confirmation')));
  assert.equal(await f.client.probeIdentity(),'same');
  assert.deepEqual(f.client.capture(),before.capture);assert.equal(f.client.current,before.current);assert.equal(f.client.pending,before.pending);assert.equal(f.client.status,before.status);assert.equal(f.client.message,before.message);assert.equal(f.notifications,before.notifications);assert.deepEqual(bytes(f.storage),before.bytes);assert.equal(f.storage.getItem(pending(A)),raw);
  assert.deepEqual(f.calls.slice(before.calls).map(call=>call.path),['/api/capabilities','/api/v1/account']);
});

test('same A probe during a held PUT leaves saving and exact pending until real ACK',async t=>{
  const f=fixture();await f.client.refresh();const hold=deferred<Response>(),entered=deferred<boolean>(),rawB=pendingMass(f,B);let body:string|undefined;
  f.intercept((path,init)=>{if(path.endsWith('/snapshot')&&init?.method==='PUT'){body=String(init.body);entered.resolve(true);return hold.promise;}});
  const writing=f.client.write(state('A editor private'));writing.catch(()=>{});t.after(async()=>{hold.resolve(Response.json(envelope(A,2,state('A editor private'))));await writing.catch(()=>{});});await entered.promise;
  const rawA=f.storage.getItem(pending(A)),capture=f.client.capture(),before={message:f.client.message,notifications:f.notifications,bytes:bytes(f.storage)};
  assert.equal(await f.client.probeIdentity(),'same');assert.equal(f.client.status,'saving');assert.equal(f.client.message,before.message);assert.equal(f.notifications,before.notifications);assert.deepEqual(f.client.capture(),capture);assert.deepEqual(bytes(f.storage),before.bytes);assert.equal(JSON.parse(rawA!).body,body);
  hold.resolve(Response.json(envelope(A,2,state('A editor private'))));await writing;assert.equal(f.client.status,'ready');assert.equal(f.client.current?.revision,2);assert.equal(f.storage.getItem(pending(A)),null);assert.equal(f.storage.getItem(pending(B)),rawB);assert.equal(f.calls.filter(call=>call.method==='PUT').length,1);
});

test('changed identity bootstraps B pending and ignores an accepted late A write',async t=>{
  const f=fixture();await f.client.refresh();const hold=deferred<Response>(),entered=deferred<boolean>(),rawB=pendingMass(f,B);
  f.intercept((path,init)=>{if(path.endsWith('/snapshot')&&init?.method==='PUT'){entered.resolve(true);return hold.promise;}});
  const writing=f.client.write(state('A inflight'));const rejected=assert.rejects(()=>writing,/mudou/);t.after(async()=>{hold.resolve(Response.json(envelope(A,2,state('A inflight'))));await rejected;});await entered.promise;
  const rawA=f.storage.getItem(pending(A));f.setOwner(B);assert.equal(await f.client.probeIdentity(),'changed');
  assert.equal(f.client.accountId,B);assert.equal(f.client.status,'conflict');assert.equal(f.client.pending?.expectedAccountId,B);assert.equal(f.storage.getItem(pending(A)),rawA);assert.equal(f.storage.getItem(pending(B)),rawB);
  const before={current:f.client.current,status:f.client.status,message:f.client.message,notifications:f.notifications,bytes:bytes(f.storage)};
  hold.resolve(Response.json(envelope(A,2,state('A inflight'))));await rejected;assert.equal(f.client.current,before.current);assert.equal(f.client.status,before.status);assert.equal(f.client.message,before.message);assert.equal(f.notifications,before.notifications);assert.deepEqual(bytes(f.storage),before.bytes);assert.equal(f.calls.filter(call=>call.method==='PUT').length,1);
});

for(const reply of ['old-A','revoked'] as const)test(`late ${reply} probe cannot invalidate B or its pending feedback`,async()=>{
  const f=fixture();await f.client.refresh();const hold=deferred<Response>(),entered=deferred<boolean>();let delay=true;
  f.intercept(path=>{if(path==='/api/v1/account'&&delay){delay=false;entered.resolve(true);return hold.promise;}});
  const probing=f.client.probeIdentity();await entered.promise;pendingMass(f,B);f.setOwner(B);await f.client.refresh();
  assert.equal(await f.client.probeIdentity(),'same');const before={capture:f.client.capture(),status:f.client.status,message:f.client.message,notifications:f.notifications,bytes:bytes(f.storage)};
  hold.resolve(reply==='old-A'?Response.json({accountId:A,status:'active'}):Response.json({error:{message:'Revoked old A'}},{status:403}));assert.equal(await probing,'stale');assert.deepEqual(f.client.capture(),before.capture);assert.equal(f.client.status,before.status);assert.equal(f.client.message,before.message);assert.equal(f.notifications,before.notifications);assert.deepEqual(bytes(f.storage),before.bytes);
});

for(const status of [401,403])for(const endpoint of ['/api/capabilities','/api/v1/account'])test(`${status} identity denial at ${endpoint} clears exposure and preserves local namespaces`,async()=>{
  const f=fixture();pendingMass(f,A);pendingMass(f,B);await f.client.refresh();const before=bytes(f.storage),epoch=f.client.epoch;
  f.intercept(path=>path===endpoint?Response.json({error:{message:'Authentication denied'}},{status}):undefined);
  assert.equal(await f.client.probeIdentity(),'denied');assert.equal(f.client.ownerId,null);assert.equal(f.client.current,null);assert.equal(f.client.pending,null);assert.equal(f.client.state.transactions.length,0);assert.equal(f.client.status,'auth');assert.ok(f.client.epoch>epoch);assert.deepEqual(bytes(f.storage),before);assert.equal(f.calls.some(call=>call.method!=='GET'),false);
});

for(const mode of ['offline','503','invalid-json','inactive-account'] as const)test(`${mode} probe is indeterminate without discarding editor or pending`,async()=>{
  const f=fixture();pendingMass(f,A);await f.client.refresh();const before={capture:f.client.capture(),current:f.client.current,status:f.client.status,message:f.client.message,notifications:f.notifications,bytes:bytes(f.storage)};
  f.intercept(path=>{if(path!=='/api/v1/account')return;if(mode==='offline')throw new Error('Synthetic unavailable network');if(mode==='503')return Response.json({error:{message:'Unavailable'}},{status:503});if(mode==='invalid-json')return new Response('{bad');return Response.json({accountId:A,status:'suspended'});});
  assert.equal(await f.client.probeIdentity(),'indeterminate');assert.deepEqual(f.client.capture(),before.capture);assert.equal(f.client.current,before.current);assert.equal(f.client.status,before.status);assert.equal(f.client.message,before.message);assert.equal(f.notifications,before.notifications);assert.deepEqual(bytes(f.storage),before.bytes);assert.equal(f.calls.some(call=>call.path.startsWith('/api/cloud')),false);
});

test('concurrent identity events keep one active read and one pending event, then quiesce',async()=>{
  const f=fixture();await f.client.refresh();const first=deferred<Response>(),second=deferred<Response>(),third=deferred<Response>(),firstEntered=deferred<boolean>(),secondEntered=deferred<boolean>(),thirdEntered=deferred<boolean>();let requests=0,active=0,maxActive=0;
  const baseline=f.calls.length,before=f.notifications;
  f.intercept(path=>{if(path==='/api/v1/account'){requests++;active++;maxActive=Math.max(active,maxActive);let response:Promise<Response>;if(requests===1){firstEntered.resolve(true);response=first.promise;}else if(requests===2){secondEntered.resolve(true);response=second.promise;}else if(requests===3){thirdEntered.resolve(true);response=third.promise;}else throw new Error('Read without a new lifecycle event');return response.finally(()=>{active--;});}});
  const initial=f.client.probeIdentity();await firstEntered.promise;const burst=Array.from({length:8},()=>f.client.probeIdentity());assert.equal(requests,1);
  first.resolve(Response.json({accountId:A,status:'active'}));await secondEntered.promise;const duringTrailing=Array.from({length:8},()=>f.client.probeIdentity());second.resolve(Response.json({accountId:A,status:'active'}));
  await thirdEntered.promise;assert.equal(requests,3);third.resolve(Response.json({accountId:A,status:'active'}));
  assert.deepEqual(await Promise.all([initial,...burst,...duringTrailing]),Array(17).fill('same'));assert.equal(requests,3);assert.equal(maxActive,1);assert.equal(active,0);assert.equal(f.notifications,before);assert.deepEqual(f.calls.slice(baseline).map(call=>call.path),Array(3).fill(['/api/capabilities','/api/v1/account']).flat());
});

test('an event changing to B during a trailing captured-A read must schedule a fresh identity read',async()=>{
  const f=fixture(),rawA=pendingMass(f,A);await f.client.refresh();
  const first=deferred<Response>(),second=deferred<Response>(),firstEntered=deferred<boolean>(),secondEntered=deferred<boolean>();let reads=0;
  f.intercept(path=>{if(path==='/api/v1/account'){reads++;if(reads===1){firstEntered.resolve(true);return first.promise;}if(reads===2){secondEntered.resolve(true);return second.promise;}}});
  const initial=f.client.probeIdentity();await firstEntered.promise;const duringFirst=f.client.probeIdentity();
  first.resolve(Response.json({accountId:A,status:'active'}));await secondEntered.promise;
  // Both held responses were captured as A before this real new event changes the fixture's session authority.
  const rawB=pendingMass(f,B);f.setOwner(B);const lastEvent=f.client.probeIdentity();second.resolve(Response.json({accountId:A,status:'active'}));
  await Promise.all([initial,duringFirst,lastEvent]);
  assert.equal(f.client.accountId,B);assert.equal(f.client.status,'conflict');assert.equal(f.client.pending?.expectedAccountId,B);
  assert.equal(f.storage.getItem(pending(A)),rawA);assert.equal(f.storage.getItem(pending(B)),rawB);assert.equal(f.client.state.transactions.some(transaction=>transaction.description==='A private'),false);
  assert.equal(f.calls.filter(call=>call.method==='PUT').length,0);assert.equal(reads,4); // two captured-A probes, fresh B probe, fresh B bootstrap.
});

test('legacy same identity reads without applying the returned financial revision',async()=>{
  const f=fixture({protocol:'legacy',owner:'legacy-A'});await f.client.refresh();const before={capture:f.client.capture(),current:f.client.current,status:f.client.status,message:f.client.message,bytes:bytes(f.storage),notifications:f.notifications};
  f.setRemote(envelope('legacy-A',99,state('New remote legacy data'),'legacy'));
  assert.equal(await f.client.probeIdentity(),'same');assert.deepEqual(f.client.capture(),before.capture);assert.equal(f.client.current,before.current);assert.equal(f.client.status,before.status);assert.equal(f.client.message,before.message);assert.deepEqual(bytes(f.storage),before.bytes);assert.equal(f.notifications,before.notifications);
});

test('protocol change invalidates old exposure and bootstraps only the newly verified transport',async()=>{
  const f=fixture();await f.client.refresh();const oldCache=f.storage.getItem(cache(A));f.setProtocol('legacy');f.setOwner('legacy-B');
  assert.equal(await f.client.probeIdentity(),'changed');assert.equal(f.client.protocol,'legacy');assert.equal(f.client.ownerId,'legacy-B');assert.equal(f.client.current?.revision,1);assert.equal(f.storage.getItem(cache(A)),oldCache);assert.equal(f.calls.some(call=>call.method==='PUT'),false);
});

test('unresolved local copy cannot authenticate through an identity probe',async()=>{
  const f=fixture();f.storage.setItem(cache(A),JSON.stringify({version:2,protocol:'v1',snapshot:envelope(A)}));f.client.openLocalCopy(`v1:${A}`);const before={bytes:bytes(f.storage),epoch:f.client.epoch,status:f.client.status};
  assert.equal(await f.client.probeIdentity(),'unresolved');assert.equal(f.calls.length,0);assert.equal(f.client.ownerId,null);assert.equal(f.client.epoch,before.epoch);assert.equal(f.client.status,before.status);assert.deepEqual(bytes(f.storage),before.bytes);
});
