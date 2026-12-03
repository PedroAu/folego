import {createServer} from 'node:http';
import {createServer as createSocketServer} from 'node:net';
import {mkdtemp,cp,readFile,readdir,chmod,rm,mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash,randomUUID,randomBytes} from 'node:crypto';
import {spawn} from 'node:child_process';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {drizzle} from 'drizzle-orm/d1';
import {migrate} from 'drizzle-orm/d1/migrator';
import {createV1FixtureState,validateV1Setup,SYNTHETIC_IDENTITIES} from './saas-hosted-v1-fixtures.mjs';

const PACKAGE=fileURLToPath(new URL('../../',import.meta.url));
const TABLES=['account_mutation_protocols','account_current','account_history','account_mutations','migration_ledger','auth_identities','accounts','rate_limit_buckets','cloud_current','cloud_history','cloud_mutations'];
const COOKIE='folego_qa_session',CONTROL_LIMIT=2048;
// Constant QA navigation target, never dispatched to the product or given session/storage authority.
const LIFECYCLE_AUXILIARY_PATH='/__qa_lifecycle_auxiliary';
const LIFECYCLE_AUXILIARY_HTML='<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>QA lifecycle auxiliary</title></head><body><p>QA lifecycle auxiliary</p></body></html>';
const LIFECYCLE_AUXILIARY_CSP="default-src 'none'; script-src 'none'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
export function minimalEnvironment(extra={}) {
  return {PATH:process.env.PATH??'/usr/bin:/bin',TMPDIR:tmpdir(),LANG:'en_US.UTF-8',...extra};
}
async function inventory(root,directory=root,files={}) {
  for(const entry of await readdir(directory,{withFileTypes:true})){
    const path=join(directory,entry.name);if(entry.isSymbolicLink())throw new Error('Artifact symlinks prohibited');
    if(entry.isDirectory())await inventory(root,path,files);
    else if(entry.isFile())files[relative(root,path)]=hash(await readFile(path));
    else throw new Error('Unexpected artifact file');
  }
  return files;
}
function listen(server,...args){return new Promise((yes,no)=>{server.once('error',no);server.listen(...args,()=>{server.off('error',no);yes();});});}
function send(res,status,body,headers={}){res.writeHead(status,{'Cache-Control':'no-store',...headers});res.end(body);}

