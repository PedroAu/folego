import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createIndependentD1 } from './helpers/saas01-d1.ts';
import { handleCapabilitiesRequest } from '../server/saas/capabilities.ts';
import { handlePersonalBankRequest } from '../server/personal-bank.ts';
import type { PersonalBankContext } from '../server/personal-bank.ts';
import { resolveAccount } from '../server/saas/identity.ts';
import { migrationPreflight, migrateLegacy } from '../server/saas/migration.ts';
import { handleCloudRequest } from '../server/cloud.ts';
import { emptyState } from '../src/core.ts';
import type { CloudDatabase, CloudStatement, Row, VerifiedIdentity } from '../server/saas/types.ts';
import { BANK_FIXTURE_ITEM, BANK_FIXTURE_OWNER, bankFixtureFetch, bankFixtureSecrets } from '../src/bank-cli.ts';
import { CloudStore } from '../src/cloud.ts';

const rules = Object.fromEntries(['admission','health','auth','read','mutation','restore'].map(category => [category, { limit: 10000, windowMs: 60000 }]));
const ON = { FOLEGO_SAAS_V2_READ_ENABLED: true, FOLEGO_SAAS_RATE_LIMITS: rules };
const identity: VerifiedIdentity = { provider: 'chatgpt-sites', subject: BANK_FIXTURE_OWNER };
const v2Tables = ['account_mutation_protocols','account_current','account_history','account_mutations','migration_ledger','auth_identities','accounts','rate_limit_buckets'];
const financialTables = [...v2Tables.filter(table => table !== 'rate_limit_buckets'),'cloud_current','cloud_history','cloud_mutations'];
function request(path: string, body?: Row) { return new Request(`https://pwa.qa.invalid/api/${path}`, { method: body ? 'POST' : 'GET', headers: body ? { 'Content-Type': 'application/json', 'X-Finance-App': '1' } : {}, ...(body ? { body: JSON.stringify(body) } : {}) }); }
async function data(response: Response): Promise<Row> { return await response.json() as Row; }
async function rows(db: CloudDatabase) { return Promise.all(financialTables.map(async table => (await db.prepare(`SELECT * FROM ${table} ORDER BY 1,2`).all<Row>()).results)); }
const capabilities = (db: CloudDatabase, settings: Record<string,unknown> = ON, who = identity) => handleCapabilitiesRequest(request('capabilities'), { db, settings, identityProvider: { verify: async () => who } });
function beforeRead(db:CloudDatabase,hook:(sql:string)=>Promise<void>):CloudDatabase {
  const native=new WeakMap<CloudStatement,CloudStatement>();
  const wrap=(statement:CloudStatement,sql:string):CloudStatement=>{
    const exposed:CloudStatement={bind:(...values)=>wrap(statement.bind(...values),sql),async first<T>(){await hook(sql);return statement.first<T>();},async all<T>(){await hook(sql);return statement.all<T>();}};
    native.set(exposed,statement);return exposed;
  };
  return {prepare:sql=>wrap(db.prepare(sql),sql),batch:statements=>db.batch(statements.map(statement=>native.get(statement)??statement))};
}

