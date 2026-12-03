from __future__ import annotations
import ctypes, hashlib, json, os, re, stat, subprocess, sys, tempfile
from pathlib import Path
SELF=Path(__file__).absolute(); BASE=SELF.parent.parent; PLAN=BASE/'mutex-recovery-plan-03.json'; INSPECTION=BASE/'dev/mutex-inspection-H6C-C0-01-v3/inventory.json'; INSPECTION_TERMINAL=BASE/'dev/mutex-inspection-H6C-C0-01-v3/terminal.json'; OP=BASE/'dev/mutex-recovery-H6C-C0-01-v3'
PLAN_REVIEWS=('mutex-recovery-plan-review-architect-03.json','mutex-recovery-plan-review-qa-03.json','mutex-recovery-plan-review-data-03.json'); INVENTORY_REVIEWS=('mutex-recovery-inventory-review-architect-03.json','mutex-recovery-inventory-review-qa-03.json','mutex-recovery-inventory-review-data-03.json')
def require(c,code='MUTEX_RECOVERY_BLOCKED'):
 if not c: raise RuntimeError(code)
def digest(v): return hashlib.sha256(v).hexdigest()
def read_bytes_regular(path):
 s=os.lstat(path); require(stat.S_ISREG(s.st_mode) and not stat.S_ISLNK(s.st_mode)); return Path(path).read_bytes(),s
def read_json_regular(path):
 data,s=read_bytes_regular(path); return data,json.loads(data),s
def sync_dir(path):
 fd=os.open(path,os.O_RDONLY)
 try: os.fsync(fd)
 finally: os.close(fd)
def persist(path,value):
 raw=(json.dumps(value,indent=2,ensure_ascii=False)+'\n').encode(); fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
 with os.fdopen(fd,'wb') as file: file.write(raw); file.flush(); os.fsync(file.fileno())
 sync_dir(Path(path).parent); return digest(raw)
def absent(path):
 try: os.lstat(path); return False
 except FileNotFoundError: return True
def ident(data,s): return {'sha256':digest(data),'dev':s.st_dev,'ino':s.st_ino,'size':s.st_size,'mode':stat.S_IMODE(s.st_mode)}
def exact(value,expected): return value==expected
def process_matches(owners):
 with tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as err:
  proc=subprocess.Popen(['/bin/ps','-axo','pid=,ppid=,pgid=,lstart=,state='],stdout=out,stderr=err,env={'PATH':'/usr/bin:/bin','LC_ALL':'C'})
  try: code=proc.wait(timeout=5)
  except subprocess.TimeoutExpired: proc.kill(); proc.wait(); raise RuntimeError('MUTEX_PS_TIMEOUT')
  out_size=out.tell(); err_size=err.tell(); require(code==0 and out_size<=1048576 and err_size==0); out.seek(0); text=out.read().decode('utf8')
 pids={v['pid'] for v in owners}; pgids={v['pgid'] for v in owners}; matches=[]; lines=[x for x in text.splitlines() if x.strip()]; require(len(lines)<=100000); pattern=re.compile(r'^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.{24})\s+(\S+)\s*$')
 for line in lines:
  m=pattern.match(line); require(m is not None); row={'pid':int(m[1]),'ppid':int(m[2]),'pgid':int(m[3]),'birth':m[4],'state':m[5]}
  if row['pid'] in pids or row['pgid'] in pgids: matches.append(row)
 return matches
def swap(left,right):
 libc=ctypes.CDLL(None,use_errno=True); fn=libc.renameatx_np; fn.argtypes=(ctypes.c_int,ctypes.c_char_p,ctypes.c_int,ctypes.c_char_p,ctypes.c_uint); fn.restype=ctypes.c_int
 if fn(-2,os.fsencode(left),-2,os.fsencode(right),2)!=0: raise OSError(ctypes.get_errno(),'RENAME_SWAP_FAILED')
