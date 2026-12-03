const ITEM='11111111-1111-4111-8111-111111111111';
const ACCOUNT='account-qa',TOKEN='qa-provider-token',CURSOR='qa-cursor';
const STAGES=['auth','item','accounts:1','accounts:2','transactions:1','transactions:final'];
const CASES=['success-pages','upstream-502','invalid-cursor','wrong-account-data','oversized-page','invalid-json','redirect-302'];
const BARRIER_TIMEOUT_MS=8000;

/** Pure synthetic transport. Unknown requests return null for the runtime's shared deny service. */
export function createHostedProviderFixture({isEnabled,isClosed,getActive}){
 let selected='success-pages',held=0;
 const pending=new Map(),allHolds=new Set(),counts={total:0,followAttempts:0,stages:{},responses:[]};
 function assertLive(){if(isClosed())throw new Error('Fixture is closed');}
 function providerCase(caseId){assertLive();if(getActive()||allHolds.size)throw new Error('Active request or barrier prevents provider case change');if(!CASES.includes(caseId))throw new Error('Unknown finite provider case');selected=caseId;return selected;}
 function holdProvider(stage){
  assertLive();if(!STAGES.includes(stage)||allHolds.size||getActive())throw new Error('Unknown, active or duplicate provider barrier');
  let enter,rejectEnter,releaseWait,rejectWait,timer,enteredFlag=false,finished=false;
  const entered=new Promise((yes,no)=>{enter=yes;rejectEnter=no;}),wait=new Promise((yes,no)=>{releaseWait=yes;rejectWait=no;});
  // A test may abort before awaiting either promise; timeout/cancellation still cannot become an unhandled rejection.
  entered.catch(()=>{});wait.catch(()=>{});
  const finish=(error)=>{if(finished)return;finished=true;clearTimeout(timer);pending.delete(stage);allHolds.delete(gate);if(enteredFlag)held--;else rejectEnter(error??new Error('Provider barrier released before entry'));if(error)rejectWait(error);else releaseWait();};
  const gate={stage,entered,wait,enter:()=>{enteredFlag=true;held++;enter();},release:()=>finish(),cancel:()=>finish(new Error('Provider barrier cancelled'))};
  timer=setTimeout(()=>finish(new Error('Provider barrier finite timeout')),BARRIER_TIMEOUT_MS);pending.set(stage,gate);allHolds.add(gate);return {entered,release:gate.release};
 }
 const sameKeys=(url,keys)=>[...url.searchParams.keys()].sort().join(',')===[...keys].sort().join(',')&&[...url.searchParams.keys()].length===keys.length;
 async function transport(request){
  if(!isEnabled())return null;
  const url=new URL(request.url);if(url.origin==='https://redirect-canary.fixture.invalid'&&url.pathname==='/forbidden-follow'){counts.followAttempts++;return null;}if(url.origin!=='https://api.pluggy.ai'||url.username||url.password||url.hash)return null;
  let stage;
  if(request.method==='POST'&&url.pathname==='/auth'&&!url.search){
   if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')??''))return null;
   const raw=await request.text();if(new TextEncoder().encode(raw).byteLength>4096)return null;
   let body;try{body=JSON.parse(raw);}catch{return null;}
   if(!body||Array.isArray(body)||Object.keys(body).sort().join(',')!=='clientId,clientSecret'||body.clientId!=='qa-client'||body.clientSecret!=='qa-secret')return null;stage='auth';
  }else if(request.method==='GET'&&request.headers.get('x-api-key')===TOKEN){
   if(url.pathname===`/items/${ITEM}`&&!url.search)stage='item';
   else if(url.pathname==='/accounts'&&sameKeys(url,['itemId','page','pageSize'])&&url.searchParams.get('itemId')===ITEM&&url.searchParams.get('pageSize')==='500'&&['1','2'].includes(url.searchParams.get('page')))stage=`accounts:${url.searchParams.get('page')}`;
   else if(url.pathname==='/v2/transactions'&&url.searchParams.get('accountId')===ACCOUNT){
    if(sameKeys(url,['accountId']))stage='transactions:1';
    else if(sameKeys(url,['accountId','after'])&&url.searchParams.get('after')===CURSOR)stage='transactions:final';
   }
  }
  if(!stage)return null;
  counts.total++;counts.stages[stage]=(counts.stages[stage]??0)+1;
  const gate=pending.get(stage);if(gate){pending.delete(stage);gate.enter();await gate.wait;}
  let status=200,data;
  const transaction={id:'movement-qa',accountId:ACCOUNT,description:'Despesa sintética',amount:-12.34,currencyCode:'BRL',type:'DEBIT',status:'POSTED',date:'2026-10-13T00:00:00Z'};
  if(selected==='redirect-302'){status=302;data={message:'Synthetic redirect body never consumed'};}
  else if(selected==='upstream-502'){status=502;data={message:'Synthetic upstream failure'};}
  else if(stage==='auth')data={apiKey:TOKEN};
  else if(stage==='item')data={id:ITEM,clientUserId:null,status:'UPDATED',executionStatus:'SUCCESS',lastUpdatedAt:'2026-10-13T00:00:00Z',connector:{id:1,name:'Banco sintético',country:'BR',isSandbox:false,isOpenFinance:false}};
  else if(stage==='accounts:1')data={totalPages:2,results:[{id:ACCOUNT,itemId:ITEM,name:'Conta sintética',type:'BANK',currencyCode:'BRL'}]};
  else if(stage==='accounts:2')data={totalPages:2,results:[{id:'card-qa',itemId:ITEM,name:'Cartão sintético',type:'CREDIT',currencyCode:'BRL'}]};
  else if(stage==='transactions:final')data={results:[transaction],next:null};
  else if(selected==='wrong-account-data')data={results:[{...transaction,accountId:'other-account'}],next:null};
  else if(selected==='oversized-page')data={results:[],padding:'x'.repeat(1024*1024+1),next:null};
  else data={results:[transaction,{...transaction,id:'pending-qa',status:'PENDING'},{...transaction,id:'foreign-qa',currencyCode:'USD'}],next:selected==='invalid-cursor'?'?accountId=other-account&after=qa-cursor':`?accountId=${ACCOUNT}&after=${CURSOR}`};
  const text=selected==='invalid-json'&&stage==='transactions:1'?'{"results":':JSON.stringify(data),bytes=new TextEncoder().encode(text).byteLength;
  counts.responses.push({stage,path:stage==='auth'?'/auth':stage==='item'?'/items/{synthetic-item}':stage.startsWith('accounts:')?'/accounts':'/v2/transactions',status,bytes});
  return new Response(text,{status,headers:{'Content-Type':'application/json','Content-Length':String(bytes),...(selected==='redirect-302'?{Location:'https://redirect-canary.fixture.invalid/forbidden-follow?token=synthetic-must-not-leak'}:{})}});
 }
 return {transport,providerCase,holdProvider,counts,hasBarriers:()=>allHolds.size>0,heldCount:()=>held,close:()=>{for(const gate of allHolds)gate.cancel();}};
}