// Every provider call is injected. This fixture never uses the network or persistent D1 state.
describe('SAAS-01 independent PWA authority and bank bridge, native D1', { concurrency: false }, () => {
  let fixture: Awaited<ReturnType<typeof createIndependentD1>>;
  before(async () => { fixture = await createIndependentD1(); });
  after(async () => { await fixture?.dispose(); });
  beforeEach(async () => { await fixture.db.batch([fixture.db.prepare('DELETE FROM account_mutation_protocols')]); await fixture.reset(); });
  async function migrated() {
    const account = await resolveAccount(fixture.db, identity, { allowProvision: true });
    const manifest = await migrationPreflight(fixture.db, identity, account);
    await migrateLegacy(fixture.db, identity, account, { accountId: account.accountId, manifestHash: manifest.hash, backupVerified: true });
    return account;
  }
  async function bank() {
    const account = await migrated(), calls: string[] = [], provider = bankFixtureFetch();
    const context: PersonalBankContext = { userId: identity.subject, secrets: bankFixtureSecrets(), saas: { db: fixture.db, identity, settings: ON }, fetch: async (input, init) => { calls.push(String(input)); return provider(input, init); }, now: () => Date.parse('2026-10-20T12:00:00Z') };
    return { account, context, calls, body: { itemId: BANK_FIXTURE_ITEM, expectedUserId: identity.subject, expectedAccountId: account.accountId } };
  }
  test('capabilities select transport without provisioning, copying or changing financial bytes', async () => {
    const original = await rows(fixture.db);
    assert.deepEqual(await data(await capabilities(fixture.db)), { version: 1, financeApi: 'v1' });
    assert.deepEqual(await rows(fixture.db), original);
    const save = new Request('https://pwa.qa.invalid/api/cloud/snapshot', { method: 'PUT', headers: { 'Content-Type':'application/json','X-Finance-App':'1' }, body: JSON.stringify({ expectedUserId: identity.subject, mutationId: randomUUID(), baseRevision: 0, reason: 'save', snapshot: emptyState() }) });
    assert.equal((await handleCloudRequest(save, { db: fixture.db, userId: identity.subject })).status, 200);
    const occupied = await rows(fixture.db);
    for (const settings of [ON, {}]) {
      const response = await capabilities(fixture.db, settings);
      assert.equal(response.status, 200); assert.deepEqual(await data(response), { version: 1, financeApi: 'legacy' });
      assert.equal(response.headers.get('Cache-Control'), 'private, no-store'); assert.equal(response.headers.get('Vary'), 'Cookie');
      assert.deepEqual(await rows(fixture.db), occupied);
    }
  });
  test('flags off cannot expose stale legacy after verified migration; fences stay unavailable', async () => {
    await migrated();
    assert.deepEqual(await data(await capabilities(fixture.db, {})), { version: 1, financeApi: 'unavailable' });
    for (const state of ['preparing','rolling_back']) {
      await fixture.db.batch([fixture.db.prepare('UPDATE migration_ledger SET state=?').bind(state)]);
      for (const settings of [ON, {}]) assert.deepEqual(await data(await capabilities(fixture.db, settings)), { version: 1, financeApi: 'unavailable' });
    }
    await fixture.db.batch([fixture.db.prepare("UPDATE migration_ledger SET state='rolled_back'")]);
    assert.deepEqual(await data(await capabilities(fixture.db)), { version: 1, financeApi: 'legacy' });
  });
  for (const count of [0,1,2,3,4,5,6,7]) test(`schema count ${count}/8 never falls back from partial infrastructure`, async () => {
    const isolated = await createIndependentD1();
    try {
      for (const table of v2Tables.slice(0, 8 - count)) await isolated.db.batch([isolated.db.prepare(`DROP TABLE ${table}`)]);
      const off = await capabilities(isolated.db, {}), on = await capabilities(isolated.db);
      assert.equal(off.status, count === 0 ? 200 : 503); assert.equal(on.status, 503);
      if (count === 0) assert.deepEqual(await data(off), { version: 1, financeApi: 'legacy' });
    } finally { await isolated.dispose(); }
  });
  test('invalid config and SQL faults are unavailable, sanitized and never provision', async () => {
    const original = await rows(fixture.db);
    for (const settings of [{ FOLEGO_SAAS_V2_READ_ENABLED: 'maybe' }, { FOLEGO_SAAS_V2_READ_ENABLED: true }, { ...ON, FOLEGO_SAAS_RATE_LIMITS: { auth: rules.auth, read: rules.read, mutation: rules.mutation, restore: rules.restore } }]) assert.equal((await capabilities(fixture.db, settings)).status, 503);
    const broken: CloudDatabase = { prepare: () => { throw Error('SENSITIVE_SQL_PRIVATE'); }, batch: fixture.db.batch.bind(fixture.db) };
    const denied = await capabilities(broken, {}); assert.equal(denied.status, 503); assert.equal((await denied.text()).includes('SENSITIVE_SQL_PRIVATE'), false);
    assert.deepEqual(await rows(fixture.db), original);
    assert.equal((await capabilities(fixture.db, { FOLEGO_SAAS_RATE_LIMITS: 'unused-invalid' })).status, 200);
  });
  test('corrupt ledger binding and identity orphan fail closed even with flags off', async () => {
    await migrated();
    await fixture.db.batch([fixture.db.prepare('UPDATE migration_ledger SET legacy_key=?').bind(JSON.stringify(['chatgpt-sites','foreign']))]);
    assert.equal((await capabilities(fixture.db, {})).status, 503);
    const isolated = await createIndependentD1();
    try {
      // Corrupt a dedicated fixture only; its schema must never leak into subsequent tests.
      await isolated.db.batch([isolated.db.prepare('DROP TABLE auth_identities'), isolated.db.prepare('CREATE TABLE auth_identities(id TEXT,account_id TEXT,provider TEXT,subject TEXT,email_verified INTEGER NOT NULL DEFAULT 0)'), isolated.db.prepare('INSERT INTO auth_identities(id,account_id,provider,subject) VALUES(?,?,?,?)').bind(randomUUID(), randomUUID(), identity.provider, identity.subject)]);
      assert.equal((await capabilities(isolated.db, {})).status, 503);
    } finally { await isolated.dispose(); }
  });
  test('v1 preconditions reject A/B, missing IDs, spoofed fields and item ownership before any provider call', async () => {
    const f = await bank(), before = await rows(fixture.db);
    const other = await resolveAccount(fixture.db, { ...identity, subject: 'separate-user-B' }, { allowProvision: true });
    const cases: [Row,number][] = [
      [{ itemId: BANK_FIXTURE_ITEM, expectedUserId: identity.subject },400], [{ ...f.body, expectedAccountId:'invalid' },400],
      [{ ...f.body, expectedAccountId:other.accountId },409], [{ ...f.body, expectedUserId:'separate-user-B' },409],
      [{ ...f.body, itemId:randomUUID() },403], [{ ...f.body, accountId:f.account.accountId },400], [{ ...f.body, protocol:'legacy' },400],
    ];
    const afterB = await rows(fixture.db);
    for (const [body,status] of cases) assert.equal((await handlePersonalBankRequest(request('bank/sync',body), f.context)).status, status);
    assert.equal(f.calls.length,0); assert.deepEqual(await rows(fixture.db), afterB); assert.notDeepEqual(afterB,before);
  });
  test('bank bridge resolves server UUID, preserves financial tables and accepts normal generation changes', async () => {
    const f = await bank(), before = await rows(fixture.db), provider = f.context.fetch!;
    f.context.fetch = async (input, init) => {
      const result = await provider(input,init);
      if (new URL(String(input)).pathname === '/auth') await fixture.db.batch([fixture.db.prepare('UPDATE migration_ledger SET data_generation=data_generation+1')]);
      return result;
    };
    const result = await handlePersonalBankRequest(request('bank/sync',f.body),f.context);
    assert.equal(result.status,200); const synced = await data(result);
    assert.equal(synced.userId, identity.subject); assert.equal(synced.accountId,f.account.accountId); assert.notEqual(synced.accountId,synced.userId);
    assert.equal((synced.transactions as Row[]).length,1); assert.equal((synced.transactions as Row[])[0].amountCents,1234); assert.equal(f.calls.length,6);
    const after = await rows(fixture.db); const ledgerIndex = financialTables.indexOf('migration_ledger');
    assert.deepEqual(after.filter((_,i)=>i!==ledgerIndex),before.filter((_,i)=>i!==ledgerIndex));
  });
  for(const operation of ['status','sync'] as const) test(`suspension after capture blocks ${operation} before auth or output`,async()=>{
    const f=await bank();let lookups=0;
    const db=beforeRead(fixture.db,async sql=>{if(sql.includes('FROM auth_identities i LEFT JOIN')&&++lookups===2)await fixture.db.batch([fixture.db.prepare("UPDATE accounts SET status='suspended' WHERE id=?").bind(f.account.accountId)]);});
    const response=await handlePersonalBankRequest(request(`bank/${operation}`,operation==='sync'?f.body:undefined),{...f.context,saas:{...f.context.saas!,db}});
    assert.equal(response.status,403);assert.equal(f.calls.length,0);assert.equal('transactions' in await data(response),false);assert.equal(lookups,2);
  });
  for (const change of ['suspend','binding','run','preparing','rolling_back','protocol'] as const) test(`${change} after authentication prevents the next bank call`, async () => {
    const f = await bank(), provider = f.context.fetch!;
    const other = await resolveAccount(fixture.db,{ ...identity,subject:'different-B' },{ allowProvision:true });
    f.context.fetch = async (input,init) => {
      const result = await provider(input,init);
      if (new URL(String(input)).pathname === '/auth') {
        if (change==='suspend') await fixture.db.batch([fixture.db.prepare("UPDATE accounts SET status='suspended' WHERE id=?").bind(f.account.accountId)]);
        else if (change==='binding') await fixture.db.batch([fixture.db.prepare('UPDATE auth_identities SET account_id=? WHERE id=?').bind(other.accountId,f.account.identityId)]);
        else if (change==='run') await fixture.db.batch([fixture.db.prepare('UPDATE migration_ledger SET run_id=?').bind(randomUUID())]);
        else if (change==='protocol') await fixture.db.batch([fixture.db.prepare("UPDATE migration_ledger SET state='rolled_back'")]);
        else await fixture.db.batch([fixture.db.prepare('UPDATE migration_ledger SET state=?').bind(change)]);
      }
      return result;
    };
    const result=await handlePersonalBankRequest(request('bank/sync',f.body),f.context);
    assert.equal(result.status,change==='suspend'?403:change==='run'||change==='protocol'?409:503);
    assert.equal(f.calls.length,1); assert.equal('transactions' in await data(result),false);
  });
  for (const boundary of ['between-pages','before-return'] as const) test(`suspension ${boundary} discards bank output`, async () => {
    const f=await bank(),provider=f.context.fetch!;
    f.context.fetch=async(input,init)=>{ const result=await provider(input,init),url=new URL(String(input));
      if ((boundary==='between-pages'&&url.pathname==='/accounts'&&url.searchParams.get('page')==='1')||(boundary==='before-return'&&url.pathname==='/v2/transactions'&&url.searchParams.has('after'))) await fixture.db.batch([fixture.db.prepare("UPDATE accounts SET status='suspended' WHERE id=?").bind(f.account.accountId)]);
      return result;
    };
    const result=await handlePersonalBankRequest(request('bank/sync',f.body),f.context);
    assert.equal(result.status,403);assert.equal(f.calls.length,boundary==='between-pages'?3:6);assert.equal('transactions' in await data(result),false);
  });
});

