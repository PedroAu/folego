// One sample per mode, fixed request deadline to make a blocked event loop observable.
import assert from 'node:assert/strict';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
const results=[];
for(const mode of ['uint8-sync','blob-async']){
 let callbackCalls=0;
 const mf=new Miniflare(convertV4MiniflareOptions({host:'127.0.0.1',port:0,inspectorPort:0,telemetry:{enabled:false},workers:[{name:'gate',unsafeRegisterWorker:false,modules:true,compatibilityDate:'2026-10-06',script:`import {WorkerEntrypoint} from 'cloudflare:workers';export default class extends WorkerEntrypoint{fetch(){return new Response('Private QA runtime',{status:403})}async dispatch(payload){try{const response=await fetch('http://synthetic.invalid/',{signal:AbortSignal.timeout(400)});return {ok:true,status:response.status,text:await response.text()};}catch(error){return {ok:false,name:error.name};}}}`,outboundService:()=>{callbackCalls++;return new Response('LOCAL CALLBACK',{status:200});}}]}));
 try{const gate=await mf.getWorker('gate'),start=performance.now();const output=await gate.dispatch({bytes:mode==='blob-async'?new Blob([new Uint8Array(10)]):new Uint8Array(10)});const row={mode,...output,callbackCallsAtReturn:callbackCalls,elapsedMs:Math.round(performance.now()-start)};results.push(row);console.log(JSON.stringify(row));}
 finally{await mf.dispose();}
}
assert.equal(results[0].ok,false);assert.equal(results[1].ok,true);assert.equal(results[1].text,'LOCAL CALLBACK');assert.equal(results[1].callbackCallsAtReturn,1);
