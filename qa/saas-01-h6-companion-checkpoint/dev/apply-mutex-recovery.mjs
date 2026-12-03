import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {open,readFile,lstat,mkdir,rename} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';

const BASE=fileURLToPath(new URL('../',import.meta.url));
const sha=value=>createHash('sha256').update(value).digest('hex');
async function persist(path,value){const h=await open(path,'wx',0o600);try{await h.writeFile(JSON.stringify(value,null,2)+'\n');await h.sync();}finally{await h.close();}}
async function readJson(path){const s=await lstat(path);assert.equal(s.isFile(),true);assert.equal(s.isSymbolicLink(),false);const bytes=await readFile(path);return {bytes,value:JSON.parse(bytes)};}
async function absent(path){try{await lstat(path);return false;}catch(error){if(error?.code==='ENOENT')return true;throw error;}}
function matchingOwners(owners){const result=spawnSync('/bin/ps',['-axo','pid=,ppid=,pgid=,lstart=,state='],{encoding:'utf8',env:{PATH:'/usr/bin:/bin'}});assert.equal(result.status,0);assert.equal(result.signal,null);assert.equal(result.stderr,'');const pids=new Set(owners.map(v=>v.pid)),pgids=new Set(owners.map(v=>v.pgid)),matches=[];for(const line of result.stdout.split('\n')){if(!line.trim())continue;const m=line.match(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.{24})\s+(\S+)\s*$/);assert.ok(m);const row={pid:Number(m[1]),ppid:Number(m[2]),pgid:Number(m[3]),birth:m[4],state:m[5]};if(pids.has(row.pid)||pgids.has(row.pgid))matches.push(row);}return matches;}
async function syncDir(path){const h=await open(path,'r');try{await h.sync();}finally{await h.close();}}
export async function apply(authorizationPath){
 const auth=await readJson(resolve(authorizationPath)),g=auth.value;assert.equal(g.scope,'MUTEX_RECOVERY_ONLY');assert.equal(g.verdict,'APPROVED');assert.equal(g.rootAuthorized,true);assert.equal(g.maxInvocations,1);assert.equal(g.maxMutexMutations,1);assert.equal(g.runtimeAuthorized,false);assert.equal(g.mutexMutationAuthorized,true);
 const plan=await readJson(join(BASE,'mutex-recovery-plan-01.json')),inventory=await readJson(join(BASE,'mutex-recovery-inventory-01.json'));assert.equal(sha(plan.bytes),g.planSha256);assert.equal(sha(inventory.bytes),g.inventorySha256);assert.equal(inventory.value.eligibleForIndependentReview,true);for(const [path,expected] of Object.entries(g.reviewHashes))assert.equal(sha(await readFile(join(BASE,path))),expected);
 const active=join(BASE,'dev/global-mutex.json'),archiveDir=join(BASE,'dev/mutex-history'),archive=join(archiveDir,plan.value.archiveName),mutex=await readJson(active),before=await lstat(active);assert.equal(sha(mutex.bytes),plan.value.mutex.sha256);assert.deepEqual({dev:before.dev,ino:before.ino,size:before.size,mode:before.mode&0o777},{dev:plan.value.mutex.dev,ino:plan.value.mutex.ino,size:plan.value.mutex.size,mode:0o600});assert.equal(await absent(archive),true);
 for(const [relative,expected] of Object.entries(plan.value.preservedEvidence))assert.equal(sha(await readFile(join(BASE,relative))),expected);
 const matches=matchingOwners(plan.value.owners);assert.deepEqual(matches,[]);assert.equal(await absent(plan.value.parentPath),true);
 await persist(join(BASE,'dev/mutex-recovery-claim-01.json'),{authorizationSha256:sha(auth.bytes),planSha256:g.planSha256,inventorySha256:g.inventorySha256,attemptId:'H6C-MUTEX-RECOVERY-01',maxMutexMutations:1});
 try{await mkdir(archiveDir,{mode:0o700});}catch(error){if(error?.code!=='EEXIST')throw error;const s=await lstat(archiveDir);assert.equal(s.isDirectory(),true);assert.equal(s.isSymbolicLink(),false);}
 await rename(active,archive);await syncDir(archiveDir);await syncDir(join(BASE,'dev'));
 const after=await lstat(archive),archived=await readFile(archive);assert.equal(await absent(active),true);assert.equal(sha(archived),plan.value.mutex.sha256);assert.deepEqual({dev:after.dev,ino:after.ino,size:after.size,mode:after.mode&0o777},{dev:before.dev,ino:before.ino,size:before.size,mode:0o600});
 const out={schemaVersion:1,status:'PASS',attemptId:'H6C-MUTEX-RECOVERY-01',authorizationSha256:sha(auth.bytes),planSha256:g.planSha256,inventorySha256:g.inventorySha256,activePathAbsent:true,archivePath:'dev/mutex-history/'+plan.value.archiveName,archive:{sha256:sha(archived),dev:after.dev,ino:after.ino,size:after.size,mode:after.mode&0o777},currentOwnerMatches:matches,parentAbsent:true,historicalAttemptStatus:'RED_CONSUMED_UNCHANGED',mutexMutations:1,runtimeInvocations:0};
 await persist(join(BASE,'mutex-recovery-result-01.json'),out);return out;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){const args=process.argv.slice(2);if(args.length!==2||args[0]!=='--authorization'){process.stderr.write('MUTEX_RECOVERY_AUTHORIZATION_REQUIRED\n');process.exitCode=1;}else apply(args[1]).catch(()=>{process.stderr.write('MUTEX_RECOVERY_BLOCKED\n');process.exitCode=1;});}
