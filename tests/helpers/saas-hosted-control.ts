import {connect} from 'node:net';
import {lstat,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,basename} from 'node:path';

export type HostedHello={kind:string;runId:string;pid:number;phase:string;port:number;origin:string;manifestHash:string;ephemeral:boolean;migrations:{count:number;reapplied:boolean};schema:string[];releaseHashes:Record<string,string>};
export type HostedCounts={tables:Record<string,number>;counters:{requests:number;outboundDenied:number;outboundCanaryHits:number;realNetwork:number;statuses:Record<string,number>};active:number};
/** Only the orchestrator's private temporary UDS may reset this fixture. No HTTP administrative route. */
export async function hostedControl<T=HostedHello>(command:'hello'|'resetLegacy'|'counts'|'shutdown',env=process.env):Promise<T>{
 const runDir=env.FOLEGO_QA_RUN_DIR,socket=env.FOLEGO_QA_CONTROL_SOCKET;
 if(!runDir||!socket||!env.FOLEGO_QA_RUN_ID||!env.FOLEGO_QA_MANIFEST_HASH||!['legacy','v1'].includes(env.FOLEGO_QA_PHASE??''))throw new Error('Hosted fixture handshake required');
 const dir=await lstat(runDir),sock=await lstat(socket);
 if(dirname(await realpath(runDir))!==await realpath(tmpdir())||!basename(runDir).startsWith('folego-hosted-')||dirname(socket)!==runDir||basename(socket)!=='control.sock'||dir.isSymbolicLink()||sock.isSymbolicLink()||!dir.isDirectory()||!sock.isSocket()||(dir.mode&0o777)!==0o700||(sock.mode&0o777)!==0o600||dir.uid!==process.getuid?.()||sock.uid!==dir.uid)throw new Error('Unsafe fixture control path');
 const value=await new Promise<unknown>((yes,no)=>{const client=connect(socket);let data='';client.setTimeout(3000,()=>client.destroy(new Error('Fixture control timeout')));client.on('error',no);client.on('connect',()=>client.write(JSON.stringify({command,runId:env.FOLEGO_QA_RUN_ID,manifestHash:env.FOLEGO_QA_MANIFEST_HASH,phase:env.FOLEGO_QA_PHASE})+'\n'));client.on('data',chunk=>{data+=chunk.toString();if(Buffer.byteLength(data)>32768)client.destroy(new Error('Fixture control response too large'));});client.on('end',()=>{try{const reply=JSON.parse(data);if(!reply.ok)throw new Error(reply.error);yes(reply.result);}catch(error){no(error);}});});
 if(command==='hello'){const hello=value as HostedHello;if(hello.kind!=='folego-hosted-qa'||hello.runId!==env.FOLEGO_QA_RUN_ID||hello.manifestHash!==env.FOLEGO_QA_MANIFEST_HASH||hello.phase!==env.FOLEGO_QA_PHASE||hello.origin!==env.FOLEGO_QA_BASE_URL||!hello.ephemeral||hello.migrations.count!==3||hello.migrations.reapplied)throw new Error('Fixture hello mismatch');}
 return value as T;
}
export function hostedBase(){const base=process.env.FOLEGO_QA_BASE_URL;if(!base||!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)||new URL(base).port==='5173')throw new Error('Explicit isolated hosted BASE required');return base;}
export async function resetHostedLegacy(){await hostedControl('hello');const result=await hostedControl<{tables:Record<string,number>}>('resetLegacy');if(Object.values(result.tables).some(n=>n!==0))throw new Error('Fixture reset incomplete');}

/** Apply to every context, including explicitly launched WebKit and second-device contexts. */
export async function blockHostedExternalRequests(context:import('@playwright/test').BrowserContext){
 const base=hostedBase();await context.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort('blockedbyclient'));
}
