from __future__ import annotations
import ctypes, hashlib, json, os, re, stat, subprocess, sys
from pathlib import Path

SELF=Path(__file__).absolute(); BASE=SELF.parent.parent; PLAN=BASE/'mutex-recovery-plan-02.json'; INSPECTION=BASE/'dev/mutex-inspection-H6C-C0-01-v2/inventory.json'; OP=BASE/'dev/mutex-recovery-H6C-C0-01-v2'
PLAN_REVIEWS=('mutex-recovery-plan-review-architect-02.json','mutex-recovery-plan-review-qa-02.json','mutex-recovery-plan-review-data-02.json')
INVENTORY_REVIEWS=('mutex-recovery-inventory-review-architect-02.json','mutex-recovery-inventory-review-qa-02.json','mutex-recovery-inventory-review-data-02.json')
def require(condition,code='MUTEX_RECOVERY_BLOCKED'):
 if not condition: raise RuntimeError(code)
def digest_bytes(value): return hashlib.sha256(value).hexdigest()
def read_regular(path:Path):
 s=os.lstat(path); require(stat.S_ISREG(s.st_mode) and not stat.S_ISLNK(s.st_mode)); data=path.read_bytes(); return data,json.loads(data),s
def sync_dir(path:Path):
 fd=os.open(path,os.O_RDONLY)
 try: os.fsync(fd)
 finally: os.close(fd)
def persist(path:Path,value):
 raw=(json.dumps(value,indent=2,ensure_ascii=False)+'\n').encode(); fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
 try: os.write(fd,raw); os.fsync(fd)
 finally: os.close(fd)
 sync_dir(path.parent); return digest_bytes(raw)
def is_absent(path:Path):
 try: os.lstat(path); return False
 except FileNotFoundError: return True
def process_matches(owners):
 result=subprocess.run(['/bin/ps','-axo','pid=,ppid=,pgid=,lstart=,state='],capture_output=True,text=True,env={'PATH':'/usr/bin:/bin','LC_ALL':'C'},timeout=5,check=False)
 require(result.returncode==0 and not result.stderr and len(result.stdout.encode())<=1048576)
 pids={v['pid'] for v in owners}; pgids={v['pgid'] for v in owners}; matches=[]; lines=[line for line in result.stdout.splitlines() if line.strip()]; require(len(lines)<=100000)
 pattern=re.compile(r'^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.{24})\s+(\S+)\s*$')
 for line in lines:
  m=pattern.match(line); require(m is not None); row={'pid':int(m[1]),'ppid':int(m[2]),'pgid':int(m[3]),'birth':m[4],'state':m[5]}
  if row['pid'] in pids or row['pgid'] in pgids: matches.append(row)
 return matches
def swap(left:Path,right:Path):
 libc=ctypes.CDLL(None,use_errno=True); function=libc.renameatx_np; function.argtypes=(ctypes.c_int,ctypes.c_char_p,ctypes.c_int,ctypes.c_char_p,ctypes.c_uint); function.restype=ctypes.c_int
 rc=function(-2,os.fsencode(left),-2,os.fsencode(right),2)
 if rc!=0: raise OSError(ctypes.get_errno(),'renameatx_np RENAME_SWAP failed')
