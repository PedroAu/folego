import assert from 'node:assert/strict';
import {createHostedFixture} from '../../../tests/helpers/saas-hosted-runtime.mjs';
const policy=Object.fromEntries(['admission','health','auth','read','mutation','restore'].map(key=>[key,{limit:10000,windowMs:4_000_000_000_000}]));
const f=await createHostedFixture({port:5245,phase:'v1',flags:{read:true,write:true,shadow:true},policy,bank:'fixture-a'});
try{
 const session=f.issueSession('A');const account=await fetch(f.info.origin+'/api/v1/account',{headers:{cookie:session.cookie}});assert.equal(account.status,200);await account.text();
 const before=await f.observe();assert.deepEqual(await f.probeWrongRpc(),{invalidTokensRejected:2,invalidOriginRejected:true});const after=await f.observe();
 assert.deepEqual(after.tables,before.tables);assert.equal(after.financial.hash,before.financial.hash);assert.equal(after.authority.hash,before.authority.hash);assert.deepEqual(after.quotas,before.quotas);assert.deepEqual(after.counters,before.counters);
 process.stdout.write(JSON.stringify({result:'PASS',invalidTokensRejected:2,invalidOriginRejected:true,allTablesEqual:true,financeEqual:true,authorityEqual:true,quotasEqual:true,countersEqual:true,manifestHash:f.info.manifestHash,retries:0})+'\n');
}finally{await f.close();}