/** QA-only boundary. No product sources, environment profiles, SQLite paths or upstream network are read. */
export async function createHostedFixture({artifact=join(PACKAGE,'dist'),port=5200,phase='legacy',flags,policy:explicitPolicy,bank}={}) {
  if(!['legacy','v1'].includes(phase)||!Number.isInteger(port)||port<5200||port>65535)throw new Error('Only finite legacy/v1 fixture on ports 5200+ is supported');
  if(phase==='v1')validateV1Setup({flags,policy:explicitPolicy,bank});
  const runDir=await mkdtemp(join(tmpdir(),'folego-hosted-'));await chmod(runDir,0o700);
  const qaRpcToken=randomBytes(32).toString('hex');
  const runId=randomUUID(),origin=`http://127.0.0.1:${port}`,socketPath=join(runDir,'control.sock');
  let runtime,app,db,v1,refreshRuntime,server,control,closing=false,active=0,resetting=false,healthBarrier=null,appBarrier=null;
  const barrierReleases=new Set();
  const sessions=new Map(),counters={requests:0,outboundDenied:0,outboundCanaryHits:0,realNetwork:0,statuses:{}};
  const bankResponses=[];let bankResponseTotal=0;
  const close=async()=>{if(closing)return;closing=true;appBarrier?.cancel();v1?.close();for(const release of barrierReleases)release();sessions.clear();if(server){server.closeAllConnections();await new Promise(yes=>server.close(yes));}if(control)await new Promise(yes=>control.close(yes));if(runtime)await runtime.dispose();await rm(runDir,{recursive:true,force:true});};
  try {
    // Reserve public ingress before creating workerd; never accept an existing HTTP server.
    server=createServer();await listen(server,port,'127.0.0.1');
    for(const name of ['server','client'])await cp(join(resolve(artifact),name),join(runDir,name),{recursive:true,dereference:false});
    await cp(join(PACKAGE,'drizzle'),join(runDir,'drizzle'),{recursive:true,dereference:false});
    const files=await inventory(runDir),manifestHash=hash(JSON.stringify(files));
    const config=JSON.parse(await readFile(join(runDir,'server/wrangler.json'),'utf8'));
    const sw=await readFile(join(runDir,'client/sw.js'),'utf8');
    const rootHashes=JSON.parse(/const HASHES\s*=\s*(\{[^\n]+\});/.exec(sw)?.[1]??'null');
    if(!rootHashes?.['/'])throw new Error('Release shell manifest missing');
    const moduleNames=Object.keys(files).filter(name=>name.startsWith('server/')&&/\.(mjs|js)$/.test(name));
    moduleNames.sort((a,b)=>a===`server/${config.main}`?-1:b===`server/${config.main}`?1:a.localeCompare(b));
    const compiledMain=relative(join(runDir,'server'),resolve(runDir,'server',config.main));
    if(compiledMain.startsWith('..')||!moduleNames.includes(`server/${compiledMain}`))throw new Error('Compiled entrypoint missing from artifact');
    // The only app entrypoint refuses raw HTTP. Blob arguments force fully buffered async RPC, preserving Node outbound callbacks.
    const qaEntry=`import {WorkerEntrypoint} from 'cloudflare:workers';
import compiled from ${JSON.stringify('./'+compiledMain)};
const reject=message=>({status:403,headers:[['content-type','text/plain;charset=UTF-8']],bytes:new TextEncoder().encode(message)});
export default class extends WorkerEntrypoint {
  fetch(){return new Response('Private QA runtime',{status:403});}
  async qaDispatch(secret,payload){
    if(secret!==this.env.QA_RPC_TOKEN)return reject('Private QA runtime');
    if(new URL(payload.url).origin!==this.env.QA_RPC_ORIGIN)return reject('Private QA origin');
    const {QA_RPC_TOKEN,QA_RPC_ORIGIN,...productEnv}=this.env;
    const request=new Request(payload.url,{method:payload.method,headers:payload.headers,...(['GET','HEAD'].includes(payload.method)?{}:{body:payload.bytes})});
    const response=await compiled.fetch(request,productEnv,this.ctx);
    return {status:response.status,headers:[...response.headers],bytes:new Uint8Array(await response.arrayBuffer())};
  }
}`;
    const modules=[{type:'ESModule',path:join(runDir,'server/qa-entry.mjs'),contents:qaEntry},...moduleNames.map(name=>({type:'ESModule',path:join(runDir,name)}))];
    const legacyPolicy=Object.fromEntries(['admission','health','read','mutation','restore','auth'].map(key=>[key,{limit:10000,windowMs:60000}]));
    if(phase==='v1')v1=createV1FixtureState({initial:{flags,policy:explicitPolicy,bank},getDb:()=>db,getActive:()=>active,isClosed:()=>closing,sessions,tables:TABLES,counters,hasBoundaryBarrier:()=>Boolean(appBarrier||healthBarrier||barrierReleases.size),beginMaintenance:()=>{if(active||resetting)throw new Error('Active request prevents maintenance');resetting=true;},endMaintenance:()=>{resetting=false;},refreshRuntime:()=>refreshRuntime()});
    const outbound=async request=>await v1?.transport(request)??denyOutbound();
    const denyOutbound=()=>{counters.outboundDenied++;return new Response('QA outbound denied',{status:403});};
    const runtimeOptions=()=>convertV4MiniflareOptions({host:'127.0.0.1',port:0,inspectorPort:0,telemetry:{enabled:false},unsafeDevRegistryPath:join(runDir,'registry'),resourcePersistencePath:join(runDir,'state'),resourceTmpPath:join(runDir,'runtime-tmp'),workers:[
      {name:'qa-ingress-denied',unsafeRegisterWorker:false,modules:true,script:'export default {fetch(){return new Response("Private QA runtime",{status:403})}}',compatibilityDate:config.compatibility_date},
      {name:'qa-app',unsafeRegisterWorker:false,modules,modulesRoot:join(runDir,'server'),compatibilityDate:config.compatibility_date,compatibilityFlags:config.compatibility_flags,
        d1Databases:{DB:'qa-ephemeral'},bindings:{...(v1?v1.bindings():{FOLEGO_SAAS_V2_READ_ENABLED:'false',FOLEGO_SAAS_V2_WRITE_ENABLED:'false',FOLEGO_SAAS_V2_SHADOW_WRITE_ENABLED:'false',FOLEGO_SAAS_RATE_LIMITS:JSON.stringify(legacyPolicy)}),QA_RPC_TOKEN:qaRpcToken,QA_RPC_ORIGIN:origin},
        assets:{directory:join(runDir,'client'),binding:'ASSETS',run_worker_first:true,routerConfig:{has_user_worker:true}},
        outboundService:outbound},
      {name:'qa-egress-probe',unsafeRegisterWorker:false,modules:true,script:`export default {fetch(){return fetch(${JSON.stringify(origin+'/__qa_outbound_canary_absent')})}}`,compatibilityDate:config.compatibility_date,outboundService:denyOutbound},
    ]});
    runtime=new Miniflare(runtimeOptions());
    refreshRuntime=async()=>{await runtime.setOptions(runtimeOptions());app=await runtime.getWorker('qa-app');db=await runtime.getD1Database('DB','qa-app');};
    app=await runtime.getWorker('qa-app');db=await runtime.getD1Database('DB','qa-app');
    const orm=drizzle(db),apply=()=>migrate(orm,{migrationsFolder:join(runDir,'drizzle')});
    await apply();const first=await db.prepare('SELECT * FROM __drizzle_migrations ORDER BY id').all();await apply();const second=await db.prepare('SELECT * FROM __drizzle_migrations ORDER BY id').all();
    if(JSON.stringify(first.results)!==JSON.stringify(second.results)||second.results.length!==3)throw new Error('Migration journal was reapplied or incomplete');
    let schema=(await db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all()).results.map(row=>row.name);
    if(TABLES.some(table=>!schema.includes(table)))throw new Error('Incomplete fixture schema');
    const countRows=async()=>Object.fromEntries(await Promise.all(TABLES.map(async table=>[table,(await db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first()).n])));
    const hello=()=>({kind:'folego-hosted-qa',runId,pid:process.pid,phase,port,origin,manifestHash,ephemeral:true,migrations:{count:second.results.length,reapplied:false},schema,releaseHashes:rootHashes});
    server.on('request',async(req,res)=>{
      if(resetting)return send(res,503,'QA reset in progress');active++;counters.requests++;
      try {
        const remote=req.socket.remoteAddress,hostHeaders=req.rawHeaders.filter((_value,index)=>index%2===0&&req.rawHeaders[index].toLowerCase()==='host');
        if(hostHeaders.length!==1||!['127.0.0.1','::ffff:127.0.0.1'].includes(remote)||req.headers.host!==`127.0.0.1:${port}`||!req.url?.startsWith('/')||req.url.startsWith('//'))return send(res,403,'QA boundary rejected request');
        const url=new URL(req.url,origin);
        // Real same-origin HTML for native tab activation. This branch neither reads cookies nor calls Worker/D1.
        if(url.pathname===LIFECYCLE_AUXILIARY_PATH){
          if(req.method!=='GET')return send(res,405,'QA auxiliary requires GET',{'Allow':'GET'});
          if(url.search)return send(res,400,'QA auxiliary accepts no query');
          return send(res,200,LIFECYCLE_AUXILIARY_HTML,{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':LIFECYCLE_AUXILIARY_CSP,'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});
        }
        const headers=new Headers();
        if(url.pathname==='/__qa_outbound_canary_absent')counters.outboundCanaryHits++;
        // Build from rawHeaders so casing and repeated caller-controlled fields cannot survive stripping.
        for(let i=0;i<req.rawHeaders.length;i+=2){const key=req.rawHeaders[i].toLowerCase();if(key.startsWith('mf-')||key.startsWith('x-folego-qa-')||key.startsWith('oai-authenticated-user-')||key.startsWith('x-forwarded-')||['cookie','host','connection','content-length','transfer-encoding','cf-connecting-ip','true-client-ip'].includes(key))continue;headers.append(key,req.rawHeaders[i+1]);}
        const cookies=(req.headers.cookie??'').split(';').map(v=>v.trim()).filter(v=>v.split('=')[0]===COOKIE);
        const token=cookies.length===1?cookies[0].slice(COOKIE.length+1):undefined;
        const session=token?sessions.get(token):undefined;
        if(session&&session.expires<=Date.now()){sessions.delete(token);}
        const authenticated=session&&session.expires>Date.now();
        if(['/signin-with-chatgpt','/signout-with-chatgpt'].includes(url.pathname)){
          if(phase==='v1'&&url.pathname==='/signin-with-chatgpt')return send(res,403,'V1 synthetic sessions are issued only by the owning Node fixture');
          if(req.method!=='GET'||(req.headers.origin&&req.headers.origin!==origin)||req.headers['sec-fetch-site']==='cross-site'||req.headers['sec-purpose']?.includes('prefetch')||req.headers.purpose==='prefetch')return send(res,403,'QA auth rejected');
          let value='';if(url.pathname==='/signin-with-chatgpt'){value=randomBytes(32).toString('hex');sessions.set(value,{identity:'A',expires:Date.now()+3600000});}else if(token)sessions.delete(token);
          let target=url.searchParams.get('return_to')??'/';if(!target.startsWith('/')||target.startsWith('//')||target.includes('\\')||['/signin-with-chatgpt','/signout-with-chatgpt','/callback'].includes(new URL(target,origin).pathname))target='/';
          return send(res,302,'',{'Location':target,'Set-Cookie':`${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${value?3600:0}`});
        }
        if(authenticated){headers.set('oai-authenticated-user-id',SYNTHETIC_IDENTITIES[session.identity]);headers.set('oai-authenticated-user-email','synthetic@example.invalid');}
        const body=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>2*1024*1024)return send(res,413,'QA request limit');body.push(chunk);}
        if(url.pathname==='/api/cloud/health'&&healthBarrier){const barrier=healthBarrier;healthBarrier=null;barrier.enter();await barrier.wait;}
        // Selection is transport-only; authentication still comes exclusively from the captured session.
        // Existing browser Fetch Metadata excludes Node/APIRequestContext setup requests.
        const held=appBarrier&&!appBarrier.claimed&&authenticated&&session.identity==='A'&&url.pathname==='/api/v1/finance/snapshot'&&req.method===(appBarrier.stage==='snapshot-read'?'GET':'PUT')&&req.headers['sec-fetch-mode']==='cors'&&req.headers['sec-fetch-dest']==='empty'&&req.headers['sec-fetch-site']==='same-origin'?appBarrier:null;
        if(held)held.claimed=true;
        const result=await app.qaDispatch(qaRpcToken,{url:url.href,method:req.method,headers:[...headers],bytes:new Blob(body)});
        // Node-only observation of the exact immutable RPC bytes; never read or replace the browser response.
        if(phase==='v1'&&req.method==='POST'&&url.pathname==='/api/bank/sync'){
          bankResponses.push({sequence:++bankResponseTotal,accountLabel:authenticated?session.identity:null,status:result.status,bytes:result.bytes.byteLength,sha256:hash(result.bytes)});
          if(bankResponses.length>16)bankResponses.shift();
        }
        if(held){held.enter();const action=await held.wait;if(action==='drop'){res.destroy();return;}}
        const response=new Response([204,205,304].includes(result.status)?null:result.bytes,{status:result.status,headers:result.headers});
        counters.statuses[response.status]=(counters.statuses[response.status]??0)+1;
        const output=Object.fromEntries(response.headers);delete output['content-encoding'];delete output['content-length'];
        send(res,response.status,Buffer.from(await response.arrayBuffer()),output);
      }catch{if(!res.headersSent)send(res,500,'QA boundary failure');else res.end();}finally{active--;}
    });
    server.on('connect',(_req,socket)=>socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'));
    server.on('upgrade',(_req,socket)=>socket.destroy());
    control=createSocketServer(socket=>{let data='',handled=false;socket.setTimeout(3000,()=>socket.destroy());socket.on('data',async chunk=>{
      data+=chunk.toString();if(Buffer.byteLength(data)>CONTROL_LIMIT)return socket.destroy();if(!data.includes('\n')||handled)return;handled=true;
      try{const message=JSON.parse(data.trim());if(Object.keys(message).sort().join(',')!=='command,manifestHash,phase,runId'||message.runId!==runId||message.phase!==phase||message.manifestHash!==manifestHash)throw new Error('Control identity mismatch');
        let result;
        if(message.command==='hello')result=hello();
        else if(message.command==='counts')result={tables:await countRows(),counters,active};
        else if(message.command==='resetLegacy'){
          if(phase!=='legacy')throw new Error('Legacy reset is not available in v1');
          if(active||resetting)throw new Error('Active request prevents reset');resetting=true;
          try{await db.batch(TABLES.map(table=>db.prepare(`DELETE FROM ${table}`)));sessions.clear();result={tables:await countRows(),migrations:hello().migrations};}finally{resetting=false;}
        }else if(message.command==='shutdown'){result={closing:true};setImmediate(()=>void close());}else throw new Error('Unknown control command');
        socket.end(JSON.stringify({ok:true,result})+'\n');
      }catch(error){socket.end(JSON.stringify({ok:false,error:error.message})+'\n');}
    });});await listen(control,socketPath);await chmod(socketPath,0o600);
    const info={...hello(),runDir,socketPath,files,artifactLabel:'local copied artifact; provenance must match coordination freeze'};
    return {info,env:{FOLEGO_QA_BASE_URL:origin,FOLEGO_QA_RUN_DIR:runDir,FOLEGO_QA_CONTROL_SOCKET:socketPath,FOLEGO_QA_RUN_ID:runId,FOLEGO_QA_MANIFEST_HASH:manifestHash,FOLEGO_QA_PHASE:phase},close,
      observeBankResponses:()=>({total:bankResponseTotal,responses:bankResponses.map(record=>({...record}))}),
      ...(v1?{issueSession:v1.issueSession,revokeSession:v1.revokeSession,account:v1.account,reconfigure:v1.reconfigure,setAccountStatus:v1.setAccountStatus,setFence:v1.setFence,rebindIdentity:v1.rebindIdentity,observe:v1.observe,observeCapacity:v1.observeCapacity,digestCapacityRows:v1.digestCapacityRows,providerCase:v1.providerCase,holdProvider:v1.holdProvider,faultSchema:async mode=>{await v1.faultSchema(mode);schema=(await db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all()).results.map(row=>row.name);}}:{}),
      // Finite post-dispatch barrier: it cannot replace/replay the immutable real RPC result.
      holdAppResponse:stage=>{
        if(closing||phase!=='v1'||!['snapshot-read','snapshot-write'].includes(stage)||appBarrier||active||resetting)throw new Error('Unknown, closed, active or duplicate app response barrier');
        let enter,rejectEnter,resolveWait,rejectWait,timer,enteredFlag=false,finished=false;
        const entered=new Promise((yes,no)=>{enter=yes;rejectEnter=no;}),wait=new Promise((yes,no)=>{resolveWait=yes;rejectWait=no;});
        entered.catch(()=>{});wait.catch(()=>{});
        const finish=(action,error)=>{if(finished)return;finished=true;clearTimeout(timer);if(appBarrier===gate)appBarrier=null;if(!enteredFlag)rejectEnter(error??new Error('App response barrier released before entry'));if(error)rejectWait(error);else resolveWait(action);};
        const gate={stage,claimed:false,wait,enter:()=>{if(!finished){enteredFlag=true;enter();}},cancel:()=>finish(null,new Error('App response barrier cancelled'))};
        appBarrier=gate;timer=setTimeout(()=>finish(null,new Error('App response barrier finite timeout')),8000);
        return {entered,release:()=>finish('release'),drop:()=>{if(stage!=='snapshot-write')throw new Error('Drop requires snapshot-write');if(finished)return;if(!enteredFlag)throw new Error('Drop requires a completed real app response');finish('drop');}};
      },
      // Node-only probes for independent H0 tests; never exposed over HTTP/control.
      holdHealthRequest:()=>{
        if(healthBarrier)throw new Error('Health barrier already pending');let enter,release;
        const entered=new Promise(yes=>{enter=yes;}),wait=new Promise(yes=>{release=()=>{barrierReleases.delete(release);yes();};});
        healthBarrier={enter,wait};barrierReleases.add(release);return {entered,release};
      },
      probeUnknownOutbound:async()=>{const response=await(await runtime.getWorker('qa-egress-probe')).fetch('http://qa-probe.invalid/');return {status:response.status,body:await response.text()};},
      // Finite Node-only diagnostics: never return the private URL/token or successful raw response bytes.
      internalRawIngress:async(path,headers={})=>{
        if(!['/','/api/v1/account','/api/v1/finance/snapshot','/api/cloud/snapshot'].includes(path))throw new Error('Unsupported raw ingress probe');
        const response=await fetch(new URL(path,await runtime.ready),{headers,redirect:'manual'});
        const body=await response.text();return {status:response.status,body:response.status===403?body:'[raw response withheld]'};
      },
      probeWrongRpc:async()=>{
        const assertRejected=(result,message)=>{
          if(result.status!==403||JSON.stringify(result.headers)!==JSON.stringify([['content-type','text/plain;charset=UTF-8']])||!(result.bytes instanceof Uint8Array)||Buffer.from(result.bytes).toString('utf8')!==message)throw new Error('Unexpected QA RPC rejection envelope');
        };
        for(const invalid of [undefined,'wrong'])assertRejected(await app.qaDispatch(invalid,{url:origin,method:'GET',headers:[],bytes:new Blob([])}),'Private QA runtime');
        assertRejected(await app.qaDispatch(qaRpcToken,{url:'http://127.0.0.1:1/',method:'GET',headers:[],bytes:new Blob([])}),'Private QA origin');
        return {invalidTokensRejected:2,invalidOriginRejected:true};
      },
      internalIngress:async headers=>{const response=await runtime.dispatchFetch('http://localhost/',{headers});return {status:response.status,body:await response.text()};},
    };
  }catch(error){await close();throw error;}
}

