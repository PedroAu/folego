import {test as base,expect,type Browser,type BrowserContext,type Request} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {emptyState,type State} from '../../src/core.ts';
import {hostedControl,type HostedHello} from './saas-hosted-control.ts';

export {expect};
export type Label='A'|'B';
export type Snapshot={accountId:string;revision:number;snapshot:State|null;updatedAt:string|null};
export type Barrier={entered:Promise<void>;release():void;drop():void};
export type BankResponseObservation={sequence:number;accountLabel:Label|null;status:number;bytes:number;sha256:string};
type TableState=Record<string,{count:number|null;hash:string|null}>;
export type Observation={tables:TableState;financial:{hash:string;tables:TableState};authority:{hash:string;tables:TableState;generations:{A:number|null;B:number|null}};counters:{requests:number;outboundDenied:number;realNetwork:number;provider:{total:number;followAttempts:number;stages:Record<string,number>;responses:{stage:string;status:number;bytes:number}[]}}};
export interface H5Runtime {
 info:HostedHello&{runDir:string};env:Record<string,string>;close():Promise<void>;
 issueSession(label:Label):{cookie:string;handle:string};
 account(label:Label):Promise<{accountId:string;identityId:string;status:string}|null>;
 observe():Promise<Observation>;reconfigure(changes:Record<string,unknown>):Promise<unknown>;
 observeBankResponses():{total:number;responses:BankResponseObservation[]};
 setAccountStatus(label:Label,status:'suspended'):Promise<void>;rebindIdentity(from:'A',to:'B'):Promise<void>;
 holdProvider(stage:string):{entered:Promise<void>;release():void};providerCase(id:string):void;
 holdAppResponse(stage:'snapshot-read'|'snapshot-write'):Barrier;
}
export type RequestSummary={method:string;path:string;status?:number;accountLabel?:Label;mutationId?:string;fetchMetadata:{mode?:string;dest?:string;site?:string}};
export type H5RequestInit={method?:string;body?:unknown;headers?:Record<string,string>};
export type H5={fixture:H5Runtime;origin:string;accounts:Record<Label,string>;requests:RequestSummary[];externalAttempts:string[];setSession(context:BrowserContext,label:Label):Promise<void>;request(label:Label|null,path:string,init?:H5RequestInit):Promise<Response>;snapshot(label:Label):Promise<Snapshot>;seed(label:Label,marker:string):Promise<Snapshot>;createContext(browser:Browser,label?:Label):Promise<BrowserContext>};
type Factory=(options:Record<string,unknown>)=>Promise<H5Runtime>;
type Runner={h5Options(port?:number,artifact?:string):Record<string,unknown>;H5_MANIFEST:string;runH5Preflight(options?:{artifact?:string}):Promise<unknown>};
const runner=()=>import(new URL('./saas-hosted-h5-runner.mjs',import.meta.url).href) as Promise<Runner>;