def main(auth_path):
 self_bytes,_=read_bytes_regular(SELF); auth_bytes,gate,_=read_json_regular(Path(auth_path).absolute()); plan_bytes,plan,_=read_json_regular(PLAN); inventory_bytes,inventory,_=read_json_regular(INSPECTION); _,inspection_terminal,_=read_json_regular(INSPECTION_TERMINAL); plan_sha=digest(plan_bytes); inventory_sha=digest(inventory_bytes)
 require(gate.get('scope')=='MUTEX_RECOVERY_ONLY' and gate.get('verdict')=='APPROVED' and gate.get('rootAuthorized') is True and gate.get('maxInvocations')==1 and gate.get('maxMutexMutations')==2 and gate.get('runtimeAuthorized') is False and gate.get('mutexMutationAuthorized') is True)
 require(gate.get('planSha256')==plan_sha and gate.get('inventorySha256')==inventory_sha and inventory.get('eligibleForIndependentReview') is True and inventory.get('planSha256')==plan_sha and inspection_terminal.get('status')=='PASS')
 require(gate.get('toolSha256')==digest(self_bytes)==plan['tools']['application']['sha256']); expected=set(PLAN_REVIEWS+INVENTORY_REVIEWS); require(set(gate.get('reviewHashes',{}))==expected)
 for rel in expected:
  rb,rv,_=read_json_regular(BASE/rel); require(digest(rb)==gate['reviewHashes'][rel] and rv.get('verdict')=='APPROVED' and rv.get('planSha256')==plan_sha)
  if rel in INVENTORY_REVIEWS: require(rv.get('inventorySha256')==inventory_sha)
 require(absent(OP)); os.mkdir(OP,0o700); sync_dir(OP.parent); persist(OP/'claim.json',{'schemaVersion':1,'attemptId':'H6C-MUTEX-RECOVERY-03','authorizationSha256':digest(auth_bytes),'planSha256':plan_sha,'inventorySha256':inventory_sha,'toolSha256':digest(self_bytes),'maxMutexMutations':2})
 active=BASE/plan['mutex']['path']; archive_dir=BASE/'dev/mutex-history'; archive=archive_dir/plan['archiveName']; expected_mutex={'sha256':plan['mutex']['sha256'],'dev':plan['mutex']['dev'],'ino':plan['mutex']['ino'],'size':plan['mutex']['size'],'mode':0o600}
 try:
  try: os.mkdir(archive_dir,0o700); sync_dir(archive_dir.parent)
  except FileExistsError:
   s=os.lstat(archive_dir); require(stat.S_ISDIR(s.st_mode) and not stat.S_ISLNK(s.st_mode))
  require(absent(archive)); mb,_,ms=read_json_regular(active); require(exact(ident(mb,ms),expected_mutex))
  for rel,expected_hash in plan['preservedEvidence'].items(): require(digest(read_bytes_regular(BASE/rel)[0])==expected_hash)
  require(process_matches(plan['owners'])==[] and absent(Path(plan['parentPath'])))
  sentinel={'state':'BLOCKED','phase':'C0','attemptId':'H6C-MUTEX-RECOVERY-03','reason':'MUTEX_RECOVERY_IN_PROGRESS'}; sentinel_sha=persist(archive,sentinel); sb,_,ss=read_json_regular(archive); expected_sentinel=ident(sb,ss); require(expected_sentinel['sha256']==sentinel_sha)
  persist(OP/'prepared.json',{'status':'BLOCKED_UNTIL_ACCEPTANCE_PASS','activeExpected':expected_mutex,'archiveSentinel':expected_sentinel,'historicalAttemptStatus':'RED_CONSUMED_UNCHANGED'})
  cb,_,cs=read_json_regular(active); require(exact(ident(cb,cs),expected_mutex)); require(process_matches(plan['owners'])==[] and absent(Path(plan['parentPath'])))
  swap(active,archive); sync_dir(active.parent); sync_dir(archive_dir)
  ab,_,ars=read_json_regular(archive); xb,xv,xs=read_json_regular(active); archive_identity=ident(ab,ars); active_identity=ident(xb,xs)
  require(exact(archive_identity,expected_mutex) and exact(active_identity,expected_sentinel) and xv.get('reason')=='MUTEX_RECOVERY_IN_PROGRESS')
  persist(OP/'swapped.json',{'status':'BLOCKED_SENTINEL_ACTIVE','archive':archive_identity,'activeSentinel':active_identity})
  require(process_matches(plan['owners'])==[] and absent(Path(plan['parentPath'])))
  persist(OP/'ready.json',{'status':'READY_TO_REMOVE_ACTIVE_SENTINEL','ifAcceptanceMissing':'RECOVERY_UNKNOWN_BLOCKED','archive':archive_identity,'activeSentinel':active_identity})
  # No I/O or await between this full identity check and unlink under the exclusive maintenance admission.
  fb,_,fs=read_json_regular(active); gb,_,gs=read_json_regular(archive); require(exact(ident(fb,fs),expected_sentinel) and exact(ident(gb,gs),expected_mutex)); os.unlink(active); sync_dir(active.parent); require(absent(active))
  persist(OP/'result.json',{'schemaVersion':1,'status':'COMMITTED_PENDING_ACCEPTANCE','attemptId':'H6C-MUTEX-RECOVERY-03','authorizationSha256':digest(auth_bytes),'planSha256':plan_sha,'inventorySha256':inventory_sha,'activePathAbsent':True,'archivePath':'dev/mutex-history/'+plan['archiveName'],'archive':expected_mutex,'currentOwnerMatches':[],'parentAbsent':True,'historicalAttemptStatus':'RED_CONSUMED_UNCHANGED','mutexMutations':2,'runtimeInvocations':0})
  persist(OP/'terminal.json',{'status':'PASS','resultPresent':True,'activePresent':False,'archivePresent':True,'historicalAttemptStatus':'RED_CONSUMED_UNCHANGED'})
  rb,rv,_=read_json_regular(OP/'result.json'); tb,tv,_=read_json_regular(OP/'terminal.json'); require(rv.get('status')=='COMMITTED_PENDING_ACCEPTANCE' and tv.get('status')=='PASS' and absent(active) and exact(ident(*read_bytes_regular(archive)),expected_mutex))
  persist(OP/'acceptance.json',{'status':'PASS','resultSha256':digest(rb),'terminalSha256':digest(tb),'activePathAbsent':True,'archive':expected_mutex,'futureGateMustRequireThisFile':True})
 except Exception:
  if absent(OP/'failure.json'):
   try: persist(OP/'failure.json',{'status':'RED_OR_UNKNOWN','acceptancePresent':not absent(OP/'acceptance.json'),'resultPresent':not absent(OP/'result.json'),'terminalPresent':not absent(OP/'terminal.json'),'activePresent':not absent(active),'archivePresent':not absent(archive),'historicalAttemptStatus':'RED_CONSUMED_UNCHANGED'})
   except Exception: pass
  raise
if __name__=='__main__':
 try: require(len(sys.argv)==3 and sys.argv[1]=='--authorization'); main(sys.argv[2])
 except Exception: print('MUTEX_RECOVERY_BLOCKED',file=sys.stderr); raise SystemExit(1)
