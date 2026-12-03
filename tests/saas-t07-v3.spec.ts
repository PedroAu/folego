import {createHash,randomUUID} from 'node:crypto';
import {readFile,lstat} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {fileURLToPath} from 'node:url';
import {chromium,webkit,type Browser,type BrowserServer,type BrowserContext,type Page,type Request,type Response as BrowserResponse} from '@playwright/test';
import {emptyState,validateState,type State} from '../src/core.ts';
import {T07_CONFIG as C} from '../playwright.saas-t07-v3.config.ts';

type Label='A'|'B';
type Envelope={accountId:string;revision:number;snapshot:State|null;updatedAt:string|null};
type Metric={count:number;minRevision?:number|null;maxRevision?:number|null;snapshotBytes?:number;hits?:number;labels?:Record<Label,Metric>;digest?:string};
type Capacity={financial:{tables:Record<string,Metric>;labels:Record<Label,{tables:Record<string,Metric>}>};authority:{tables:Record<string,Metric>;generations:Record<Label,number>};operational:{tables:Record<string,Metric>;counters:{requests:number;realNetwork:number;outboundDenied:number;outboundCanaryHits:number;statuses:Record<string,number>};provider:{total:number;followAttempts:number;stages:Record<string,number>;responses:unknown[]};configuration:{flags:Record<string,boolean>;bank:string;policy:unknown}};cost:unknown};
type Digests={financial:{labels:Record<Label,{tables:Record<string,Metric>}>;tables:Record<string,Metric>};authority:unknown;cost:unknown};
type Fixture={info:{origin:string;runDir:string;manifestHash:string;releaseHashes:Record<string,string>};close():Promise<void>;issueSession(label:Label):{cookie:string};account(label:Label):Promise<{accountId:string}>;observeCapacity():Promise<Capacity>;digestCapacityRows():Promise<Digests>};
type Context={phase:'chromium'|'webkit';output:string;tempParent:string;runnerPid:number;workDeadlineAt:number;hardDeadlineAt:number;freezeSha256:string;g3Sha256:string};
type Frozen={sourceHashes:Record<string,string>;assetHashes:Record<string,string>;shellHash:string};
type Runner={PACKAGE:string;RELEASE:string;ATTEMPT_ID:string;childContext(engine:string):Promise<Context>;persist(path:string,value:unknown):Promise<void>;resources(context:Context,path:string):Promise<unknown>;observeRuntimeSocket(context:Context,path:string):Promise<unknown>;stopFixtureDiskSampling(context:Context,path:string):Promise<void>;systemErrorDescriptor(error:unknown):unknown;assertionAttribution(value:unknown):{assertionId:string|null;assertionStage:string|null};anchorBrowser(context:Context,pid:number):Promise<unknown>};
const loadRunner=()=>import(new URL('../qa/saas-01-t07-v3-checkpoint/dev/run-t07-v3.mjs',import.meta.url).href) as Promise<Runner>;
const MASS=[
 {id:'HTML',value:'T07_BEGIN_H <b data-t07-canary="H">T07_LITERAL</b> T07_END_H'},
 {id:'ATTR',value:'T07_BEGIN_A "\'><span data-t07-canary="A" onpointerover="void 0">T07_ATTR</span> T07_END_A'},
 {id:'SCRIPT',value:'T07_BEGIN_S <script data-t07-canary="S">globalThis.__t07Canary=1</script> T07_END_S'},
] as const;
const FINANCIAL=['account_current','account_history','account_mutations','account_mutation_protocols','cloud_current','cloud_history','cloud_mutations'];
const HASH=(value:string|Uint8Array)=>createHash('sha256').update(value).digest('hex');
const same=(a:unknown,b:unknown)=>isDeepStrictEqual(a,b);
const u64=(n:number)=>{const value=Buffer.alloc(8);value.writeBigUInt64BE(BigInt(n));return value;};
// Exactly the approved private observer framing. Expected rows are derived from accepted real PUTs.
function historyHash(table:'account_history'|'cloud_history',owner:string,versions:Envelope[]){
 const name=Buffer.from(table),size=Buffer.alloc(2);size.writeUInt16BE(name.length);
 const h=createHash('sha256').update('folego-h6-table-v1\0').update(size).update(name).update(u64(versions.length));
 for(const version of [...versions].sort((a,b)=>a.revision-b.revision)){
  const row={[table==='account_history'?'account_id':'user_id']:owner,revision:version.revision,snapshot:JSON.stringify(version.snapshot),updated_at:version.updatedAt,reason:'save'};
  const bytes=Buffer.from(JSON.stringify(Object.fromEntries(Object.entries(row).sort(([a],[b])=>a.localeCompare(b)))));
  h.update(createHash('sha256').update('folego-h6-row-v1\0').update(u64(bytes.length)).update(bytes).digest());
 }
 return h.digest('hex');
}
// Failure attribution never uses raw Error.message, assertion actual/expected or a Playwright reporter.
class OracleError extends Error{assertionId:string;assertionStage:string;constructor(id:string,stage:string){super('T07_ORACLE_FAILED');this.name='OracleError';this.assertionId=id;this.assertionStage=stage;}}
type Slot={slot:number;emissionStart:number;caseId:string;stage:string;engine:string;label:Label|null;transport:'NODE'|'BROWSER';kind:'API'|'DOCUMENT'|'ASSET';method:string;path:string;issuedAt:number;completedAt?:number;status?:number;bytes?:number;sha256?:string;requestBytes?:number;requestHash?:string;documentId?:string;action?:string;requestStartAt?:number;headersAt?:number;bodyEndAt?:number;networkTiming?:{startTime:number;responseStart:number;responseEnd:number};readyAtPause?:boolean;blockedAtPause?:boolean};
type CaseResult={id:string;status:'PASS'|'RED'|'NEEDS_WORK'|'NOT_REACHED';assertionId?:string};
async function main(){
 const argv=process.argv.slice(2);if(argv.length!==4||argv[0]!=='--engine'||argv[2]!=='--attempt')throw new OracleError('GATE','STARTUP');
 const engine=argv[1] as 'chromium'|'webkit',R=await loadRunner();if(!C.engines.includes(engine)||argv[3]!==R.ATTEMPT_ID)throw new OracleError('GATE','STARTUP');
 const context=await R.childContext(engine),frozen=JSON.parse(await readFile(join(context.output,'sources.json'),'utf8')) as Frozen;
 let stage='STARTUP',fixture:Fixture|undefined,browser:Browser|undefined,browserServer:BrowserServer|undefined,firstFailure:unknown=null,closeComplete=false;
 const contexts:BrowserContext[]=[],ledger:Slot[]=[],completion:number[]=[],external:{hash:string}[]=[],resourceSamples:{stage:string;sample:unknown}[]=[],checkpoints:unknown[]=[],documents:unknown[]=[],oracles:unknown[]=[],cases:CaseResult[]=C.cases.map(id=>({id,status:'NOT_REACHED'}));
 const pending=new Set<Promise<void>>(),requestSlots=new WeakMap<Request,Slot>(),requestFailures:unknown[]=[];
 let baseline:{summary:Capacity;digests:Digests}|undefined,date='',currentCase='SETUP',modalExpected=false,documentId='NONE',action='IDLE';
 const LEDGER_PREDICATES=['EMISSION_ORDER','MODEL_STATE_LIMIT','NO_SOURCE_VALID_FLIGHT','REFRESH_LOADING_INVARIANT','EXTRA_INVOCATION_CAP','LABEL_DOCUMENT','NODE_BASE_SEQUENCE','HTTP_CAPS','COMPLETION'] as const;
 type LedgerPredicate=typeof LEDGER_PREDICATES[number];
 let ledgerFailure:unknown=null;
 const check=(id:string,value:unknown)=>{if(!value)throw new OracleError(id,stage);};
 const ledgerCheck=(predicate:LedgerPredicate,value:unknown,doc='INVOCATION',slots:Slot[]=ledger.filter(s=>s.kind==='API'))=>{
  if(value)return;check('LEDGER',LEDGER_PREDICATES.includes(predicate));
  const finite=(n:unknown)=>typeof n==='number'&&Number.isFinite(n)?n:null;
  const routeTokens=new Map(Object.entries(C.routes).map(([token,path])=>[path,token]));
  ledgerFailure={predicate,documentId:['A_INITIAL','A_RELOAD','B_INITIAL'].includes(doc)?doc:'INVOCATION',assertionStage:stage,slots:slots.slice(0,46).map(r=>({slot:r.slot,documentId:['A_INITIAL','A_RELOAD','B_INITIAL'].includes(r.documentId??'')?r.documentId:'INVOCATION',method:['GET','PUT'].includes(r.method)?r.method:'OTHER',token:routeTokens.get(r.path)??'OTHER',label:r.label,emissionStart:finite(r.emissionStart),requestStartDiagnostic:finite(r.requestStartAt),headersDiagnostic:finite(r.headersAt),bodyEndDiagnostic:finite(r.bodyEndAt),networkTimingDiagnostic:r.networkTiming?{startTime:finite(r.networkTiming.startTime),responseStart:finite(r.networkTiming.responseStart),responseEnd:finite(r.networkTiming.responseEnd)}:null,readyAtPause:r.readyAtPause===true,blockedAtPause:r.blockedAtPause===true,action:['BOOT','EDITOR','HISTORY','IDLE'].includes(r.action??'')?r.action:'OTHER'})),networkTimesAreDiagnosticOnly:true,refreshAdmissionRequires:{readyAtPause:false,blockedAtPause:false}};
  throw new OracleError('LEDGER',stage);
 };

 const windowIndex=Math.floor(Date.now()/C.windowMs);
 const checkWindow=()=>{check('WINDOW',Math.floor(Date.now()/C.windowMs)===windowIndex);check('WINDOW',(windowIndex+1)*C.windowMs-Date.now()>=C.minWindowHeadroomMs);};
 const reserve=(label:Label|null,transport:Slot['transport'],method:string,path:string,kind:Slot['kind'])=>{
  checkWindow();check('LEDGER',Date.now()<context.workDeadlineAt);check('LEDGER',ledger.length<177);
  const slot:Slot={slot:ledger.length,emissionStart:performance.now(),caseId:currentCase,stage,engine,label,transport,kind,method,path,issuedAt:Date.now()};ledger.push(slot);return slot;
 };
 const finish=(slot:Slot,status:number,bytes:Buffer|Uint8Array)=>{slot.status=status;slot.bytes=bytes.length;slot.sha256=HASH(bytes);slot.completedAt=Date.now();completion.push(slot.slot);check('HTTP',status===200);};
 const track=(promise:Promise<void>)=>{pending.add(promise);void promise.catch(()=>{requestFailures.push({assertionId:'HTTP',assertionStage:stage});}).finally(()=>pending.delete(promise));};
 const drain=async()=>{await Promise.allSettled([...pending]);check('HTTP',requestFailures.length===0);};
 const sample=async()=>{if(fixture){resourceSamples.push({stage,sample:await R.resources(context,fixture.info.runDir)});check('RESOURCE',resourceSamples.length<64);}};
 const sessions={} as Record<Label,{cookie:string}>,owners={} as Record<Label,string>,accepted={} as Record<'A1'|'A2'|'B1',Envelope>;
 const node=async(label:Label|null,path:string,method='GET',body?:unknown)=>{
  check('HTTP',!!fixture&&path.startsWith('/')&&!path.includes('?'));const origin=fixture!.info.origin;
  const slot=reserve(label,'NODE',method,path,'API'),wire=body===undefined?undefined:JSON.stringify(body);if(wire){slot.requestBytes=Buffer.byteLength(wire);slot.requestHash=HASH(wire);}
  const response=await fetch(origin+path,{method,redirect:'manual',signal:AbortSignal.timeout(Math.min(5000,Math.max(1,context.workDeadlineAt-Date.now()))),headers:{Origin:origin,'X-Finance-App':'1','Content-Type':'application/json',...(label?{cookie:sessions[label].cookie}:{})},body:wire});
  const bytes=Buffer.from(await response.arrayBuffer());finish(slot,response.status,bytes);check('HTTP',response.headers.get('content-type')?.includes('application/json'));
  const tokens=(response.headers.get('cache-control')??'').split(',').map(s=>s.trim().toLowerCase());check('HTTP',tokens.includes('private')&&tokens.includes('no-store')&&!tokens.includes('public'));
  return JSON.parse(bytes.toString());
 };
 const unchanged=(summary:Capacity,digests:Digests)=>{check('BASELINE',!!baseline&&same(summary.financial,baseline.summary.financial)&&same(summary.authority,baseline.summary.authority)&&same(digests.financial,baseline.digests.financial)&&same(digests.authority,baseline.digests.authority));};
 const observe=async(initial=false)=>{
  await drain();await sample();const summary=await fixture!.observeCapacity(),digests=await fixture!.digestCapacityRows();if(!initial)unchanged(summary,digests);
  check('EGRESS',summary.operational.counters.realNetwork===0&&summary.operational.counters.outboundDenied===0&&summary.operational.counters.outboundCanaryHits===0&&summary.operational.provider.total===0&&summary.operational.provider.followAttempts===0&&same(summary.operational.provider.stages,{})&&same(summary.operational.provider.responses,[])&&external.length===0);
  check('EGRESS',summary.operational.configuration.bank==='none'&&same(summary.operational.configuration.flags,{read:true,write:true,shadow:true})&&same(summary.operational.configuration.policy,C.policy));
  check('QUOTA',summary.operational.counters.requests===ledger.length&&same(summary.operational.counters.statuses,{'200':ledger.length}));
  const api=ledger.filter(s=>s.kind==='API'),buckets=summary.operational.tables.rate_limit_buckets;
  check('QUOTA',buckets.count===12&&buckets.hits===1+4*(api.length-1));
  checkpoints.push({stage,financial:summary.financial,authority:summary.authority,digests,operational:summary.operational,cost:summary.cost});return {summary,digests};
 };
 const cleanDOM=async(page:Page,expected:string[],forms=false)=>{
  const result=await page.evaluate(({values,forms})=>{
   const cells=[...document.querySelectorAll('.tx-description > strong')];
   const actual=cells.map(cell=>cell.textContent??'').sort(),wanted=[...values].sort();
   const literal=actual.length===wanted.length&&actual.every((value,index)=>value===wanted[index])&&cells.every(cell=>cell.children.length===0);
   const controls=[...document.querySelectorAll('[data-action="edit-tx"]')];
   const records=values.map(value=>({value,id:value==='T07_B_ONLY'?'t07-b':value.startsWith('T07_BEGIN_H')?'t07-html':value.startsWith('T07_BEGIN_A')?'t07-attr':'t07-script'}));
   const editableView=!!document.querySelector('[data-action="go-transactions"][aria-current="page"]');
   const labels=!editableView&&controls.length===0||controls.length===records.length&&records.every(record=>{const matches=controls.filter(control=>control.getAttribute('data-id')===record.id);return matches.length===1&&matches[0].getAttribute('aria-label')==='Editar '+record.value&&matches[0].closest('.tx-row')?.querySelector('.tx-description > strong')?.textContent===record.value;});
   const targets=[...cells,...controls,...(forms?[...document.querySelectorAll('#dialog-form input[name="description"]')]:[])];
   const handlers=targets.every(node=>[...node.attributes].every(attr=>!/^on/i.test(attr.name)&&!attr.name.startsWith('data-t07'))&&['onpointerover','onclick','onerror','onload'].every(name=>(node as unknown as Record<string,unknown>)[name]===null||!((node as unknown as Record<string,unknown>)[name])));
   return {literal,labels,handlers,noCanaryElements:document.querySelectorAll('[data-t07-canary]').length===0,canary:(globalThis as unknown as {__t07Canary?:number}).__t07Canary===0};
  },{values:expected,forms});
  check('DOM',result.literal&&result.noCanaryElements);check('ATTRIBUTE',result.labels&&result.handlers);check('CANARY',result.canary);oracles.push({stage,...result});
 };
 const authenticated=async(page:Page,revision:number)=>{
  await page.waitForFunction(rev=>document.querySelector('.cloud-banner')?.textContent?.includes(`Sincronizado · versão ${rev}`),revision,{timeout:C.assertionMs});
  await page.evaluate(()=>new Promise<void>(yes=>requestAnimationFrame(()=>requestAnimationFrame(()=>yes()))));await drain();
 };
 const captureDocument=async(response:BrowserResponse|null,page:Page,documentId:string)=>{
  check('CSP_PROVENANCE',response&&response.status()===200&&new URL(response.url()).pathname==='/');
  const headers=await response!.allHeaders(),wireHeaders=await response!.headersArray(),bytes=await response!.body();
  check('CSP_PROVENANCE',headers['content-type']?.startsWith('text/html')&&HASH(bytes)===frozen.shellHash);
  const names=['content-security-policy','content-security-policy-report-only'];
  const policies=names.map(name=>{const value=headers[name]??'',parts=value.split(',').map(policy=>policy.split(';').map(d=>d.trim()).filter(Boolean));return {name,present:Object.hasOwn(headers,name),bytes:Buffer.byteLength(value),sha256:HASH(value),wireFieldCount:wireHeaders.filter(h=>h.name.toLowerCase()===name).length,combinedPolicyCount:value?parts.length:0,directives:parts.map(ds=>ds.map(d=>({name:/^[a-z-]+$/.test(d.split(/\s/)[0])?d.split(/\s/)[0]:'other',classes:[...new Set(d.split(/\s+/).slice(1).map(v=>v==="'none'"?'none':v==="'self'"?'self':v==="'unsafe-inline'"?'unsafe-inline':v==="'unsafe-eval'"?'unsafe-eval':v.startsWith("'nonce-")?'nonce':/^'sha(256|384|512)-/.test(v)?'hash':v.startsWith('https:')?'https':v.startsWith('http:')?'http':'other'))].sort()})))};});
  const meta=await page.locator('meta[http-equiv]').evaluateAll(nodes=>nodes.filter(n=>n.getAttribute('http-equiv')?.toLowerCase()==='content-security-policy').map(n=>n.getAttribute('content')??''));
  const enforceFields=wireHeaders.filter(h=>h.name.toLowerCase()==='content-security-policy');
  const reportFields=wireHeaders.filter(h=>h.name.toLowerCase()==='content-security-policy-report-only');
  const exact=enforceFields.length===1&&enforceFields[0].value===C.expectedCSP.enforce&&headers['content-security-policy']===C.expectedCSP.enforce&&reportFields.length===0&&!Object.hasOwn(headers,'content-security-policy-report-only')&&meta.length===0;
  documents.push({documentId,status:response!.status(),rootPath:'/',sameOrigin:new URL(response!.url()).origin===fixture!.info.origin,bodyBytes:bytes.length,bodyHash:HASH(bytes),policies,meta:meta.map(value=>({bytes:Buffer.byteLength(value),sha256:HASH(value)})),originalWorkerHeaderCardinality:'UNAVAILABLE_BOUNDARY_NORMALIZES',browserWireCardinalityObserved:true,expectedCanonicalEnforceMatched:exact,cspVerdict:exact?'PASS':'RED'});
  check('CSP_EXPECTATION',exact);
 };
 const create=async(label:Label)=>{
  const ctx=await browser!.newContext({viewport:C.viewport,locale:C.locale,timezoneId:C.timezoneId,serviceWorkers:C.serviceWorkers,acceptDownloads:false});contexts.push(ctx);
  const cookie=sessions[label].cookie,index=cookie.indexOf('=');await ctx.addCookies([{name:cookie.slice(0,index),value:cookie.slice(index+1),domain:'127.0.0.1',path:'/',httpOnly:true,sameSite:'Lax',secure:false}]);
  await ctx.addInitScript(()=>{(globalThis as unknown as {__t07Canary:number}).__t07Canary=0;});
  const page=await ctx.newPage();page.setDefaultTimeout(C.assertionMs);page.setDefaultNavigationTimeout(C.assertionMs);
  await ctx.route('**/*',async route=>{
   const request=route.request(),url=new URL(request.url());
   if(url.origin!==fixture!.info.origin){external.push({hash:HASH(request.url())});await route.abort('blockedbyclient');return;}
   const path=url.pathname,isAPI=path.startsWith('/api/'),kind=path==='/'?'DOCUMENT':isAPI?'API':'ASSET';
   if(url.search||request.method()!=='GET'||(isAPI&&!Object.values(C.routes).includes(path))||(kind==='ASSET'&&!Object.hasOwn(frozen.assetHashes,path))){requestFailures.push({assertionId:'LEDGER',assertionStage:stage});await route.abort('blockedbyclient');return;}
   const slot=reserve(label,'BROWSER',request.method(),path,kind);slot.documentId=documentId;slot.action=action;requestSlots.set(request,slot);
   if(kind==='API'){const state=await page.evaluate(()=>({ready:!!document.querySelector('.cloud-banner.synced'),blocked:(document.querySelector('#modal') as HTMLDialogElement|null)?.open===true||(document.querySelector('[data-action="cloud-history"]') as HTMLButtonElement|null)?.disabled===true}));slot.readyAtPause=state.ready;slot.blockedAtPause=state.blocked;}
   await route.continue();
  });
  page.on('response',response=>track((async()=>{
   const slot=requestSlots.get(response.request());check('LEDGER',slot);const bytes=await response.body();finish(slot!,response.status(),bytes);
   if(slot!.kind==='ASSET')check('RELEASE',HASH(bytes)===frozen.assetHashes[slot!.path]);
   if(slot!.kind==='API'){await response.finished();const timing=response.request().timing();slot!.networkTiming={startTime:timing.startTime,responseStart:timing.responseStart,responseEnd:timing.responseEnd};slot!.requestStartAt=timing.startTime;slot!.headersAt=timing.startTime+timing.responseStart;slot!.bodyEndAt=timing.startTime+timing.responseEnd; // Network timing is diagnostic only; not JS consumption or causal admission.
    const h=await response.allHeaders(),tokens=(h['cache-control']??'').split(',').map(v=>v.trim().toLowerCase());check('HTTP',h['content-type']?.includes('application/json')&&tokens.includes('private')&&tokens.includes('no-store')&&!tokens.includes('public'));}
  })()));
  page.on('requestfailed',()=>{requestFailures.push({assertionId:'HTTP',assertionStage:stage});});
  page.on('dialog',dialog=>{requestFailures.push({assertionId:'CANARY',assertionStage:stage});void dialog.dismiss();});
  page.on('popup',popup=>{requestFailures.push({assertionId:'CANARY',assertionStage:stage});void popup.close();});
  page.on('download',()=>{requestFailures.push({assertionId:'CANARY',assertionStage:stage});});
  page.on('framenavigated',frame=>{if(frame===page.mainFrame()&&frame.url()!=='about:blank'&&frame.url()!==fixture!.info.origin+'/')requestFailures.push({assertionId:'CANARY',assertionStage:stage});});
  return {ctx,page};
 };
 const testcase=async(id:typeof C.cases[number],operation:()=>Promise<void>)=>{
  currentCase=id;stage=id;const started=Date.now();let timer:ReturnType<typeof setTimeout>|undefined;
  const running=operation();
  try{await Promise.race([running,new Promise<never>((_yes,no)=>{timer=setTimeout(()=>no(new OracleError('RESOURCE',id)),C.caseWorkMs);})]);check('RESOURCE',Date.now()-started<=C.caseWorkMs);cases.find(c=>c.id===id)!.status='PASS';}
  catch(error){cases.find(c=>c.id===id)!.status='RED';await browser?.close().catch(()=>{});await Promise.allSettled([running]);throw error;}
  finally{clearTimeout(timer);}
 };
 try{
  // CLI preflight is a separately completed, hash-bound invocation required by checkedGate before this child exists.
  stage='SETUP';
  const {createHostedFixture}=await import(new URL('./helpers/saas-hosted-runtime.mjs',import.meta.url).href) as {createHostedFixture(options:unknown):Promise<Fixture>};
  fixture=await createHostedFixture({port:5292,phase:'v1',flags:{read:true,write:true,shadow:true},bank:'none',policy:C.policy});
  await R.persist(join(context.output,'runtime-ownership.json'),{pid:process.pid,runDir:fixture.info.runDir});
  await R.persist(join(context.output,'socket-observed.json'),await R.observeRuntimeSocket(context,fixture.info.runDir));
  check('RELEASE',fixture.info.manifestHash===R.RELEASE);checkWindow();
  date=new Intl.DateTimeFormat('en-CA',{timeZone:C.timezoneId,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  for(const label of ['A','B'] as const)sessions[label]=fixture.issueSession(label);
  check('HTTP',(await node(null,C.routes.health)).ready===true);
  for(const label of ['A','B'] as const){const account=await node(label,C.routes.account);owners[label]=account.accountId;check('ISOLATION',owners[label]===(await fixture.account(label)).accountId);const value=await node(label,C.routes.snapshot) as Envelope;check('DOMAIN',same(value,{accountId:owners[label],revision:0,snapshot:null,updatedAt:null}));}
  check('ISOLATION',owners.A!==owners.B);
  const A1=validateState({...emptyState(),transactions:MASS.map((m,i)=>({id:`t07-${m.id.toLowerCase()}`,description:m.value,amountCents:1234+i,type:'income',source:'manual',date,category:'Renda'}))});
  const A2=structuredClone(A1);A2.transactions[0].amountCents=4321;
  const B1=validateState({...emptyState(),transactions:[{id:'t07-b',description:'T07_B_ONLY',amountCents:9876,type:'income',source:'manual',date,category:'Renda'}]});
  check('DOMAIN',MASS.every(m=>m.value.length<=160)&&same(A1,validateState(A1))&&same(A2,validateState(A2)));
  for(const [label,revision,snapshot,key]of [['B',1,B1,'B1'],['A',1,A1,'A1'],['A',2,A2,'A2']] as const){
   const value=await node(label,C.routes.snapshot,'PUT',{expectedAccountId:owners[label],baseRevision:revision-1,mutationId:randomUUID(),snapshot,reason:'save'}) as Envelope;
   check('DOMAIN',value.accountId===owners[label]&&value.revision===revision&&typeof value.updatedAt==='string'&&HASH(JSON.stringify(value.snapshot))===HASH(JSON.stringify(snapshot)));accepted[key]=value;
  }
  baseline=await observe(true);
  check('BASELINE',['accounts','auth_identities','migration_ledger'].every(name=>baseline!.summary.authority.tables[name].count===2));
  for(const label of ['A','B'] as const){const count=label==='A'?2:1;
   for(const table of FINANCIAL){const m=baseline.summary.financial.tables[table].labels![label];check('BASELINE',m.count===(table.endsWith('_current')?1:count)&&m.minRevision===(table.endsWith('_current')?count:1)&&m.maxRevision===count);}
   check('BASELINE',baseline.summary.authority.generations[label]===count);
   const versions=label==='A'?[accepted.A1,accepted.A2]:[accepted.B1];
   for(const table of ['account_history','cloud_history'] as const){const owner=table==='account_history'?owners[label]:label==='A'?'local_seedy':'local_seedy_b';check('HISTORY_DIGEST',baseline.digests.financial.labels[label].tables[table].digest===historyHash(table,owner,versions));}
  }
  // Browser descendants are owned via runner->child->launch descendants, sampled by the outer controller before/through launch.
  const browserType=engine==='chromium'?chromium:webkit;
  browserServer=await browserType.launchServer({headless:C.headless,timeout:C.assertionMs,host:'127.0.0.1'});
  check('RESOURCE',new URL(browserServer.wsEndpoint()).protocol==='ws:'&&new URL(browserServer.wsEndpoint()).hostname==='127.0.0.1');
  check('RESOURCE',typeof browserServer.process().pid==='number');await R.anchorBrowser(context,browserServer.process().pid!);
  // Public BrowserServer endpoint is loopback, random and memory-only. No endpoint or token enters evidence.
  browser=await browserType.connect(browserServer.wsEndpoint(),{timeout:C.assertionMs});await sample();
  const A=await create('A');
  await testcase('T07-01',async()=>{
   documentId='A_INITIAL';action='BOOT';const response=await A.page.goto(fixture!.info.origin+'/');await captureDocument(response,A.page,'A_INITIAL');await authenticated(A.page,2);
   await cleanDOM(A.page,MASS.map(m=>m.value));await A.page.locator('.mobile-nav [data-action="go-transactions"]').click();await cleanDOM(A.page,MASS.map(m=>m.value));
  });
  await testcase('T07-02',async()=>{
   for(const [index,mass]of MASS.entries()){
    action='EDITOR';const button=A.page.locator(`[data-action="edit-tx"][data-id="${A2.transactions[index].id}"]`);check('ATTRIBUTE',await button.getAttribute('aria-label')==='Editar '+mass.value);await button.click();modalExpected=true;
    const input=A.page.locator('#dialog-form input[name="description"]');check('EDITOR',await input.inputValue()===mass.value);await cleanDOM(A.page,MASS.map(m=>m.value),true);await A.page.locator('#dialog-form [data-action="close"]').click();modalExpected=false;
   }
   documentId='A_RELOAD';action='BOOT';const response=await A.page.reload();await captureDocument(response,A.page,'A_RELOAD');await authenticated(A.page,2);await cleanDOM(A.page,MASS.map(m=>m.value));
   await A.page.locator('.mobile-nav [data-action="go-settings"]').click();
   const historyResponse=A.page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===C.routes.history,{timeout:C.assertionMs});
   action='HISTORY';await A.page.locator('[data-action="cloud-history"]').click();modalExpected=true;const responseHistory=await historyResponse,history=await responseHistory.json();await responseHistory.finished();
   const entries=[accepted.A2,accepted.A1].map(v=>({revision:v.revision,updatedAt:v.updatedAt,reason:'save',counts:{transactions:3,debts:0,goals:0,connections:0}}));
   check('HISTORY',same(history,{history:entries}));await A.page.locator('#modal[open]').waitFor({state:'visible'});check('HISTORY',await A.page.locator('.history-entry').count()===2);
   await A.page.locator('#modal [data-action="close"]').first().click();modalExpected=false;
   await observe();
  });
  // Close A before launching B: no tabactivation/lifecycle test and no concurrent A timer while B is observed.
  await A.ctx.close();
  await testcase('T07-03',async()=>{
   const B=await create('B');check('ISOLATION',(await B.ctx.storageState()).origins.length===0);
   documentId='B_INITIAL';action='BOOT';const response=await B.page.goto(fixture!.info.origin+'/');await captureDocument(response,B.page,'B_INITIAL');await authenticated(B.page,1);await cleanDOM(B.page,['T07_B_ONLY']);
   const isolated=await B.page.evaluate(({a,descriptions})=>{
    const all=[document.documentElement.textContent??'',...[...document.querySelectorAll('input')].map(n=>n.value),...Object.keys(localStorage),...Object.values(localStorage),...Object.keys(sessionStorage),...Object.values(sessionStorage)];
    return all.every(raw=>!raw.includes(a)&&descriptions.every(d=>!raw.includes(d))&&!['T07_BEGIN_H','T07_BEGIN_A','T07_BEGIN_S'].some(d=>raw.includes(d)));
   },{a:owners.A,descriptions:MASS.map(m=>m.value)});check('ISOLATION',isolated);await B.ctx.close();await observe();
  });
  await testcase('T07-04',async()=>{check('CSP_PROVENANCE',documents.length===3);check('CSP_EXPECTATION',documents.every(d=>(d as {cspVerdict:string}).cspVerdict==='PASS'));oracles.push({stage,expectedEnforceHash:HASH(C.expectedCSP.enforce),expectedReportOnly:'ABSENT',expectedMeta:'ABSENT',status:'PASS'});});
  stage='FINAL';currentCase='FINAL';
  for(const label of ['A','B'] as const)check('BASELINE',same(await node(label,C.routes.snapshot),label==='A'?accepted.A2:accepted.B1));
  await drain();
  // All browser API requests must parse as one of the frozen, finite source sequences.
  const keys=new Map(Object.entries(C.routes).map(([key,path])=>[path,key]));
  // Causal source model, not a shuffle: every continuation follows its predecessor emission;
  // a refresh increments epoch and clears owner/current immediately; stale flights emit no next request.
  type Flight={kind:'REFRESH'|'PROBE'|'HISTORY';epoch:number;slots:number[]};
  type Model={epoch:number;refreshes:number;probes:number;histories:number;flights:Flight[]};
  const sequences={REFRESH:['cap','account','snapshot'],PROBE:['cap','account'],HISTORY:['cap','account','history','cap','account']};
  const selections:unknown[]=[];let aExtras=0,bExtras=0;
  for(const doc of ['A_INITIAL','A_RELOAD','B_INITIAL']){
   const requests=ledger.filter(s=>s.transport==='BROWSER'&&s.kind==='API'&&s.documentId===doc).sort((a,b)=>a.slot-b.slot);
   ledgerCheck('EMISSION_ORDER',requests.length>0&&requests.every((r,i)=>Number.isFinite(r.emissionStart)&&(i===0||requests[i-1].slot<r.slot&&requests[i-1].emissionStart<=r.emissionStart)),doc,requests);
   const seen=new Set<string>();
   const completed=(f:Flight)=>f.slots.length===sequences[f.kind].length;
   const available=(m:Model,beforeSlot:number)=>m.flights.some(f=>f.kind==='REFRESH'&&f.epoch===m.epoch&&completed(f)&&f.slots.at(-1)!<beforeSlot);
   const search=(at:number,m:Model):Model|null=>{
    const key=JSON.stringify([at,m]);if(seen.has(key))return null;seen.add(key);ledgerCheck('MODEL_STATE_LIMIT',seen.size<=20000,doc,requests);
    if(at===requests.length){
     const coherent=m.flights.every(f=>completed(f)||f.epoch<m.epoch&&f.kind!=='HISTORY');
     return coherent&&available(m,Infinity)&&m.histories===(doc==='A_RELOAD'?1:0)?m:null;
    }
    const r=requests[at],token=keys.get(r.path),start=r.slot;
    for(const [i,f]of m.flights.entries()){
     const previousSlot=f.slots.at(-1)!;
     if(completed(f)||f.epoch!==m.epoch||previousSlot>=start||sequences[f.kind][f.slots.length]!==token)continue;
     const next=structuredClone(m);next.flights[i].slots.push(r.slot);const found=search(at+1,next);if(found)return found;
    }
    if(token!=='cap')return null;
    const startFlight=(kind:Flight['kind'])=>{
     const next=structuredClone(m);if(kind==='REFRESH'){next.epoch++;next.refreshes++;}else if(kind==='PROBE')next.probes++;else next.histories++;
     next.flights.push({kind,epoch:next.epoch,slots:[r.slot]});
     if(next.refreshes-1+next.probes>3)return null;return search(at+1,next);
    };
    // cloud.refresh clears owner/current and synchronously notify('loading')->main.render before cap.
    // Therefore BOOT and real REFRESH cap must be unblocked AND not ready at the route pause.
    // Ready=true cannot start REFRESH; it may only belong to a source-valid probe/history flight.
    if(r.blockedAtPause===false&&r.readyAtPause===false){const found=startFlight('REFRESH');if(found)return found;}
    const owner=available(m,start)&&r.readyAtPause===true;
    // history() has one explicit click/capture; both revalidations retain that epoch.
    if(owner&&r.blockedAtPause&&r.action==='HISTORY'&&doc==='A_RELOAD'&&m.histories===0){const found=startFlight('HISTORY');if(found)return found;}
    // One probe flight per current epoch. A serial successor is either its single queued event
    // or a fresh later event; network evidence does not claim to distinguish those callers.
    const activeProbe=m.flights.some(f=>f.kind==='PROBE'&&f.epoch===m.epoch&&(!completed(f)||f.slots.at(-1)!>=start));
    if(owner&&r.blockedAtPause&&!activeProbe){const found=startFlight('PROBE');if(found)return found;}
    return null;
   };
   const selected=search(0,{epoch:0,refreshes:0,probes:0,histories:0,flights:[]});
   // Diagnose the ready/unblocked cap counterexample only after all valid flight parses fail.
   const readyUnblockedCap=requests.some(r=>keys.get(r.path)==='cap'&&r.readyAtPause===true&&r.blockedAtPause===false);
   ledgerCheck(selected===null&&readyUnblockedCap?'REFRESH_LOADING_INVARIANT':'NO_SOURCE_VALID_FLIGHT',selected!==null,doc,requests);
   const extras=selected!.refreshes-1+selected!.probes;if(doc==='B_INITIAL')bExtras+=extras;else aExtras+=extras;
   selections.push({documentId:doc,epochs:selected!.epoch,flights:selected!.flights,extraInvocations:extras,matchingMayBeNonunique:true});
  }
  ledgerCheck('EXTRA_INVOCATION_CAP',aExtras+bExtras<=3);
  ledgerCheck('LABEL_DOCUMENT',ledger.filter(s=>s.transport==='BROWSER'&&s.kind==='API').every(s=>['A_INITIAL','A_RELOAD','B_INITIAL'].includes(s.documentId!)&&s.label===(s.documentId==='B_INITIAL'?'B':'A')));
  const nodeTokens=ledger.filter(s=>s.transport==='NODE').map(s=>s.method==='PUT'?`PUT:${s.label}`:keys.get(s.path)==='health'?'health':`${keys.get(s.path)}:${s.label}`);ledgerCheck('NODE_BASE_SEQUENCE',same(nodeTokens,[...C.baseStages.SETUP,...C.baseStages.FINAL]));
  const api=ledger.filter(s=>s.kind==='API');ledgerCheck('HTTP_CAPS',api.length<=46&&ledger.filter(s=>s.kind==='DOCUMENT').length===3&&ledger.filter(s=>s.kind==='ASSET').length<=128);
  for(const [name,max]of Object.entries(C.apiCaps))if(name!=='total')ledgerCheck('HTTP_CAPS',api.filter(s=>name==='PUT'?s.method==='PUT':s.method==='GET'&&keys.get(s.path)===name).length<=(max as number));
  ledgerCheck('COMPLETION',completion.length===ledger.length&&new Set(completion).size===ledger.length&&ledger.every(s=>s.status===200));
  check('WINDOW',Math.floor(Date.now()/C.windowMs)===windowIndex);await observe();
  await R.persist(join(context.output,'ledger-selection.json'),{fixedAPI:24,aExtras,bExtras,selections,incidentalAttribution:'Emission/token/epoch/current/probe model constrained by ready/blocked facts and frozen source; network timing is diagnostic, no claim of measured JS consumption or queued-vs-later caller',policyCategories:{health:1,admission:api.length-1,auth:api.length-1,read:api.length-4,mutation:3,restore:0},buckets:12,hits:1+4*(api.length-1),issued:ledger.length,completed:completion.length});
 }catch(error){firstFailure={...R.assertionAttribution(error),code:'T07_ORACLE_OR_HARNESS_FAILURE',systemError:R.systemErrorDescriptor(error)};if(ledgerFailure)try{await R.persist(join(context.output,'ledger-failure-diagnostic.json'),ledgerFailure);}catch{/* Preserve original failure; result below also retains only sanitized diagnostics. */}}
 finally{
  stage='CLEANUP';
  // Drain all disk scans before normal browser-profile and fixture removals; RSS continues in the parent.
  try{if(fixture){await sample();await R.stopFixtureDiskSampling(context,fixture.info.runDir);}}catch{firstFailure??={assertionId:'CLEANUP',assertionStage:stage,code:'DISK_DRAIN_FAILED'};}
  for(const ctx of contexts)try{await ctx.close();}catch{firstFailure??={assertionId:'CLEANUP',assertionStage:stage,code:'CONTEXT_CLOSE_FAILED'};}
  try{await browser?.close();await browserServer?.close();}catch{firstFailure??={assertionId:'CLEANUP',assertionStage:stage,code:'BROWSER_CLOSE_FAILED'};}
  try{await drain();if(fixture){await fixture.close();await lstat(fixture.info.runDir).then(()=>{throw new OracleError('CLEANUP',stage);},error=>{if(error.code!=='ENOENT')throw error;});process.send?.({type:'fixture-closed'});closeComplete=true;}}catch{firstFailure??={assertionId:'CLEANUP',assertionStage:stage,code:'FIXTURE_CLOSE_FAILED'};}
  const classification=firstFailure?'RED':'PASS';
  await R.persist(join(context.output,'requests.json'),{ledger,completion,external,assetsComparedToFrozenRelease:true,modalLeftOpen:modalExpected});
  await R.persist(join(context.output,'measurements.json'),{resourceSamples,checkpoints,documents,oracles,mass:MASS.map(m=>({id:m.id,bytes:Buffer.byteLength(m.value),sha256:HASH(m.value)})),date});
  await R.persist(join(context.output,'result.json'),{phase:engine,attemptId:R.ATTEMPT_ID,freezeSha256:context.freezeSha256,g0ReviewSha256:context.g3Sha256,status:classification,firstFailure,ledgerFailure,cases,rendering:cases[0].status,persistenceHistory:cases[1].status,isolation:cases[2].status,CSP:cases[3].status,cleanup:{fixtureClosed:closeComplete},retries:0,skip:0,todo:0,cancel:0,findings:[]});
  process.exitCode=firstFailure?1:0;
 }
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(()=>{process.stderr.write('T07 blocked before observation; sanitized startup error.\n');process.exitCode=1;});
