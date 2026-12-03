import {emptyState,validateState} from './core.ts';
import type {State} from './core.ts';

export type CloudProtocol='legacy'|'v1';
type SnapshotBody={revision:number;snapshot:State|null;updatedAt:string|null};
export type Snapshot=SnapshotBody&({userId:string;accountId?:never}|{accountId:string;userId?:never});
export interface HistoryEntry {revision:number;updatedAt:string;reason:string;counts:{transactions:number;debts:number;goals:number}}
type PendingOperation={baseRevision:number;mutationId:string;expectedUserId?:string;expectedAccountId?:string}&({snapshot:State;reason:string;restoreRevision?:never}|{restoreRevision:number;snapshot?:never;reason?:never});
export type CloudCapture={protocol:CloudProtocol;ownerId:string;epoch:number;revision:number};
export type IdentityProbeResult='same'|'changed'|'denied'|'indeterminate'|'stale'|'unresolved';
export type ImportTicket=Readonly<{capture:Readonly<CloudCapture>;incoming:string;backup:string;slot:string;occupied:boolean}>;
export type RecoveryCopy={key:string;bytes:number};
export type LocalCopy={id:string;protocol:CloudProtocol;ownerId:string;revision:number|null;hasPending:boolean};
export type CloudStatus='loading'|'ready'|'saving'|'offline'|'auth'|'conflict'|'error';
class CloudError extends Error {status:number;constructor(message:string,status:number){super(message);this.status=status;}}
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_RESPONSE_BYTES=10_000_000;
const API_TIMEOUT_MS=15_000;
const key=(protocol:CloudProtocol,ownerId:string)=>`folego-cloud-${protocol==='v1'?'v2':'v1'}:${ownerId}`;
const pointer=(protocol:CloudProtocol)=>protocol==='v1'?'folego-cloud-last-account-v2':'folego-cloud-last-user-v1';
const endpoint=(protocol:CloudProtocol,path:string)=>`/api/${protocol==='v1'?'v1/finance':'cloud'}/${path}`;
function validateSnapshot(value:unknown,protocol:CloudProtocol,ownerId?:string):Snapshot {
 const v=value as Snapshot;
 const owner=protocol==='v1'?v?.accountId:v?.userId;
 if(!v||typeof owner!=='string'||!owner||(protocol==='v1'&&!UUID.test(owner))||(ownerId!==undefined&&owner!==ownerId)||!Number.isSafeInteger(v.revision)||v.revision<0||!(v.updatedAt===null||typeof v.updatedAt==='string'))throw new CloudError('Resposta do banco inválida ou de outra conta. Seus dados locais foram preservados.',409);
 if(protocol==='v1'&&v.userId!==undefined)throw new CloudError('Resposta do banco inválida. Seus dados locais foram preservados.',409);
 return {...v,snapshot:v.snapshot===null?null:validateState(v.snapshot)};
}
/** One domain store, with explicit authenticated transport and immutable pending bytes. */
export class CloudStore {
 status:CloudStatus='loading';message='Consultando seu banco privado…';current:Snapshot|null=null;pending:PendingOperation|null=null;damagedPending:string|null=null;cacheWarning='';epoch=0;
 private owner:{protocol:CloudProtocol;ownerId:string}|null=null;
 private pendingBody:string|null=null;
 private importTickets=new WeakSet<ImportTicket>();
 private identityProbeFlight:{capture:CloudCapture;queued:boolean;promise:Promise<IdentityProbeResult>}|null=null;
 private storage:Storage;private request:typeof fetch;private changed:()=>void;
 constructor(storage:Storage,request:typeof fetch=fetch,changed:()=>void=()=>{}){this.storage=storage;this.request=(...args)=>request(...args);this.changed=changed;}
 get protocol(){return this.owner?.protocol??null;}
 get ownerId(){return this.owner?.ownerId??null;}
 get accountId(){return this.protocol==='v1'?this.ownerId:null;}
 get state(){return this.current?.snapshot??emptyState();}
 get ready(){return this.owner!==null&&this.current!==null&&this.status==='ready'&&!this.pending&&!this.damagedPending;}
 capture():CloudCapture {if(!this.owner||!this.current)throw new Error('Sincronize com sua conta antes de continuar.');return {...this.owner,epoch:this.epoch,revision:this.current.revision};}
 matches(capture:CloudCapture,revision=false){return this.owner?.protocol===capture.protocol&&this.owner.ownerId===capture.ownerId&&this.epoch===capture.epoch&&(!revision||this.current?.revision===capture.revision);}
 private assertCurrent(capture:CloudCapture,revision=false){if(!this.matches(capture,revision))throw new CloudError('A conta ou a versão mudou. A operação original foi preservada; confirme novamente.',409);}
 private notify(status:CloudStatus,message:string){this.status=status;this.message=message+(status==='ready'&&this.cacheWarning?` · ${this.cacheWarning}`:'');this.changed();}
 private clearMemory(){this.current=null;this.pending=null;this.pendingBody=null;this.damagedPending=null;this.owner=null;this.cacheWarning='';}
 suspend(){this.epoch++;this.clearMemory();this.notify('loading','Sincronize com sua conta para consultar seus registros.');}
 private async api(url:string,method='GET',body?:string):Promise<unknown>{
  let response:Response;
  try{response=await this.request(url,{method,credentials:'same-origin',cache:'no-store',redirect:'manual',headers:{'X-Finance-App':'1',...(body===undefined?{}:{'Content-Type':'application/json'})},body,signal:AbortSignal.timeout(API_TIMEOUT_MS)});}catch{throw new CloudError('Sem conexão com a nuvem. A cópia deste aparelho está preservada. Tente sincronizar quando a conexão voltar.',0);}
  if(response.type==='opaqueredirect'||(response.status>=300&&response.status<400))throw new CloudError('Entre novamente com sua conta para consultar o banco privado.',401);
  const length=Number(response.headers.get('Content-Length'));
  if(Number.isFinite(length)&&length>MAX_RESPONSE_BYTES)throw new CloudError('Resposta do banco maior que o limite. A cópia local foi preservada.',503);
  // Bound streamed bytes too; Content-Length alone is not an integrity check.
  const reader=response.body?.getReader();let text='',size=0;const decoder=new TextDecoder();
  if(reader){try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>MAX_RESPONSE_BYTES){await reader.cancel();throw new CloudError('Resposta do banco maior que o limite. A cópia local foi preservada.',503);}text+=decoder.decode(part.value,{stream:true});}text+=decoder.decode();}finally{reader.releaseLock();}}
  let data:unknown;try{data=JSON.parse(text);}catch{throw new CloudError('O banco retornou uma resposta inválida. Seus dados locais foram preservados.',response.ok?503:response.status);}
  const error=data as {message?:string;error?:{message?:string}}|null;
  if(!response.ok)throw new CloudError(error?.error?.message||error?.message||'Não foi possível consultar seu banco privado.',response.status);
  return data;
 }
 private async authorizedApi(capture:CloudCapture,url:string,method='GET',body?:string){
  this.assertCurrent(capture);
  try{const value=await this.api(url,method,body);this.assertCurrent(capture);return value;}
  catch(error){if(this.matches(capture)){if(error instanceof CloudError&&(error.status===401||error.status===403)){this.epoch++;this.clearMemory();}this.failure(error);}throw error;}
 }
 private async capability():Promise<CloudProtocol>{const value=await this.api('/api/capabilities') as {version?:number;financeApi?:string};if(value?.version!==1||!['legacy','v1'].includes(value.financeApi??''))throw new CloudError('O banco está indisponível. Preserve sua cópia local e tente sincronizar novamente.',503);return value.financeApi as CloudProtocol;}
 private async account(){const value=await this.api('/api/v1/account') as {accountId?:string;status?:string};if(typeof value?.accountId!=='string'||!UUID.test(value.accountId)||value.status!=='active')throw new CloudError('A conta está indisponível. Preserve sua cópia local.',503);return value.accountId;}
 /** Identity-only lifecycle check: the same owner never resets a draft, saving state or pending bytes. */
 probeIdentity():Promise<IdentityProbeResult>{
  if(!this.owner||!this.current)return Promise.resolve('unresolved');
  const capture=this.capture(),active=this.identityProbeFlight;
  if(active&&this.matches(active.capture)){
   active.queued=true;
   return active.promise;
  }
  const flight={capture,queued:false,promise:Promise.resolve<IdentityProbeResult>('unresolved')};
  this.identityProbeFlight=flight;
  flight.promise=(async()=>{
   let result:IdentityProbeResult;
   // One active read and one queued event. A further read requires a new caller during the previous read.
   do{flight.queued=false;result=await this.inspectIdentity(capture);}
   while(flight.queued&&this.matches(capture)&&(result==='same'||result==='indeterminate'));
   return result;
  })().finally(()=>{if(this.identityProbeFlight===flight)this.identityProbeFlight=null;});
  return flight.promise;
 }
 private async inspectIdentity(capture:CloudCapture):Promise<IdentityProbeResult>{
  try{
   const protocol=await this.capability();if(!this.matches(capture))return 'stale';
   if(protocol===capture.protocol){
    // Legacy has no separate identity route; validate the envelope without applying its finance data.
    const ownerId=protocol==='v1'?await this.account():validateSnapshot(await this.api(endpoint(protocol,'snapshot')),protocol).userId!;
    if(!this.matches(capture))return 'stale';
    if(ownerId===capture.ownerId)return 'same';
   }
   this.suspend();await this.refresh();return 'changed';
  }catch(error){
   if(!this.matches(capture))return 'stale';
   if(error instanceof CloudError&&(error.status===401||error.status===403)){
    this.epoch++;this.clearMemory();this.failure(error);return 'denied';
   }
   // An indeterminate transport is not authentication and must not replace an active operation's feedback.
   return 'indeterminate';
  }
 }
 /** Fresh authorization before online operations. It never selects a fallback. */
 async revalidate(capture=this.capture(),revision=false){
  try{const protocol=await this.capability();this.assertCurrent(capture,revision);if(protocol!==capture.protocol){this.suspend();throw new CloudError('O protocolo da conta mudou. Sincronize antes de continuar; a operação original foi preservada.',409);}
   const ownerId=protocol==='v1'?await this.account():(validateSnapshot(await this.api(endpoint(protocol,'snapshot')),protocol)).userId!;
   this.assertCurrent(capture,revision);if(ownerId!==capture.ownerId){this.suspend();throw new CloudError('A conta autenticada mudou. Sincronize antes de continuar.',409);}return capture;
  }catch(error){if(this.matches(capture)){if(error instanceof CloudError&&(error.status===401||error.status===403)){this.epoch++;this.clearMemory();}this.failure(error);}throw error;}
 }
 private remember(value:Snapshot,capture:CloudCapture){this.assertCurrent(capture);this.current=value;try{const raw=capture.protocol==='v1'?JSON.stringify({version:2,protocol:'v1',snapshot:value}):JSON.stringify(value);this.storage.setItem(key(capture.protocol,capture.ownerId),raw);this.storage.setItem(pointer(capture.protocol),capture.ownerId);this.cacheWarning='';}catch{this.cacheWarning='Este aparelho não conseguiu atualizar a cópia para uso offline.';}}
 private cached(protocol:CloudProtocol,ownerId:string){const raw=this.storage.getItem(key(protocol,ownerId));if(!raw)return null;const parsed=JSON.parse(raw);if(protocol==='v1'&&(parsed.version!==2||parsed.protocol!=='v1'))throw new Error('Formato da cópia inválido.');return validateSnapshot(protocol==='v1'?parsed.snapshot:parsed,protocol,ownerId);}
 private readPending(protocol:CloudProtocol,ownerId:string){
  this.pendingBody=null;const raw=this.storage.getItem(`${key(protocol,ownerId)}:pending`);if(!raw)return null;
  try{const stored=JSON.parse(raw);if(protocol==='v1'&&(stored.version!==2||stored.protocol!=='v1'||typeof stored.body!=='string'))throw new Error('Formato inválido.');const body=protocol==='v1'?stored.body:raw;const value=JSON.parse(body) as PendingOperation;
   if(!Number.isSafeInteger(value.baseRevision)||value.baseRevision<0||typeof value.mutationId!=='string'||!UUID.test(value.mutationId)||(protocol==='v1'?(value.expectedAccountId!==ownerId||value.expectedUserId!==undefined):(value.expectedUserId!==ownerId||value.expectedAccountId!==undefined)))throw new Error('A cópia pendente precisa de recuperação.');
   if(value.restoreRevision!==undefined){if(!Number.isSafeInteger(value.restoreRevision)||value.restoreRevision<1||value.snapshot!==undefined||value.reason!==undefined)throw new Error('Recuperação inválida.');}else{if(typeof value.reason!=='string')throw new Error('Motivo inválido.');validateState(value.snapshot);}
   // Validation must not normalize/reorder an existing operation, even on legacy replay.
   this.pendingBody=body;return value;
  }catch{this.damagedPending=raw;throw new Error('Não foi possível ler a operação pendente. O arquivo foi preservado. Baixe a cópia para recuperação em Dados e ajustes.');}
 }
 private failure(error:unknown){const e=error instanceof CloudError?error:new CloudError(error instanceof Error?error.message:'Falha na sincronização.',500);this.notify(e.status===401||e.status===403?'auth':e.status===409?'conflict':e.status===0?'offline':'error',e.message);}
 localCopies():LocalCopy[]{const copies=new Map<string,LocalCopy>();try{for(let i=0;i<this.storage.length;i++){const storageKey=this.storage.key(i);const match=storageKey&&/^folego-cloud-(v1|v2):(.+?)(:pending)?$/.exec(storageKey);if(!match)continue;const protocol=match[1]==='v2'?'v1':'legacy',ownerId=match[2],id=`${protocol}:${ownerId}`;if(protocol==='v1'&&!UUID.test(ownerId))continue;let revision:null|number=null;try{revision=this.cached(protocol,ownerId)?.revision??null;}catch{/* Keep pending-only/damaged copies exportable. */}copies.set(id,{id,protocol,ownerId,revision,hasPending:this.storage.getItem(`${key(protocol,ownerId)}:pending`)!==null});}}catch{/* Storage unavailable is not an authenticated identity. */}return [...copies.values()];}
 exportLocalCopy(id:string){const copy=this.localCopies().find(value=>value.id===id);if(!copy)throw new Error('Cópia local indisponível.');return JSON.stringify({protocol:copy.protocol,ownerId:copy.ownerId,cache:this.storage.getItem(key(copy.protocol,copy.ownerId)),pending:this.storage.getItem(`${key(copy.protocol,copy.ownerId)}:pending`)},null,2);}
 openLocalCopy(id:string){const copy=this.localCopies().find(value=>value.id===id);if(!copy)throw new Error('Escolha uma cópia local para recuperação.');const value=this.cached(copy.protocol,copy.ownerId);if(!value)throw new Error('Esta operação não possui uma versão local legível. Baixe o arquivo para recuperação.');this.epoch++;this.clearMemory();this.current=value;try{this.pending=this.readPending(copy.protocol,copy.ownerId);}catch{/* The raw damaged operation remains exportable. */}this.notify('offline',`Cópia local de ${copy.ownerId} · versão ${value.revision}. Não autenticada. Sincronize antes de enviar alterações.`);}
 // Leaving demo never authenticates a local pointer.
 resumeFromCache(){this.suspend();this.notify('offline','Sincronize com sua conta ou escolha uma cópia local em Dados e ajustes.');}
 async refresh(){
  const epoch=++this.epoch;this.clearMemory();this.notify('loading','Consultando sua conta e seu banco privado…');
  try{const protocol=await this.capability();if(epoch!==this.epoch)return;
   // Account resolution must finish before any v2 namespace read or write.
   const accountId=protocol==='v1'?await this.account():undefined;if(epoch!==this.epoch)return;
   const value=validateSnapshot(await this.api(endpoint(protocol,'snapshot')),protocol,accountId);if(epoch!==this.epoch)return;
   this.owner={protocol,ownerId:protocol==='v1'?value.accountId!:value.userId!};this.current=value;const capture=this.capture();this.pending=this.readPending(protocol,capture.ownerId);
   if(this.pending){try{this.current=this.cached(protocol,capture.ownerId)??value;}catch{this.current=value;}this.notify('conflict','Há um salvamento pendente neste aparelho. Tente sincronizar ou guarde a cópia pendente antes de carregar a nuvem.');return;}
   this.remember(value,capture);this.notify('ready',`Sincronizado · versão ${value.revision}`);
  }catch(error){if(epoch!==this.epoch)return;
   if(error instanceof CloudError&&(error.status===401||error.status===403))this.clearMemory();
   this.failure(error);
  }
 }
 private preservePending(capture:CloudCapture,operation:PendingOperation){this.assertCurrent(capture);const body=this.pendingBody??JSON.stringify(operation);const raw=capture.protocol==='v1'?JSON.stringify({version:2,protocol:'v1',body}):body;try{const existing=this.storage.getItem(`${key(capture.protocol,capture.ownerId)}:pending`);if(existing!==null&&existing!==raw)throw new Error('Outra operação foi preservada neste aparelho. Sincronize antes de continuar.');this.storage.setItem(`${key(capture.protocol,capture.ownerId)}:pending`,raw);}catch{throw new Error('Este aparelho não conseguiu preservar a tentativa de salvamento. Libere espaço ou permita o armazenamento e tente novamente.');}this.pending=operation;this.pendingBody=body;return body;}
 private async send(capture:CloudCapture,operation:PendingOperation,beforePending?:()=>void){
  // Imports finish every remote preflight before reserving recovery, then persist both local records synchronously.
  if(beforePending){await this.revalidate(capture,true);this.assertCurrent(capture,true);beforePending();}
  const body=this.preservePending(capture,operation),stored=this.storage.getItem(`${key(capture.protocol,capture.ownerId)}:pending`);this.notify('saving',operation.restoreRevision!==undefined?'Recuperando a versão escolhida…':'Salvando no seu banco privado…');
  try{if(!beforePending)await this.revalidate(capture);const value=validateSnapshot(await this.authorizedApi(capture,endpoint(capture.protocol,operation.restoreRevision!==undefined?'restore':'snapshot'),operation.restoreRevision!==undefined?'POST':'PUT',body),capture.protocol,capture.ownerId);this.assertCurrent(capture);if(this.storage.getItem(`${key(capture.protocol,capture.ownerId)}:pending`)!==stored)throw new CloudError('A operação local mudou durante o envio. Preserve as cópias e reconcilie antes de continuar.',409);this.storage.removeItem(`${key(capture.protocol,capture.ownerId)}:pending`);this.pending=null;this.pendingBody=null;this.remember(value,capture);this.notify('ready',`Salvo na nuvem · versão ${value.revision}`);
  }catch(error){if(this.matches(capture)){if(error instanceof CloudError&&(error.status===401||error.status===403)){this.epoch++;this.clearMemory();}this.failure(error);}throw error;}
 }
 async write(snapshot:State,reason='save',confirmation?:CloudCapture){await this.writeChecked(snapshot,reason,confirmation);}
 private async writeChecked(snapshot:State,reason:string,confirmation?:CloudCapture,beforePending?:()=>void){
  if(this.damagedPending)throw new Error('Recupere a operação pendente em Dados e ajustes antes de salvar.');if(this.status==='saving')throw new Error('Aguarde o salvamento em andamento.');const capture=this.capture();if(confirmation)this.assertCurrent(confirmation,true);
  const next=validateState(snapshot);if(this.pending&&(this.pending.restoreRevision!==undefined||JSON.stringify(this.pending.snapshot)!==JSON.stringify(next)))throw new Error('Existe uma operação pendente. Feche o formulário e tente sincronizá-la em Dados e ajustes antes de fazer outra alteração.');
  if(!this.ready&&!this.pending)throw new Error('Sincronize os registros antes de salvar.');
  if(confirmation){await this.revalidate(confirmation,true);const remote=validateSnapshot(await this.authorizedApi(capture,endpoint(capture.protocol,'snapshot')),capture.protocol,capture.ownerId);this.assertCurrent(confirmation,true);if(remote.revision!==confirmation.revision){this.current=remote;this.notify('conflict','A versão mudou. Confira seus registros e confirme novamente.');throw new Error('A versão mudou. Confirme novamente antes de importar.');}}
  const operation=this.pending??{baseRevision:capture.revision,mutationId:crypto.randomUUID(),...(capture.protocol==='v1'?{expectedAccountId:capture.ownerId}:{expectedUserId:capture.ownerId}),snapshot:next,reason};await this.send(capture,operation,beforePending);
 }
 /** Preparing/cancelling confirmation does not write storage or initiate a download. */
 prepareImport(snapshot:State,source:string,capture=this.capture()):ImportTicket {
  this.assertCurrent(capture,true);if(!this.ready)throw new Error('Sincronize antes de importar.');
  const incoming=JSON.stringify(validateState(snapshot)),destination={protocol:capture.protocol,ownerId:capture.ownerId,revision:capture.revision};
  const backup=JSON.stringify({source,destination,current:this.state,incoming:JSON.parse(incoming)}),slot=`folego-import-recovery-${capture.protocol}:${capture.ownerId}`;
  const existing=this.storage.getItem(slot),ticket=Object.freeze({capture:Object.freeze({...capture}),incoming,backup,slot,occupied:existing!==null&&existing!==backup});
  this.importTickets.add(ticket);return ticket;
 }
 private preserveRecovery(slot:string,raw:string){
  let existing:string|null;try{existing=this.storage.getItem(slot);}catch{throw new Error('Não foi possível consultar a recuperação local. Verifique o armazenamento antes de continuar.');}
  if(existing===raw)return;
  if(existing!==null)throw new Error('Já existe um backup diferente neste espaço de recuperação. Em Dados e ajustes, abra Gerenciar backups de recuperação, baixe e confira o arquivo salvo antes de remover essa cópia. Nenhum backup foi substituído.');
  try{this.storage.setItem(slot,raw);if(this.storage.getItem(slot)!==raw)throw new Error('Recuperação não confirmada.');}
  catch{throw new Error('Não foi possível preservar o backup de recuperação neste aparelho. Nenhuma alteração foi enviada. Em Gerenciar backups de recuperação, baixe e confira os arquivos antes de liberar espaço e tentar novamente.');}
 }
 async confirmImport(ticket:ImportTicket,reason='import'){
  if(!this.importTickets.has(ticket))throw new Error('Abra novamente a confirmação da importação.');
  this.assertCurrent(ticket.capture,true);if(!this.ready)throw new Error('Sincronize antes de importar.');
  // Reserve only after remote revision/identity checks; never infer failure safety from pending being absent.
  await this.writeChecked(JSON.parse(ticket.incoming),reason,ticket.capture,()=>this.preserveRecovery(ticket.slot,ticket.backup));
 }
 recoveryCopies():RecoveryCopy[]{const copies:RecoveryCopy[]=[];for(let i=0;i<this.storage.length;i++){const name=this.storage.key(i);if(name&&this.isRecoveryKey(name)){const raw=this.storage.getItem(name);if(raw!==null)copies.push({key:name,bytes:new TextEncoder().encode(raw).byteLength});}}return copies;}
 private isRecoveryKey(name:string){return name.startsWith('folego-import-recovery-')||name.startsWith('folego-cloud-recovery-');}
 exportRecovery(name:string){if(!this.isRecoveryKey(name))throw new Error('Escolha um backup de recuperação.');const raw=this.storage.getItem(name);if(raw===null)throw new Error('O backup de recuperação mudou ou já foi removido.');return raw;}
 /** The UI supplies bytes read back from the saved file, then asks for explicit removal. */
 removeRecovery(name:string,verifiedFile:string){const raw=this.exportRecovery(name);if(raw!==verifiedFile)throw new Error('O arquivo selecionado não corresponde ao backup preservado. A cópia local continua intacta.');this.storage.removeItem(name);}
 async retry(){if(this.status==='saving')throw new Error('Aguarde o salvamento em andamento.');if(this.pending){const capture=this.capture();await this.send(capture,this.pending);}await this.refresh();}
 async loadCloud(){const capture=this.capture();await this.revalidate(capture);const value=validateSnapshot(await this.authorizedApi(capture,endpoint(capture.protocol,'snapshot')),capture.protocol,capture.ownerId);this.assertCurrent(capture);const pendingKey=`${key(capture.protocol,capture.ownerId)}:pending`,raw=this.storage.getItem(pendingKey);if(raw)this.preserveRecovery(`folego-cloud-recovery-${capture.protocol}:${capture.ownerId}`,raw);this.storage.removeItem(pendingKey);this.pending=null;this.pendingBody=null;this.damagedPending=null;this.remember(value,capture);this.notify('ready',`Sincronizado · versão ${value.revision}`);}
 async history():Promise<HistoryEntry[]>{const capture=this.capture();await this.revalidate(capture);const data=await this.authorizedApi(capture,endpoint(capture.protocol,'history')) as {accountId?:string;userId?:string;history:HistoryEntry[]};await this.revalidate(capture);this.assertCurrent(capture);if(((capture.protocol==='v1'?data.accountId:data.userId)!==undefined&&(capture.protocol==='v1'?data.accountId:data.userId)!==capture.ownerId)||!Array.isArray(data.history))throw new Error('Histórico inválido ou de outra conta.');return data.history;}
 async restore(revision:number){if(this.damagedPending||(!this.ready&&!this.pending))throw new Error('Sincronize os registros antes de restaurar uma versão.');if(this.status==='saving')throw new Error('Aguarde o salvamento em andamento.');if(!Number.isSafeInteger(revision)||revision<1)throw new Error('Versão inválida.');if(this.pending&&(this.pending.restoreRevision===undefined||this.pending.restoreRevision!==revision))throw new Error('Existe outra operação pendente. Sincronize antes de restaurar.');const capture=this.capture(),operation=this.pending??{baseRevision:capture.revision,mutationId:crypto.randomUUID(),...(capture.protocol==='v1'?{expectedAccountId:capture.ownerId}:{expectedUserId:capture.ownerId}),restoreRevision:revision};await this.send(capture,operation);}
 /** Explicitly resolve an old unknown legacy result, using its exact original body. */
 async retryLegacyPending(id:string){const copy=this.localCopies().find(value=>value.id===id&&value.protocol==='legacy'&&value.hasPending);if(!copy)throw new Error('Operação legada indisponível.');const capture=this.capture();if(!this.ready)throw new Error('Sincronize a conta atual antes de reconciliar a operação antiga.');await this.revalidate(capture);const identity=validateSnapshot(await this.authorizedApi(capture,endpoint('legacy','snapshot')),'legacy',copy.ownerId);this.assertCurrent(capture);if(identity.userId!==copy.ownerId)throw new Error('Entre com a identidade original da operação.');const oldBody=this.pendingBody,oldDamaged=this.damagedPending;let operation:PendingOperation|null,body:string|null;try{operation=this.readPending('legacy',copy.ownerId);body=this.pendingBody;}finally{this.pendingBody=oldBody;this.damagedPending=oldDamaged;}if(!operation||!body)throw new Error('Operação antiga indisponível.');const value=validateSnapshot(await this.authorizedApi(capture,endpoint('legacy',operation.restoreRevision!==undefined?'restore':'snapshot'),operation.restoreRevision!==undefined?'POST':'PUT',body),'legacy',copy.ownerId);this.assertCurrent(capture);if(value.userId!==copy.ownerId)throw new Error('A identidade original mudou. A operação foi preservada.');if(this.storage.getItem(`${key('legacy',copy.ownerId)}:pending`)!==body)throw new CloudError('A operação antiga mudou no aparelho. Preserve as cópias antes de reconciliar.',409);this.storage.removeItem(`${key('legacy',copy.ownerId)}:pending`);await this.refresh();}
}