export const test=base.extend<{h5:H5}>({
 h5:async({browserName: _browserName},use,testInfo)=>{
  const {createHostedFixture}=await import(new URL('./saas-hosted-runtime.mjs',import.meta.url).href) as {createHostedFixture:Factory};
  const {h5Options,H5_MANIFEST}=await runner(),fixture=await createHostedFixture(h5Options(5280,process.env.FOLEGO_H5_ARTIFACT));
  const origin=fixture.info.origin,contexts=new Set<BrowserContext>(),labels=new Map<BrowserContext,Label>(),requests:RequestSummary[]=[],externalAttempts:string[]=[];
  const sessions={A:fixture.issueSession('A'),B:fixture.issueSession('B')},accounts={A:'',B:''};
  const request=async(label:Label|null,path:string,init:H5RequestInit={})=>{
   if(!path.startsWith('/')||new URL(path,origin).origin!==origin)throw new Error('H5 Node request must stay on exact fixture origin');
   return fetch(origin+path,{method:init.method??'GET',redirect:'manual',headers:{Origin:origin,'X-Finance-App':'1','Content-Type':'application/json',...(label?{cookie:sessions[label].cookie}:{}),...init.headers},...(init.body===undefined?{}:{body:JSON.stringify(init.body)})});
  };
  const snapshot=async(label:Label)=>{const response=await request(label,'/api/v1/finance/snapshot');expect(response.status).toBe(200);const value=await response.json() as Snapshot;expect(value.accountId).toBe(accounts[label]);return value;};
  const seed=async(label:Label,marker:string)=>{
   const current=await snapshot(label),state={...emptyState(),transactions:[{id:randomUUID(),description:marker,amountCents:1234,type:'income' as const,date:new Date().toISOString().slice(0,10),category:'Renda',source:'manual' as const}]};
   const response=await request(label,'/api/v1/finance/snapshot',{method:'PUT',body:{expectedAccountId:accounts[label],baseRevision:current.revision,mutationId:randomUUID(),snapshot:state,reason:'save'}});expect(response.status).toBe(200);await response.text();return snapshot(label);
  };
  const setSession=async(context:BrowserContext,label:Label)=>{const cookie=sessions[label].cookie,index=cookie.indexOf('=');await context.addCookies([{name:cookie.slice(0,index),value:cookie.slice(index+1),domain:'127.0.0.1',path:'/',httpOnly:true,secure:false,sameSite:'Lax'}]);labels.set(context,label);};
  const createContext=async(browser:Browser,label?:Label)=>{
   const context=await browser.newContext({baseURL:origin,serviceWorkers:'block',viewport:testInfo.project.use.viewport,locale:'pt-BR',timezoneId:'America/Sao_Paulo',acceptDownloads:true});contexts.add(context);
   await context.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin===origin)return route.continue();externalAttempts.push(url.origin+url.pathname);return route.abort('blockedbyclient');});
   const summaries=new WeakMap<Request,RequestSummary>();
   context.on('request',req=>{const url=new URL(req.url());if(url.origin!==origin)return;const headers=req.headers(),summary:RequestSummary={method:req.method(),path:url.pathname,accountLabel:labels.get(context),fetchMetadata:{mode:headers['sec-fetch-mode'],dest:headers['sec-fetch-dest'],site:headers['sec-fetch-site']}};try{const body=req.postDataJSON() as {mutationId?:string}|null;if(body?.mutationId)summary.mutationId=body.mutationId;}catch{/* Not every request is JSON. */}requests.push(summary);summaries.set(req,summary);});
   context.on('response',response=>{const summary=summaries.get(response.request());if(summary)summary.status=response.status();});
   if(label)await setSession(context,label);return context;
  };
  try{
   const hello=await hostedControl('hello',fixture.env);expect(hello.manifestHash).toBe(H5_MANIFEST);
   for(const label of ['A','B'] as const){const response=await request(label,'/api/v1/account');expect(response.status).toBe(200);accounts[label]=(await response.json()).accountId;expect((await fixture.account(label))?.accountId).toBe(accounts[label]);await seed(label,`H5_SENTINEL_${label}`);}
   expect(accounts.A).not.toBe(accounts.B);
   await use({fixture,origin,accounts,requests,externalAttempts,setSession,request,snapshot,seed,createContext});
   expect(externalAttempts,'Unexpected external request attempts').toEqual([]);
  }finally{
   for(const context of contexts)await context.close();await fixture.close();
   await testInfo.attach('h5-sanitized-requests',{body:Buffer.from(JSON.stringify({manifestHash:fixture.info.manifestHash,requests,externalAttempts,traceExported:false,ownedRuntimeDisposed:true},null,2)),contentType:'application/json'});
  }
 },
 context:async({browser,h5},use)=>{const context=await h5.createContext(browser,'A');try{await use(context);}finally{await context.close();}},
});

// Direct Playwright invocation still enforces the CLI gate before browser launch.
export default async function globalSetup(){const {runH5Preflight,H5_MANIFEST}=await runner();if(process.env.FOLEGO_H5_CLI_PREFLIGHT!==H5_MANIFEST)await runH5Preflight({artifact:process.env.FOLEGO_H5_ARTIFACT});}
