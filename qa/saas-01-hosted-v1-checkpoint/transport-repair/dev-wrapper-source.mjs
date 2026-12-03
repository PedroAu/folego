import {WorkerEntrypoint} from 'cloudflare:workers';
import compiled from "./index.js";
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
}