class MemoryStorage implements Storage {
  private values=new Map<string,string>(); get length(){return this.values.size;} clear(){this.values.clear();} getItem(key:string){return this.values.get(key)??null;} key(index:number){return [...this.values.keys()][index]??null;} removeItem(key:string){this.values.delete(key);} setItem(key:string,value:string){this.values.set(key,String(value));}
}
const A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', B='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const snapshot=(accountId:string,revision=1)=>({ accountId,revision,snapshot:emptyState(),updatedAt:null });
function deferred<T>() { let resolve!:(value:T)=>void; const promise=new Promise<T>(yes=>{resolve=yes;});return {promise,resolve}; }

describe('SAAS-01 independent client protocol, cache and epoch boundaries',()=>{
  test('forged pointers cannot choose protocol or authenticate cold offline recovery',async()=>{
    const storage=new MemoryStorage();storage.setItem('folego-cloud-last-account-v2',A);storage.setItem(`folego-cloud-v2:${A}`,JSON.stringify({version:2,protocol:'v1',snapshot:snapshot(A,7)}));
    const urls:string[]=[];const cloud=new CloudStore(storage,async(input)=>{urls.push(String(input));throw Error('offline');});
    await cloud.refresh();assert.deepEqual(urls,['/api/capabilities']);assert.equal(cloud.current,null);assert.equal(cloud.ready,false);assert.equal(cloud.accountId,null);
    const raw=storage.getItem(`folego-cloud-v2:${A}`);cloud.openLocalCopy(`v1:${A}`);assert.equal((cloud.current as {revision:number}|null)?.revision,7);assert.equal(cloud.ownerId,null);assert.equal(cloud.protocol,null);assert.equal(cloud.ready,false);assert.match(cloud.message,/Não autenticada/);
    await assert.rejects(cloud.write(emptyState()));assert.deepEqual(urls,['/api/capabilities']);assert.equal(storage.getItem(`folego-cloud-v2:${A}`),raw);
  });
  test('unavailable or invalid capability never probes either finance transport or account hints',async()=>{
    for(const body of [{version:1,financeApi:'unavailable'},{version:2,financeApi:'legacy'},{version:1,financeApi:'forged'}]){
      const urls:string[]=[];const cloud=new CloudStore(new MemoryStorage(),async(input)=>{urls.push(String(input));return Response.json(body);});await cloud.refresh();assert.deepEqual(urls,['/api/capabilities']);assert.equal(cloud.ready,false);assert.equal(cloud.current,null);
    }
  });
  test('account must resolve active before v2 storage access and snapshot owner must match',async()=>{
    const storage=new MemoryStorage();let reads=0;const original=storage.getItem.bind(storage);storage.getItem=(key)=>{reads++;return original(key);};
    const urls:string[]=[];const cloud=new CloudStore(storage,async(input)=>{const path=String(input);urls.push(path);if(path==='/api/capabilities')return Response.json({version:1,financeApi:'v1'});if(path==='/api/v1/account'){assert.equal(reads,0);return Response.json({accountId:A,status:'active'});}return Response.json(snapshot(B));});
    await cloud.refresh();assert.equal(cloud.current,null);assert.equal(cloud.ready,false);assert.equal(storage.length,0);assert.equal(reads,0);assert.deepEqual(urls,['/api/capabilities','/api/v1/account','/api/v1/finance/snapshot']);
  });
  test('late A snapshot cannot overwrite B after a new bootstrap epoch',async()=>{
    const delayed=deferred<Response>(),started=deferred<void>();let owner=A;const storage=new MemoryStorage();
    const cloud=new CloudStore(storage,async(input)=>{const path=String(input);if(path==='/api/capabilities')return Response.json({version:1,financeApi:'v1'});if(path==='/api/v1/account')return Response.json({accountId:owner,status:'active'});if(owner===A){started.resolve();return delayed.promise;}return Response.json(snapshot(B,9));});
    const first=cloud.refresh();await started.promise;owner=B;await cloud.refresh();delayed.resolve(Response.json(snapshot(A,2)));await first;
    assert.equal(cloud.accountId,B);assert.equal(cloud.current?.revision,9);assert.equal(storage.getItem(`folego-cloud-v2:${A}`),null);assert.ok(storage.getItem(`folego-cloud-v2:${B}`));
  });
  test('late save acknowledgement preserves A pending and cannot clear B pending or memory',async()=>{
    const delayed=deferred<Response>(),started=deferred<void>();let owner=A;const storage=new MemoryStorage();
    const cloud=new CloudStore(storage,async(input,init)=>{const path=String(input);if(path==='/api/capabilities')return Response.json({version:1,financeApi:'v1'});if(path==='/api/v1/account')return Response.json({accountId:owner,status:'active'});if(init?.method==='PUT'){started.resolve();return delayed.promise;}return Response.json(snapshot(owner,owner===A?1:9));});
    await cloud.refresh();const capture=cloud.capture(),saving=cloud.write(emptyState());await started.promise;const pendingA=storage.getItem(`folego-cloud-v2:${A}:pending`);assert.ok(pendingA);
    owner=B;const rawB=JSON.stringify({version:2,protocol:'v1',body:JSON.stringify({expectedAccountId:B,baseRevision:9,mutationId:randomUUID(),snapshot:emptyState(),reason:'save'})});storage.setItem(`folego-cloud-v2:${B}:pending`,rawB);await cloud.refresh();
    delayed.resolve(Response.json(snapshot(A,2)));await assert.rejects(saving);assert.equal(cloud.ownerId,B);assert.equal(cloud.matches(capture),false);assert.equal(storage.getItem(`folego-cloud-v2:${A}:pending`),pendingA);assert.equal(storage.getItem(`folego-cloud-v2:${B}:pending`),rawB);assert.equal(cloud.current?.revision,9);
  });
  test('401 on fresh revalidation clears memory, preserves raw pending and never sends financial mutation',async()=>{
    let denied=false,writes=0;const storage=new MemoryStorage();const cloud=new CloudStore(storage,async(input,init)=>{if(init?.method==='PUT')writes++;const path=String(input);if(path==='/api/capabilities')return denied?Response.json({error:{message:'auth'}},{status:401}):Response.json({version:1,financeApi:'v1'});if(path==='/api/v1/account')return Response.json({accountId:A,status:'active'});return Response.json(snapshot(A));});
    await cloud.refresh();denied=true;await assert.rejects(cloud.write(emptyState()));assert.equal(writes,0);assert.equal(cloud.current,null);assert.equal(cloud.accountId,null);assert.equal(cloud.status,'auth');assert.ok(storage.getItem(`folego-cloud-v2:${A}:pending`));
  });
});
