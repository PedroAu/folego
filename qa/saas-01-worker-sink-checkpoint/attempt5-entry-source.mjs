// Static source data only; importing does not load or execute the compiled Worker.
export const ENTRY_SOURCE = `import { WorkerEntrypoint } from 'cloudflare:workers';
import compiled from './index.js';
import { validatePrivateRequest, encodePrivateResponse, REQUEST_BYTES } from './qa-private-request.mjs';
const reject=()=>new Response('Private QA runtime',{status:403});
const reply=value=>{const bytes=encodePrivateResponse(value);return bytes?new Response(bytes,{headers:{'content-type':'application/json'}}):new Response(null,{status:413});};
export default class extends WorkerEntrypoint {
  async fetch(request){
    const reader=request.body?.getReader();const chunks=[];let length=0;
    if(reader)for(;;){const part=await reader.read();if(part.done)break;length+=part.value.byteLength;if(length>REQUEST_BYTES){await reader.cancel();return reject();}chunks.push(part.value);}
    const all=new Uint8Array(length);let offset=0;for(const part of chunks){all.set(part,offset);offset+=part.byteLength;}
    const validation=validatePrivateRequest({url:request.url,method:request.method,headers:[...request.headers],body:all},this.env.QA_SINK_RPC_TOKEN);
    if(!validation.ok)return reject();const command=validation.command;
    const keys=Object.keys(command).sort().join(',');
    if(command.op==='CHANNEL_CANARIES'){
      if(keys!=='op')return reject();
      console.log(JSON.stringify({qa:'sink-channel',channel:'stdout',version:1}));
      console.error(JSON.stringify({qa:'sink-channel',channel:'stderr',version:1}));return reply({ok:true});
    }
    if(command.op==='EGRESS_CANARY'){
      if(keys!=='op')return reject();
      const response=await fetch('https://sink-egress-canary.invalid/probe');
      return reply({ok:true,status:response.status});
    }
    if(command.op==='DRAIN'){
      if(keys!=='marker,op'||typeof command.marker!=='string'||!/^[a-f0-9-]{36}$/.test(command.marker))return reject();
      console.log(JSON.stringify({qa:'sink-drain',marker:command.marker,version:1}));return reply({ok:true});
    }
    if(keys!=='case,op,request'||command.case!=='NORMAL'||!command.request)return reject();
    const input=command.request;
    if(Object.keys(input).sort().join(',')!=='body,headers,method,url'||typeof input.url!=='string'
      ||!['GET','PUT'].includes(input.method)||!Array.isArray(input.headers)
      ||(input.body!==null&&typeof input.body!=='string'))return reject();
    const target=new URL(input.url);if(target.origin!=='https://sink.qa.invalid'||!['/api/v1/account','/api/v1/finance/snapshot'].includes(target.pathname))return reject();
    const productRequest=new Request(input.url,{method:input.method,headers:input.headers,...(['GET','HEAD'].includes(input.method)?{}:{body:input.body})});
    const {QA_SINK_RPC_TOKEN,...productEnv}=this.env;
    const response=await compiled.fetch(productRequest,productEnv,this.ctx);
    const responseReader=response.body?.getReader();const output=[];let responseLength=0;
    if(responseReader)for(;;){const part=await responseReader.read();if(part.done)break;responseLength+=part.value.byteLength;if(responseLength>65536){await responseReader.cancel();return new Response(null,{status:413});}output.push(...part.value);}
    return reply({status:response.status,headers:[...response.headers],bytes:output});
  }
}`;