def main(auth_path):
 self_bytes,_,_=read_regular(SELF); auth_bytes,gate,_=read_regular(Path(auth_path).absolute()); plan_bytes,plan,_=read_regular(PLAN); inventory_bytes,inventory,_=read_regular(INSPECTION); plan_sha=digest_bytes(plan_bytes); inventory_sha=digest_bytes(inventory_bytes)
 require(gate.get('scope')=='MUTEX_RECOVERY_ONLY' and gate.get('verdict')=='APPROVED' and gate.get('rootAuthorized') is True and gate.get('maxInvocations')==1 and gate.get('maxMutexMutations')==2 and gate.get('runtimeAuthorized') is False and gate.get('mutexMutationAuthorized') is True)
 require(gate.get('planSha256')==plan_sha and gate.get('inventorySha256')==inventory_sha and inventory.get('eligibleForIndependentReview') is True and inventory.get('planSha256')==plan_sha)
 require(gate.get('toolSha256')==digest_bytes(self_bytes)==plan['tools']['application']['sha256'])
 expected=set(PLAN_REVIEWS+INVENTORY_REVIEWS); require(set(gate.get('reviewHashes',{}))==expected)
 for relative in expected:
  review_bytes,review,_=read_regular(BASE/relative); require(digest_bytes(review_bytes)==gate['reviewHashes'][relative] and review.get('verdict')=='APPROVED' and review.get('planSha256')==plan_sha)
  if relative in INVENTORY_REVIEWS: require(review.get('inventorySha256')==inventory_sha)
 require(is_absent(OP)); os.mkdir(OP,0o700); sync_dir(OP.parent)
 persist(OP/'claim.json',{'schemaVersion':1,'scope':'MUTEX_RECOVERY_ONLY','authorizationSha256':digest_bytes(auth_bytes),'planSha256':plan_sha,'inventorySha256':inventory_sha,'toolSha256':digest_bytes(self_bytes),'attemptId':'H6C-MUTEX-RECOVERY-02','maxMutexMutations':2})
 active=BASE/plan['mutex']['path']; archive_dir=BASE/'dev/mutex-history'; archive=archive_dir/plan['archiveName']
 try:
  try: os.mkdir(archive_dir,0o700); sync_dir(archive_dir.parent)
  except FileExistsError:
   s=os.lstat(archive_dir); require(stat.S_ISDIR(s.st_mode) and not stat.S_ISLNK(s.st_mode))
  require(is_absent(archive))
  mutex_bytes,_,before=read_regular(active); require(digest_bytes(mutex_bytes)==plan['mutex']['sha256'] and before.st_dev==plan['mutex']['dev'] and before.st_ino==plan['mutex']['ino'] and before.st_size==plan['mutex']['size'] and stat.S_IMODE(before.st_mode)==0o600)
  for relative,expected_hash in plan['preservedEvidence'].items(): require(digest_bytes(read_regular(BASE/relative)[0])==expected_hash)
  require(process_matches(plan['owners'])==[] and is_absent(Path(plan['parentPath'])))
  sentinel={'state':'BLOCKED','phase':'C0','attemptId':'H6C-MUTEX-RECOVERY-02','reason':'MUTEX_RECOVERY_IN_PROGRESS'}; sentinel_sha=persist(archive,sentinel); sentinel_stat=os.lstat(archive)
  persist(OP/'prepared.json',{'status':'BLOCKED_UNTIL_RESULT_PASS','activeExpected':plan['mutex'],'archiveSentinel':{'sha256':sentinel_sha,'dev':sentinel_stat.st_dev,'ino':sentinel_stat.st_ino},'historicalAttemptStatus':'RED_CONSUMED_UNCHANGED'})
  # Last pre-commit checks; RENAME_SWAP keeps a BLOCKED sentinel at the active path atomically.
  current_bytes,_,current=read_regular(active); require(digest_bytes(current_bytes)==plan['mutex']['sha256'] and current.st_dev==before.st_dev and current.st_ino==before.st_ino)
  require(process_matches(plan['owners'])==[] and is_absent(Path(plan['parentPath'])))
  swap(active,archive); sync_dir(active.parent); sync_dir(archive_dir)
  archived_bytes,_,archived=read_regular(archive); active_bytes,active_value,active_stat=read_regular(active)
  valid=digest_bytes(archived_bytes)==plan['mutex']['sha256'] and archived.st_dev==before.st_dev and archived.st_ino==before.st_ino and digest_bytes(active_bytes)==sentinel_sha and active_stat.st_dev==sentinel_stat.st_dev and active_stat.st_ino==sentinel_stat.st_ino and active_value.get('reason')=='MUTEX_RECOVERY_IN_PROGRESS'
  if not valid:
   # Restore the pre-swap names only while both swap participants are still identifiable.
   if digest_bytes(active_bytes)==sentinel_sha and active_stat.st_ino==sentinel_stat.st_ino: swap(active,archive); sync_dir(active.parent); sync_dir(archive_dir)
   raise RuntimeError('MUTEX_RECOVERY_SWAP_IDENTITY')
  persist(OP/'swapped.json',{'status':'BLOCKED_SENTINEL_ACTIVE','archive':{'sha256':digest_bytes(archived_bytes),'dev':archived.st_dev,'ino':archived.st_ino},'activeSentinel':{'sha256':digest_bytes(active_bytes),'dev':active_stat.st_dev,'ino':active_stat.st_ino}})
  require(process_matches(plan['owners'])==[] and is_absent(Path(plan['parentPath'])))
  final_active_bytes,_,final_active=read_regular(active); final_archive_bytes,_,final_archive=read_regular(archive)
  require(digest_bytes(final_active_bytes)==sentinel_sha and final_active.st_ino==sentinel_stat.st_ino and digest_bytes(final_archive_bytes)==plan['mutex']['sha256'] and final_archive.st_ino==before.st_ino)
  persist(OP/'ready.json',{'status':'READY_TO_REMOVE_ACTIVE_SENTINEL','ifResultMissing':'RECOVERY_UNKNOWN_BLOCKED','archiveSha256':digest_bytes(final_archive_bytes),'archiveInode':final_archive.st_ino})
  os.unlink(active); sync_dir(active.parent); require(is_absent(active))
  persist(OP/'result.json',{'schemaVersion':1,'status':'PASS','attemptId':'H6C-MUTEX-RECOVERY-02','authorizationSha256':digest_bytes(auth_bytes),'planSha256':plan_sha,'inventorySha256':inventory_sha,'activePathAbsent':True,'archivePath':'dev/mutex-history/'+plan['archiveName'],'archive':{'sha256':digest_bytes(final_archive_bytes),'dev':final_archive.st_dev,'ino':final_archive.st_ino,'size':final_archive.st_size,'mode':stat.S_IMODE(final_archive.st_mode)},'currentOwnerMatches':[],'parentAbsent':True,'historicalAttemptStatus':'RED_CONSUMED_UNCHANGED','mutexMutations':2,'runtimeInvocations':0})
 except Exception:
  if is_absent(OP/'terminal.json'):
   try: persist(OP/'terminal.json',{'status':'RED_OR_UNKNOWN','resultPresent':not is_absent(OP/'result.json'),'activePresent':not is_absent(active),'archivePresent':not is_absent(archive),'historicalAttemptStatus':'RED_CONSUMED_UNCHANGED'})
   except Exception: pass
  raise
 persist(OP/'terminal.json',{'status':'PASS','resultPresent':True,'activePresent':False,'archivePresent':True,'historicalAttemptStatus':'RED_CONSUMED_UNCHANGED'})
if __name__=='__main__':
 try:
  require(len(sys.argv)==3 and sys.argv[1]=='--authorization'); main(sys.argv[2])
 except Exception:
  print('MUTEX_RECOVERY_BLOCKED',file=sys.stderr); raise SystemExit(1)
