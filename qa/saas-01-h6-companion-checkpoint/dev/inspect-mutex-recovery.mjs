import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {open,readFile,lstat} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';

const BASE=fileURLToPath(new URL('../',import.meta.url));
const sha=value=>createHash('sha256').update(value).digest('hex');
async function persist(path,value){const h=await open(path,'wx',0o600);try{await h.writeFile(JSON.stringify(value,null,2)+'\n');await h.sync();}finally{await h.close();}}
async function readJson(path){const s=await lstat(path);assert.equal(s.isFile(),true);assert.equal(s.isSymbolicLink(),false);const bytes=await readFile(path);return {bytes,value:JSON.parse(bytes)};}
async function absent(path){try{await lstat(path);return false;}catch(error){if(error?.code==='ENOENT')return true;throw error;}}
function inventory(){const result=spawnSync('/bin/ps',['-axo','pid=,ppid=,pgid=,lstart=,state='],{encoding:'utf8',env:{PATH:'/usr/bin:/bin'}});assert.equal(result.status,0);assert.equal(result.signal,null);assert.equal(result.stderr,'');const rows=[];for(const line of result.stdout.split('\n')){if(!line.trim())continue;const match=line.match(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.{24})\s+(\S+)\s*$/);assert.ok(match);rows.push({pid:Number(match[1]),ppid:Number(match[2]),pgid:Number(match[3]),birth:match[4],state:match[5]});}return rows;}
export async function inspect(authorizationPath){
 const auth=await readJson(resolve(authorizationPath)),g=auth.value;assert.equal(g.scope,'MUTEX_INSPECTION_ONLY');assert.equal(g.verdict,'APPROVED');assert.equal(g.rootAuthorized,true);assert.equal(g.maxInvocations,1);assert.equal(g.runtimeAuthorized,false);assert.equal(g.mutexMutationAuthorized,false);
 const planPath=join(BASE,'mutex-recovery-plan-01.json'),plan=await readJson(planPath);assert.equal(sha(plan.bytes),g.planSha256);assert.equal(plan.value.verdict,'APPROVED_FOR_INDEPENDENT_REVIEW');
 const mutexPath=join(BASE,'dev/global-mutex.json'),mutex=await readJson(mutexPath),stat=await lstat(mutexPath);assert.equal(sha(mutex.bytes),plan.value.mutex.sha256);assert.equal(stat.dev,plan.value.mutex.dev);assert.equal(stat.ino,plan.value.mutex.ino);assert.equal(stat.size,plan.value.mutex.size);assert.equal(stat.mode&0o777,0o600);
 for(const [relative,expected] of Object.entries(plan.value.preservedEvidence)){const bytes=await readFile(join(BASE,relative));assert.equal(sha(bytes),expected);}
 const rows=inventory(),targetPids=new Set(plan.value.owners.map(value=>value.pid)),targetPgids=new Set(plan.value.owners.map(value=>value.pgid));const matches=rows.filter(row=>targetPids.has(row.pid)||targetPgids.has(row.pgid));
 const parentAbsent=await absent(plan.value.parentPath),eligible=matches.length===0&&parentAbsent;
 const out={schemaVersion:1,scope:'MUTEX_RECOVERY_INSPECTION',planSha256:g.planSha256,authorizationSha256:sha(auth.bytes),capturedAt:new Date().toISOString(),processSource:'/bin/ps -axo pid,ppid,pgid,lstart,state',targetOwners:plan.value.owners,matches,parentPath:plan.value.parentPath,parentAbsent,mutex:{sha256:sha(mutex.bytes),dev:stat.dev,ino:stat.ino,size:stat.size,mode:stat.mode&0o777},eligibleForIndependentReview:eligible,mutationPerformed:false,runtimeInvocations:0};
 await persist(join(BASE,'mutex-recovery-inventory-01.json'),out);if(!eligible)throw new Error('MUTEX_RECOVERY_INSPECTION_BLOCKED');return out;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){const args=process.argv.slice(2);if(args.length!==2||args[0]!=='--authorization'){process.stderr.write('MUTEX_INSPECTION_AUTHORIZATION_REQUIRED\n');process.exitCode=1;}else inspect(args[1]).catch(()=>{process.stderr.write('MUTEX_INSPECTION_BLOCKED\n');process.exitCode=1;});}
