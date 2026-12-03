import { STANDALONE_CONTENT_SECURITY_POLICY } from '../../app/content-security-policy.ts';
import {createServer} from 'node:http';
import {mkdtemp,readFile,cp,rm,mkdir,appendFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,extname,sep} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {build} from 'vite';

// Isolated QA artifact only: no Vite config/env files, Sites, D1, real bank service, proxy or shared build directories.
const ROOT=process.cwd(),PORT=5192,ORIGIN=`http://127.0.0.1:${PORT}`;
const LOGS=join(ROOT,'qa','saas-local-regression');await mkdir(LOGS,{recursive:true});
const TEMP=await mkdtemp(join(tmpdir(),'folego-local-regression-'));
const requestLog=join(LOGS,'requests.jsonl');
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
await build({configFile:false,envDir:false,root:ROOT,publicDir:false,logLevel:'warn',
 define:{'import.meta.env.VITE_HOSTED_BUILD':JSON.stringify('0')},
 build:{outDir:TEMP,emptyOutDir:true,target:'es2022',rollupOptions:{input:join(ROOT,'browser.html')}}});
for(const file of ['icon.svg','icon-192.png','icon-512.png','manifest.webmanifest'])await cp(join(ROOT,'public',file),join(TEMP,file));
const generated=spawnSync(process.execPath,['scripts/precache.mjs',TEMP,'standalone'],{cwd:ROOT,stdio:'inherit'});
if(generated.status!==0){await rm(TEMP,{recursive:true,force:true});throw new Error('Official precache generation failed.');}
const sw=await readFile(join(TEMP,'sw.js'),'utf8');
const manifest={mode:'local/non-HOSTED',origin:ORIGIN,temporaryDirectory:TEMP,
 sourceHashes:Object.fromEntries(await Promise.all(['tests/ui.spec.ts','src/main.ts','src/cloud.ts','public/sw.js','scripts/precache.mjs'].map(async name=>[name,digest(await readFile(join(ROOT,name)))]))),
 generatedWorkerHash:digest(sw),release:/const RELEASE\s*=\s*["']([^"']+)/.exec(sw)?.[1],
 precache:JSON.parse(/const PRECACHE\s*=\s*(\[[\s\S]*?\]);/.exec(sw)?.[1]??'null'),
 bankFixture:'GET /api/bank/status => {configured:false}, matching server/bank.ts status() without credentials',
 isolation:'CSP self-only plus explicit loopback proxy rejecting external absolute URLs, CONNECT and upgrades; no environment file/proxy/provider server imported.'};
await writeFile(join(LOGS,'artifact.json'),JSON.stringify(manifest,null,2)+'\n');
let logChain=Promise.resolve();
const log=record=>{logChain=logChain.then(()=>appendFile(requestLog,JSON.stringify(record)+'\n'));};
const csp=STANDALONE_CONTENT_SECURITY_POLICY;
const send=(res,status,body,type='text/plain; charset=utf-8',extra={})=>{res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':csp,...extra});res.end(body);};
const server=createServer(async(req,res)=>{
 try{
  // Absolute-form URLs are proxy traffic. The fixture never forwards or resolves them.
  if(!req.url?.startsWith('/')||req.headers.host!==`127.0.0.1:${PORT}`){log({blockedExternal:true,method:req.method,url:req.url});return send(res,403,'External network blocked by local regression fixture.');}
  const url=new URL(req.url,ORIGIN),path=url.pathname;log({method:req.method,path:path+url.search,destination:req.headers['sec-fetch-dest']??''});
  if(path==='/__qa/ready')return send(res,200,JSON.stringify({ready:true,mode:'local',release:manifest.release}),'application/json');
  if(path==='/api/bank/status'&&req.method==='GET')return send(res,200,JSON.stringify({configured:false}),'application/json',{'Cache-Control':'private, no-store'});
  if(path==='/api'||path.startsWith('/api/'))return send(res,404,JSON.stringify({message:'Only synthetic unconfigured bank status exists in this local fixture.'}),'application/json',{'Cache-Control':'private, no-store'});
  if(!['GET','HEAD'].includes(req.method??''))return send(res,405,'Method not allowed.');
  const decoded=decodeURIComponent(path);if(decoded.includes('\0')||decoded.includes('\\'))return send(res,400,'Invalid path.');
  const target=resolve(TEMP,decoded==='/'?'index.html':`.${decoded}`);
  if(!target.startsWith(TEMP+sep))return send(res,403,'Forbidden.');
  let bytes;try{bytes=await readFile(target);}catch{return send(res,404,'Not found.');}
  const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json'}[extname(target)]??'application/octet-stream';
  return send(res,200,req.method==='HEAD'?undefined:bytes,mime,{'Cache-Control':path==='/'?'no-store':path==='/sw.js'?'no-cache':'public, max-age=3600',...(path==='/sw.js'?{'Service-Worker-Allowed':'/'}:{})});
 }catch(error){log({fixtureError:error.message});if(!res.headersSent)send(res,500,'Synthetic local regression fixture failure.');else res.end();}
});
server.on('connect',(req,socket)=>{log({blockedExternal:true,method:'CONNECT',url:req.url});socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');});
server.on('upgrade',(req,socket)=>{log({blockedExternal:true,method:'UPGRADE',url:req.url});socket.destroy();});
await new Promise((yes,no)=>{server.once('error',no);server.listen(PORT,'127.0.0.1',yes);});
console.log(`Isolated local production regression ready at ${ORIGIN}; artifact ${manifest.release}`);
let closing=false;
async function close(){if(closing)return;closing=true;server.closeAllConnections();await new Promise(yes=>server.close(yes));await logChain;await rm(TEMP,{recursive:true,force:true});process.exit(0);}
process.on('SIGTERM',close);process.on('SIGINT',close);
