import {createHostedFixture} from '../../../tests/helpers/saas-hosted-runtime.mjs';
import {emptyState} from '../../../src/core.ts';
import {randomUUID} from 'node:crypto';
const policy=Object.fromEntries(['admission','health','auth','read','mutation','restore'].map(key=>[key,{limit:10000,windowMs:4000000000000}]));
for(const kind of ['finance','bank']){
 const f=await createHostedFixture({port:5244,phase:'v1',flags:{read:true,write:true,shadow:true},policy,bank:'fixture-a'});
 try{
 const {cookie}=f.issueSession('A');
 const account=await(await fetch(f.info.origin+'/api/v1/account',{headers:{cookie}})).json();
 await(await fetch(f.info.origin+'/api/v1/finance/snapshot',{headers:{cookie}})).text();
 const before=await f.observe();
 const response=await fetch(f.info.origin+(kind==='bank'?'/api/bank/sync':'/api/v1/finance/snapshot'),{method:kind==='bank'?'POST':'PUT',headers:{cookie,Origin:'https://outside.example.invalid','X-Finance-App':'1','Content-Type':'application/json'},body:JSON.stringify(kind==='bank'?{itemId:'11111111-1111-4111-8111-111111111111',expectedUserId:'local_seedy',expectedAccountId:account.accountId}:{expectedAccountId:account.accountId,baseRevision:0,mutationId:randomUUID(),snapshot:emptyState(),reason:'save'}),redirect:'manual'});
 const body=await response.text();
 try{const after=await f.observe();console.log(JSON.stringify({kind,status:response.status,headers:Object.fromEntries(response.headers),body,manifestHash:f.info.manifestHash,financialEqual:before.financial.hash===after.financial.hash,authorityEqual:before.authority.hash===after.authority.hash,provider:after.counters.provider.total,outboundDenied:after.counters.outboundDenied,realNetwork:after.counters.realNetwork,quotasEqual:JSON.stringify(before.quotas)===JSON.stringify(after.quotas)}));}
 catch(error){console.log(JSON.stringify({kind,status:response.status,headers:Object.fromEntries(response.headers),body,observe:'FAIL',error:error.message,cause:error.cause?.code}));}
 }finally{await f.close();}
}
