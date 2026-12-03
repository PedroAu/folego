import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { emptyState } from '../src/core.ts';
import { LocalCloudDatabase, applyLocalCloudMigrations } from '../src/cloud-cli.ts';
import { handleCloudRequest } from '../server/cloud.ts';
import { handleSaasRequest } from '../server/saas/api.ts';
import type { SaasApiContext } from '../server/saas/api.ts';
import { resolveAccount } from '../server/saas/identity.ts';
import { migrateLegacy, migrationPreflight, rollbackMigration } from '../server/saas/migration.ts';
import { D1RateLimiter, readRatePolicy, enforceRateLimit } from '../server/saas/rate-limit.ts';
import type { RatePolicy } from '../server/saas/rate-limit.ts';
import type { AccountContext, VerifiedIdentity } from '../server/saas/types.ts';

const FLAGS = { readEnabled: true, writeEnabled: true, shadowWriteEnabled: false };
const POLICY = Object.fromEntries(['admission','health','auth','read','mutation','restore'].map(key => [key, { limit: 10000, windowMs: 60_000 }])) as RatePolicy;
const CLOCK = Date.parse('2026-10-20T12:00:00.000Z');
function request(path: string, method = 'GET', body?: unknown, headers: Record<string,string> = {}) {
  return new Request(`https://saas.fixture/api/v1/${path}`, { method, headers: {
    ...(body !== undefined ? { Origin: 'https://saas.fixture', 'X-Finance-App': '1', 'Content-Type': 'application/json' } : {}), ...headers,
  }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
}
function state(description = 'Descrição sintética') {
  return { ...emptyState(), transactions: [{ id: 'synthetic-income', description, amountCents: 12345, type: 'income' as const, date: '2026-10-20', category: 'Renda', source: 'manual' as const }] };
}
function mutation(account: AccountContext, baseRevision = 0, mutationId = randomUUID()) {
  return { expectedAccountId: account.accountId, baseRevision, mutationId, snapshot: state(), reason: 'save' };
}
async function setup() {
  const db = new LocalCloudDatabase(); await applyLocalCloudMigrations(db);
  const identityA: VerifiedIdentity = { provider: 'chatgpt-sites', subject: 'synthetic-subject-a', email: 'same@fixture.invalid' };
  const identityB: VerifiedIdentity = { provider: 'chatgpt-sites', subject: 'synthetic-subject-b', email: 'same@fixture.invalid' };
  const a = await resolveAccount(db, identityA, { allowProvision: true }), b = await resolveAccount(db, identityB, { allowProvision: true });
  const context = (identity: VerifiedIdentity): SaasApiContext => ({ db, flags: FLAGS, limiter: new D1RateLimiter(db, POLICY), identityProvider: { verify: async () => identity }, clock: () => CLOCK });
  return { db, a, b, identityA, identityB, ca: context(identityA), cb: context(identityB) };
}
async function json(response: Response) { return await response.json() as Record<string, unknown>; }
async function errorCode(response: Response) { return ((await json(response)).error as Record<string,unknown>).code; }

test('first finance access bootstraps truly empty account without preflight; account/snapshot/history/restore scope A/B', async () => {
  const f = await setup();
  try {
    assert.notEqual(f.a.accountId, f.b.accountId);
    assert.equal(f.db.sqlite.prepare('SELECT count(*) AS n FROM migration_ledger').get()?.n,0);
    const account = await json(await handleSaasRequest(request('account'), f.ca));
    assert.deepEqual(Object.keys(account).sort(), ['accountId','currency','identity','locale','status','timezone']);
    assert.equal(JSON.stringify(account).includes('synthetic-subject'), false);
    assert.equal((await handleSaasRequest(request('finance/snapshot', 'PUT', mutation(f.b)), f.ca)).status,409);
    assert.equal((await handleSaasRequest(request('finance/snapshot', 'PUT', { ...mutation(f.a), snapshot: {version:999} }), f.ca)).status,400);
    const restore = { expectedAccountId:f.a.accountId, baseRevision:0, restoreRevision:1, mutationId:randomUUID() };
    assert.equal((await handleSaasRequest(request('finance/restore', 'POST', { ...restore, expectedAccountId:f.b.accountId }), f.ca)).status,409);
    assert.equal((await handleSaasRequest(request('finance/restore', 'POST', { ...restore, restoreRevision:0 }), f.ca)).status,400);
    assert.equal((await handleSaasRequest(request('finance/restore', 'POST', { ...restore, mutationId:'invalid' }), f.ca)).status,400);
    assert.equal(f.db.sqlite.prepare('SELECT count(*) AS n FROM migration_ledger').get()?.n,0);
    const initial = await handleSaasRequest(request('finance/snapshot'), f.ca);
    assert.equal(initial.status,200);
    assert.deepEqual(await json(initial), { accountId: f.a.accountId, revision: 0, snapshot: null, updatedAt: null });
    assert.equal(initial.headers.get('Cache-Control'), 'private, no-store');
    assert.equal(initial.headers.get('Vary'), 'Cookie');
    assert.ok(initial.headers.get('X-Correlation-Id'));
    const id = randomUUID();
    assert.equal((await handleSaasRequest(request('finance/snapshot','PUT',mutation(f.a,0,id)), f.ca)).status,200);
    assert.equal((await handleSaasRequest(request('finance/restore','POST',{ expectedAccountId:f.b.accountId, baseRevision:0, restoreRevision:1, mutationId:randomUUID() }), f.cb)).status,404);
    assert.equal((await handleSaasRequest(request('finance/snapshot','PUT',{ ...mutation(f.b,0,id), snapshot:state('Conta B') }), f.cb)).status,200);
    assert.equal((await handleSaasRequest(request('finance/snapshot','PUT',mutation(f.a,1)),f.cb)).status,409);
    assert.equal(f.db.sqlite.prepare('SELECT count(*) AS n FROM account_mutations').get()?.n,2);
    const restored = await handleSaasRequest(request('finance/restore','POST',{expectedAccountId:f.a.accountId,baseRevision:1,restoreRevision:1,mutationId:randomUUID()}),f.ca);
    assert.equal(restored.status,200); assert.equal((await json(restored)).revision,2);
    assert.equal((await json(await handleSaasRequest(request('finance/history'),f.cb))).history instanceof Array,true);
  } finally { f.db.close(); }
});

test('method/query/header/body ownership, CSRF, JSON and bounded UTF8 fail with envelopes and zero financial writes', async () => {
  const f = await setup();
  try {
    const body = mutation(f.a), method = await handleSaasRequest(request('finance/history','POST',{}),f.ca);
    assert.equal(method.status,405); assert.equal(method.headers.get('Allow'),'GET');
    for (const [req,status] of [
      [request('finance/snapshot?accountId=other'),400],
      [request('finance/snapshot','GET',undefined,{'X-Account-Id':f.b.accountId}),400],
      [request('finance/snapshot','PUT',{...body,accountId:f.b.accountId}),400],
      [request('finance/snapshot','PUT',body,{Origin:'https://evil.fixture'}),403],
      [request('finance/snapshot','PUT',body,{'X-Finance-App':''}),403],
      [request('finance/snapshot','PUT',body,{'Content-Type':'text/plain'}),415],
      [request('finance/snapshot','PUT',{...body,padding:'á'.repeat(600000)}),413],
      [request('finance/snapshot','PUT',{...body,snapshot:{version:999}}),400],
    ] as const) {
      const result = await handleSaasRequest(req,f.ca); assert.equal(result.status,status); assert.ok(result.headers.get('X-Correlation-Id'));assert.ok(await errorCode(result));
    }
    const chunks = [new Uint8Array(600000),new Uint8Array(600000)];
    const streamed = new Request('https://saas.fixture/api/v1/finance/snapshot',{method:'PUT',headers:{Origin:'https://saas.fixture','X-Finance-App':'1','Content-Type':'application/json'},body:new ReadableStream({pull(controller){const chunk=chunks.shift();if(chunk) controller.enqueue(chunk);else controller.close();}}),duplex:'half'} as RequestInit);
    assert.equal((await handleSaasRequest(streamed,f.ca)).status,413);
    for (const table of ['account_current','account_history','account_mutations']) assert.equal(f.db.sqlite.prepare(`SELECT count(*) AS n FROM ${table}`).get()?.n,0);
  } finally { f.db.close(); }
});

test('CAS accepts one of concurrent base revisions, retry preserves accepted result, receipts survive pruning', async () => {
  const f = await setup();
  try {
    const first=mutation(f.a), second=mutation(f.a);
    const attempts=await Promise.all([handleSaasRequest(request('finance/snapshot','PUT',first),f.ca),handleSaasRequest(request('finance/snapshot','PUT',second),f.ca)]);
    assert.deepEqual(attempts.map(r=>r.status).sort(),[200,409]);
    const accepted=attempts[0].status===200?first:second;
    assert.equal((await handleSaasRequest(request('finance/snapshot','PUT',accepted),{...f.ca,limiter:new D1RateLimiter(f.db,POLICY)})).status,200);
    const reordered = Object.fromEntries(Object.entries(accepted.snapshot).reverse());
    assert.equal((await handleSaasRequest(request('finance/snapshot','PUT',{...accepted,snapshot:reordered}),f.ca)).status,200);
    assert.equal((await handleSaasRequest(request('finance/snapshot','PUT',{...accepted,snapshot:state('other')}),f.ca)).status,409);
    for(let revision=1;revision<=50;revision++) assert.equal((await handleSaasRequest(request('finance/snapshot','PUT',mutation(f.a,revision)),f.ca)).status,200);
    const pruned=await handleSaasRequest(request('finance/snapshot','PUT',accepted),f.ca);
    assert.equal(pruned.status,409); assert.equal(await errorCode(pruned),'MUTATION_RESULT_PRUNED');
    assert.equal(f.db.sqlite.prepare('SELECT count(*) AS n FROM account_history WHERE account_id=?').get(f.a.accountId)?.n,50);
    assert.equal(f.db.sqlite.prepare('SELECT count(*) AS n FROM account_mutations WHERE account_id=?').get(f.a.accountId)?.n,51);
  } finally { f.db.close(); }
});

test('provider null401/provider error503, headers never identify, suspended403 and disabled/shadow config zero writes', async () => {
  const f = await setup();
  try {
    const forged = request('account','GET',undefined,{'oai-authenticated-user-id':'victim','oai-authenticated-user-email':'victim@fixture.invalid'});
    assert.equal((await handleSaasRequest(forged,{...f.ca,identityProvider:{verify:async()=>null}})).status,401);
    const unavailable = await handleSaasRequest(request('account'),{...f.ca,identityProvider:{verify:async()=>{throw Error('provider sensitive token');}}});
    assert.equal(unavailable.status,503);assert.equal(JSON.stringify(await json(unavailable)).includes('sensitive'),false);
    assert.equal((await handleSaasRequest(request('finance/snapshot'),{...f.ca,flags:undefined})).status,503);
    assert.equal((await handleSaasRequest(request('finance/snapshot','PUT',{...mutation(f.a),snapshot:{version:999}}),{...f.ca,flags:{...FLAGS,shadowWriteEnabled:true}})).status,400);
    assert.equal(f.db.sqlite.prepare('SELECT count(*) AS n FROM account_current').get()?.n,0);
    f.db.sqlite.prepare("UPDATE accounts SET status='suspended' WHERE id=?").run(f.a.accountId);
    assert.equal((await handleSaasRequest(request('account'),f.ca)).status,403);
  } finally {f.db.close();}
});

test('D1 global admission counters share instances; principal quotas without dimensions and old policies fail closed', async () => {
  const f=await setup();
  try {
    const policy=Object.fromEntries(['admission','health','auth','read','mutation','restore'].map(key=>[key,{limit:1,windowMs:60000}])) as RatePolicy;
    const a=new D1RateLimiter(f.db,policy),b=new D1RateLimiter(f.db,policy);
    const attempts=await Promise.all([a.consume({category:'admission',nowMs:CLOCK}),b.consume({category:'admission',nowMs:CLOCK})]);
    assert.equal(attempts.filter(r=>r.allowed).length,1);

    assert.throws(()=>readRatePolicy({}),/indisponível/);
    assert.throws(()=>readRatePolicy(Object.fromEntries(['auth','read','mutation','restore'].map(key=>[key,{limit:1,windowMs:60000}]))),/indisponível/);
    await assert.rejects(enforceRateLimit(undefined,{category:'read',nowMs:CLOCK}),/indisponível/);
    for (const category of ['auth','read','mutation','restore'] as const) {
      await assert.rejects(enforceRateLimit(a,{category,nowMs:CLOCK}),/indisponível/);
      await assert.rejects(enforceRateLimit(a,{category,nowMs:CLOCK,trustedIp:' ',provider:' ',subject:' ',accountId:' '}),/indisponível/);
    }
    const denied=await handleSaasRequest(request('account'),{...f.ca,limiter:a});
    assert.equal(denied.status,429); assert.equal(denied.headers.get('Retry-After'),'60');
    assert.equal((await b.consume({category:'admission',nowMs:CLOCK+60000})).allowed,true);
    assert.equal(JSON.stringify(f.db.sqlite.prepare('SELECT bucket_key FROM rate_limit_buckets').all()).includes('synthetic-subject'),false);
  } finally {f.db.close();}
});

test('batch fault rolls back current/history/receipt and dirty ledger; sanitized error and telemetry after successful mutation', async () => {
  const f=await setup();
  try {
    await handleSaasRequest(request('finance/snapshot'),f.ca);
    const events: unknown[]=[];
    f.db.sqlite.exec("CREATE TRIGGER fail_account_history BEFORE INSERT ON account_history BEGIN SELECT RAISE(ABORT,'SQL_PRIVATE_SENTINEL'); END");
    const failed=await handleSaasRequest(request('finance/snapshot','PUT',{...mutation(f.a),snapshot:state('FINANCE_PRIVATE_SENTINEL')}),{...f.ca,telemetry:event=>{events.push(event);}});
    assert.equal(failed.status,503);assert.equal(JSON.stringify([await json(failed),events]).includes('PRIVATE_SENTINEL'),false);
    assert.equal(f.db.sqlite.prepare('SELECT count(*) AS n FROM account_current').get()?.n,0);
    assert.equal(f.db.sqlite.prepare('SELECT shadow_state FROM migration_ledger WHERE account_id=?').get(f.a.accountId)?.shadow_state,'consistent');
    f.db.sqlite.exec('DROP TRIGGER fail_account_history');
    assert.equal((await handleSaasRequest(request('finance/snapshot','PUT',mutation(f.a)),{...f.ca,telemetry:()=>{throw Error('sink');}})).status,200);
    assert.equal(f.db.sqlite.prepare('SELECT shadow_state FROM migration_ledger WHERE account_id=?').get(f.a.accountId)?.shadow_state,'unverified');
  } finally {f.db.close();}
});

test('legacy confirmation blocks access, migrated receipt replays via v1/legacy, disabling flags never returns stale source', async()=>{
  const db=new LocalCloudDatabase();await applyLocalCloudMigrations(db);
  try {
    const identity={provider:'chatgpt-sites',subject:'synthetic-legacy'};
    const legacyBody={expectedUserId:identity.subject,baseRevision:0,mutationId:randomUUID(),snapshot:state(),reason:'save'};
    const legacyRequest=()=>new Request('https://saas.fixture/api/cloud/snapshot',{method:'PUT',headers:{Origin:'https://saas.fixture','X-Finance-App':'1','Content-Type':'application/json'},body:JSON.stringify(legacyBody)});
    assert.equal((await handleCloudRequest(legacyRequest(),{db,userId:identity.subject})).status,200);
    const account=await resolveAccount(db,identity,{allowProvision:true});
    const context:SaasApiContext={db,flags:FLAGS,limiter:new D1RateLimiter(db,POLICY),identityProvider:{verify:async()=>identity}};
    const unconfirmed=await handleSaasRequest(request('finance/snapshot'),context);
    assert.equal(unconfirmed.status,409);assert.equal(await errorCode(unconfirmed),'MIGRATION_CONFIRMATION_REQUIRED');
    const manifest=await migrationPreflight(db,identity,account);
    await migrateLegacy(db,identity,account,{accountId:account.accountId,manifestHash:manifest.hash,backupVerified:true});
    const operation={expectedAccountId:account.accountId,baseRevision:0,mutationId:legacyBody.mutationId,snapshot:legacyBody.snapshot,reason:'save'};
    assert.equal((await handleSaasRequest(request('finance/snapshot','PUT',operation),context)).status,200);
    assert.equal((await handleCloudRequest(legacyRequest(),{db,userId:identity.subject,saas:context})).status,200);
    for (const override of [{ mutationId:randomUUID() }, {expectedUserId:'different-identity'}]) {
      const conflict=await handleCloudRequest(new Request('https://saas.fixture/api/cloud/snapshot',{method:'PUT',headers:{Origin:'https://saas.fixture','X-Finance-App':'1','Content-Type':'application/json'},body:JSON.stringify({...legacyBody,...override})}),{db,userId:identity.subject,saas:context});
      assert.equal(conflict.status,409);assert.equal((await json(conflict)).revision,1);
    }
    const reorderedLegacy=await handleSaasRequest(request('finance/snapshot','PUT',{...operation,snapshot:Object.fromEntries(Object.entries(legacyBody.snapshot).reverse())}),context);
    assert.equal(reorderedLegacy.status,409); assert.equal(await errorCode(reorderedLegacy),'IDEMPOTENCY_CONFLICT');
    assert.equal((await handleCloudRequest(new Request('https://saas.fixture/api/cloud/snapshot'),{db,userId:identity.subject})).status,503);
    assert.equal((await handleSaasRequest(request('finance/snapshot','PUT',mutation(account,1)),context)).status,200);
    await assert.rejects(rollbackMigration(db,identity,account,{operator:'fixture',reason:'LOCAL_REHEARSAL',correlationId:randomUUID()}));
    assert.equal((await handleCloudRequest(legacyRequest(),{db,userId:identity.subject})).status,503);
    assert.equal(db.sqlite.prepare('SELECT revision FROM cloud_current WHERE user_id=?').get(identity.subject)?.revision,1);
  }finally{db.close();}
});

test('legacy CAS honors fence acquired after request precheck and before transactional batch',async()=>{
  const db=new LocalCloudDatabase();await applyLocalCloudMigrations(db);
  try{
    const identity={provider:'chatgpt-sites',subject:'synthetic-fence-race'};
    const account=await resolveAccount(db,identity,{allowProvision:true});
    let injected=false;
    const wrapped={prepare:db.prepare.bind(db),batch:async(statements:Parameters<typeof db.batch>[0])=>{
      if(!injected){
        injected=true;
        db.sqlite.prepare("INSERT INTO migration_ledger(migration_name,legacy_key,account_id,state,run_id,updated_at) VALUES('saas-account-identity-v1',?,?,'preparing',?,?)").run(JSON.stringify([identity.provider,identity.subject]),account.accountId,randomUUID(),new Date(CLOCK).toISOString());
      }
      return db.batch(statements);
    }};
    const result=await handleCloudRequest(new Request('https://saas.fixture/api/cloud/snapshot',{method:'PUT',headers:{'X-Finance-App':'1','Content-Type':'application/json'},body:JSON.stringify({expectedUserId:identity.subject,baseRevision:0,mutationId:randomUUID(),snapshot:state(),reason:'save'})}),{db:wrapped,userId:identity.subject});
    assert.equal(result.status,503);
    for(const table of ['cloud_current','cloud_history','cloud_mutations'])assert.equal(db.sqlite.prepare(`SELECT count(*) AS n FROM ${table}`).get()?.n,0);
  }finally{db.close();}
});