async function main(){
  const args=process.argv.slice(2),option=(key,fallback)=>{const i=args.indexOf(key);return i<0?fallback:args[i+1];};
  if(option('--host','127.0.0.1')!=='127.0.0.1')throw new Error('Loopback only');
  const allowed=minimalEnvironment();for(const key of Object.keys(process.env))if(!(key in allowed))delete process.env[key];Object.assign(process.env,allowed);
  const fixture=await createHostedFixture({artifact:option('--artifact',join(PACKAGE,'dist')),port:Number(option('--port','5200')),phase:option('--phase','legacy')});
  const stop=async()=>{await fixture.close();};process.once('SIGTERM',stop);process.once('SIGINT',stop);
  const checkpoint=join(PACKAGE,'qa/saas-01-hosted-runtime-checkpoint');await mkdir(checkpoint,{recursive:true});
  await writeFile(join(checkpoint,'artifact-manifest.json'),JSON.stringify(fixture.info,null,2)+'\n');
  try{
    const env=minimalEnvironment(fixture.env);
    const run=async command=>{const child=spawn(process.execPath,command,{cwd:PACKAGE,env,stdio:'inherit'});const terminate=()=>child.kill('SIGTERM');process.once('SIGTERM',terminate);process.once('SIGINT',terminate);try{return await new Promise((yes,no)=>{child.once('error',no);child.once('exit',code=>yes(code??1));});}finally{process.off('SIGTERM',terminate);process.off('SIGINT',terminate);}};
    const smoke=await run(['--test','tests/saas-hosted-smoke.runtime.ts']);if(smoke!==0){process.exitCode=smoke;return;}
    if(args.includes('--ui')||args.includes('--list')){const preflight=await run(['tests/helpers/saas-hosted-browser-preflight.mjs']);if(preflight!==0){process.exitCode=preflight;return;}}
    if(args.includes('--ui')||args.includes('--list'))process.exitCode=await run(['node_modules/@playwright/test/cli.js','test','--config','playwright.saas-hosted.config.ts',...(args.includes('--list')?['--list']:[])]);
    process.stdout.write(JSON.stringify({kind:fixture.info.kind,manifestHash:fixture.info.manifestHash,migrations:fixture.info.migrations,ephemeral:true,artifactLabel:fixture.info.artifactLabel})+'\n');
  }finally{await fixture.close();await writeFile(join(checkpoint,'cleanup.json'),JSON.stringify({runId:fixture.info.runId,ownedRuntimeDisposed:true,ownedTemporaryDirectoryRemoved:true},null,2)+'\n');}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(error=>{process.stderr.write(`${error.stack}\n`);process.exitCode=1;});
