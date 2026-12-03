import { CONTENT_SECURITY_POLICY } from '../../app/content-security-policy.ts';
import {createServer} from 'node:http';
import {mkdtemp,readFile,writeFile,cp,rm,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,extname,dirname} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'vite';
import {createHash} from 'node:crypto';
const ROOT=process.cwd(),TEMP=await mkdtemp(join(tmpdir(),'folego-sw-independent-'));
const A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',B='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
await build({configFile:false,envDir:false,root:ROOT,publicDir:false,logLevel:'warn',define:{'import.meta.env.VITE_HOSTED_BUILD':JSON.stringify('1')},build:{outDir:join(TEMP,'A'),emptyOutDir:true,target:'es2022',rollupOptions:{input:join(ROOT,'browser.html')}}});
for(const file of ['icon.svg','icon-192.png','icon-512.png','manifest.webmanifest'])await cp(join(ROOT,'public',file),join(TEMP,'A',file));
const html=await readFile(join(TEMP,'A','browser.html'),'utf8');await writeFile(join(TEMP,'A','browser.html'),`${html}\n<!-- SYNTHETIC RELEASE A -->\n`);
// Independent fixtures require browser-canonical URLs, including characters encodeURIComponent over-escapes.
const specialAssets=['qa@+$&,;=:[].js','space name.css','nested/qa-ç.js'];
for(const name of specialAssets){const filename=join(TEMP,'A','assets',name);await mkdir(dirname(filename),{recursive:true});await writeFile(filename,'/* SYNTHETIC_PUBLIC_ASSET */\n');}
const generate=directory=>{const result=spawnSync(process.execPath,['scripts/precache.mjs',directory,'hosted'],{cwd:ROOT,stdio:'inherit'});if(result.status!==0)throw Error(`Official precache generator failed: ${result.status}`);};
generate(join(TEMP,'A'));await cp(join(TEMP,'A'),join(TEMP,'B'),{recursive:true});await writeFile(join(TEMP,'B','index.html'),`${html}\n<!-- SYNTHETIC RELEASE B -->\n`);await mkdir(join(TEMP,'B','assets'),{recursive:true});await writeFile(join(TEMP,'B','assets','qa-release-B.txt'),'Synthetic release B complete artifact\n');generate(join(TEMP,'B'));
const artifacts={};for(const release of ['A','B']){const script=await readFile(join(TEMP,release,'sw.js'),'utf8');const match=/const PRECACHE\s*=\s*(\[[\s\S]*?\]);/.exec(script);if(!match)throw Error('Official generated PRECACHE array not found');const paths=JSON.parse(match[1]);const version=/const RELEASE\s*=\s*['"]([^'"]+)['"]/.exec(script)?.[1];artifacts[release]={paths,release:version,root:await readFile(join(TEMP,release,'index.html'),'utf8')};}
let state,accounts,receipts;function reset(){state={release:'A',owner:A,rootMode:'normal',installRootMode:'normal',failAsset:null,assetMode:'404',dropAck:false,requests:[]};accounts=new Map([[A,{revision:0,snapshot:null,updatedAt:null}],[B,{revision:0,snapshot:null,updatedAt:null}]]);receipts=new Map();}reset();
const send=(res,status,body,type='application/json',headers={})=>{res.writeHead(status,{'Content-Type':type,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',...headers});res.end(typeof body==='string'||Buffer.isBuffer(body)?body:JSON.stringify(body));};
const readBody=async req=>{let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>2_000_000)throw Error('Synthetic request too large');}return raw;};
const csp=CONTENT_SECURITY_POLICY;
const server=createServer(async(req,res)=>{try{
 const url=new URL(req.url,'http://127.0.0.1:5190'),path=url.pathname;
 if(path==='/__qa/control'&&req.method==='POST'){const next=JSON.parse(await readBody(req)||'{}');if(next.reset)reset();if(next.seed)accounts.set(next.seed.accountId,{revision:next.seed.revision,snapshot:next.seed.snapshot,updatedAt:'2026-10-20T12:00:00Z'});for(const key of ['release','owner','rootMode','installRootMode','failAsset','assetMode','dropAck'])if(Object.hasOwn(next,key))state[key]=next[key];return send(res,200,{ok:true});}
 if(path==='/__qa/state')return send(res,200,{...state,accounts:Object.fromEntries(accounts),artifacts});
 state.requests.push({path:url.pathname+url.search,method:req.method,destination:req.headers['sec-fetch-dest']??''});
 if(path==='/api/capabilities')return send(res,200,{version:1,financeApi:'v1'});
 if(path==='/api/v1/account')return send(res,200,{accountId:state.owner,status:'active'});
 if(path==='/api/v1/finance/snapshot'){
  const current=accounts.get(state.owner);
  if(req.method==='GET')return send(res,200,{accountId:state.owner,...current});
  if(req.method==='PUT'){const raw=await readBody(req),body=JSON.parse(raw);Object.assign(state.requests.at(-1),{bodyHash:createHash('sha256').update(raw).digest('hex'),mutationId:body.mutationId});const receipt=receipts.get(`${state.owner}:${body.mutationId}`);if(receipt){if(state.dropAck&&receipt.raw===raw){req.socket.destroy();return;}return send(res,receipt.raw===raw?200:409,receipt.raw===raw?receipt.body:{error:{message:'Synthetic mutation conflict'}});}
   if(body.expectedAccountId!==state.owner||body.baseRevision!==current.revision)return send(res,409,{error:{message:'Synthetic revision or owner conflict'}});
   const saved={accountId:state.owner,revision:current.revision+1,snapshot:body.snapshot,updatedAt:'2026-10-20T12:00:00Z'};accounts.set(state.owner,{revision:saved.revision,snapshot:saved.snapshot,updatedAt:saved.updatedAt});receipts.set(`${state.owner}:${body.mutationId}`,{raw,body:saved});if(state.dropAck){req.socket.destroy();return;}return send(res,200,saved);
  }
 }
 if(path==='/api/v1/finance/history')return send(res,200,{history:[]});
 if(path==='/api/bank/status')return send(res,200,{userId:'synthetic-sw-owner',accountId:state.owner,configured:false,missingKeys:[],connections:[]});
 if(path==='/api'||path.startsWith('/api/')||['/export','/download','/session-alias','/signin-with-chatgpt','/signout-with-chatgpt','/callback','/assets/not-in-build.js'].includes(path))return send(res,200,`PRIVATE_HTTP_SENTINEL ${path}`,'text/plain');
 if(path==='/'||path==='/index.html'){
  const mode=req.headers['sec-fetch-dest']==='document'?state.rootMode:state.installRootMode==='normal'?state.rootMode:state.installRootMode;
  if(mode==='private200')return send(res,200,'<html><body>PRIVATE_ROOT_UNEXPECTED_SENTINEL</body></html>','text/html',{'Content-Security-Policy':csp});
  if(mode==='unexpected200')return send(res,200,'<html><body>NONPRIVATE_UNEXPECTED_ROOT_SENTINEL</body></html>','text/html',{'Cache-Control':'no-store','Content-Security-Policy':csp});
  if(mode==='redirect')return send(res,302,'','text/plain',{Location:'/session-alias'});
  if(mode==='401'||mode==='500')return send(res,Number(mode),'ROOT_HTTP_ERROR_SENTINEL','text/html');
  return send(res,200,artifacts[state.release].root,'text/html; charset=utf-8',{'Cache-Control':'no-store','Content-Security-Policy':csp});
 }
 if(path===state.failAsset&&state.assetMode!=='privateSame'){if(state.assetMode==='private200')return send(res,200,'PRIVATE_ASSET_SENTINEL','application/javascript');return send(res,404,'MISSING_ASSET_SENTINEL','text/plain');}
 const directory=join(TEMP,state.release),file=resolve(directory,`.${decodeURIComponent(path)}`);if(!file.startsWith(directory+'/'))return send(res,403,'Forbidden','text/plain');
 let bytes;try{bytes=await readFile(file);}catch{return send(res,404,'Not found','text/plain');}
 const mime={'.js':'application/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json','.txt':'text/plain'}[extname(file)]??'application/octet-stream';
 return send(res,200,bytes,mime,{'Cache-Control':path===state.failAsset&&state.assetMode==='privateSame'?'private, no-store':path==='/sw.js'?'no-cache':'public, max-age=3600',...(path==='/sw.js'?{'Service-Worker-Allowed':'/'}:{})});
 }catch(error){console.error('Synthetic SW server error:',error.message);if(!res.headersSent)send(res,500,'Synthetic fixture error','text/plain');else res.end();}});
const other=createServer((req,res)=>send(res,200,'EXTERNAL_ORIGIN_SYNTHETIC_SENTINEL','text/plain',{'Access-Control-Allow-Origin':'*'}));
await new Promise(yes=>other.listen(5191,'127.0.0.1',yes));await new Promise(yes=>server.listen(5190,'127.0.0.1',yes));console.log(`Independent production SW fixture ready: ${TEMP}`);
let closing=false;async function close(){if(closing)return;closing=true;server.closeAllConnections();other.closeAllConnections();await Promise.all([new Promise(yes=>server.close(yes)),new Promise(yes=>other.close(yes))]);await rm(TEMP,{recursive:true,force:true});process.exit(0);}process.on('SIGTERM',close);process.on('SIGINT',close);
