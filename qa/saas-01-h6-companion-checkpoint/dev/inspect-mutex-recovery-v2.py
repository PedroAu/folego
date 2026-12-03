from __future__ import annotations
import hashlib, json, os, re, stat, subprocess, sys
from pathlib import Path

SELF=Path(__file__).absolute(); BASE=SELF.parent.parent
PLAN=BASE/'mutex-recovery-plan-02.json'; OP=BASE/'dev/mutex-inspection-H6C-C0-01-v2'
REVIEW_PATHS=(
 'mutex-recovery-plan-review-architect-02.json',
 'mutex-recovery-plan-review-qa-02.json',
 'mutex-recovery-plan-review-data-02.json',
)
def require(condition,code='MUTEX_INSPECTION_BLOCKED'):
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
 pids={v['pid'] for v in owners}; pgids={v['pgid'] for v in owners}; rows=[]
 pattern=re.compile(r'^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.{24})\s+(\S+)\s*$')
 lines=[line for line in result.stdout.splitlines() if line.strip()]; require(len(lines)<=100000)
 for line in lines:
  match=pattern.match(line); require(match is not None)
  row={'pid':int(match[1]),'ppid':int(match[2]),'pgid':int(match[3]),'birth':match[4],'state':match[5]}
  if row['pid'] in pids or row['pgid'] in pgids: rows.append(row)
 return rows
def main(auth_path):
 self_bytes,_,self_stat=read_regular(SELF); require(not SELF.is_symlink())
 auth_bytes,gate,_=read_regular(Path(auth_path).absolute()); plan_bytes,plan,_=read_regular(PLAN)
 plan_sha=digest_bytes(plan_bytes); require(gate.get('scope')=='MUTEX_INSPECTION_ONLY' and gate.get('verdict')=='APPROVED' and gate.get('rootAuthorized') is True and gate.get('maxInvocations')==1 and gate.get('runtimeAuthorized') is False and gate.get('mutexMutationAuthorized') is False)
 require(gate.get('planSha256')==plan_sha and gate.get('toolSha256')==digest_bytes(self_bytes)==plan['tools']['inspection']['sha256'])
 require(set(gate.get('reviewHashes',{}))==set(REVIEW_PATHS))
 for relative in REVIEW_PATHS:
  review_bytes,review,_=read_regular(BASE/relative); require(digest_bytes(review_bytes)==gate['reviewHashes'][relative] and review.get('verdict')=='APPROVED' and review.get('planSha256')==plan_sha)
 require(is_absent(OP)); os.mkdir(OP,0o700); sync_dir(OP.parent)
 persist(OP/'claim.json',{'schemaVersion':1,'scope':'MUTEX_INSPECTION_ONLY','authorizationSha256':digest_bytes(auth_bytes),'planSha256':plan_sha,'toolSha256':digest_bytes(self_bytes),'attemptId':'H6C-MUTEX-INSPECTION-02','maxInvocations':1})
 try:
  mutex_path=BASE/plan['mutex']['path']; mutex_bytes,_,mutex_stat=read_regular(mutex_path)
  require(digest_bytes(mutex_bytes)==plan['mutex']['sha256'] and mutex_stat.st_dev==plan['mutex']['dev'] and mutex_stat.st_ino==plan['mutex']['ino'] and mutex_stat.st_size==plan['mutex']['size'] and stat.S_IMODE(mutex_stat.st_mode)==0o600)
  for relative,expected in plan['preservedEvidence'].items(): require(digest_bytes(read_regular(BASE/relative)[0])==expected)
  matches=process_matches(plan['owners']); parent_absent=is_absent(Path(plan['parentPath'])); eligible=not matches and parent_absent
  inventory={'schemaVersion':1,'scope':'MUTEX_RECOVERY_INSPECTION','planSha256':plan_sha,'authorizationSha256':digest_bytes(auth_bytes),'toolSha256':digest_bytes(self_bytes),'capturedAt':__import__('datetime').datetime.now(__import__('datetime').timezone.utc).isoformat(),'processSource':'/bin/ps -axo pid,ppid,pgid,lstart,state','processLimits':{'timeoutMs':5000,'maxStdoutBytes':1048576,'maxRows':100000},'targetOwners':plan['owners'],'matches':matches,'parentPath':plan['parentPath'],'parentAbsent':parent_absent,'mutex':{'sha256':digest_bytes(mutex_bytes),'dev':mutex_stat.st_dev,'ino':mutex_stat.st_ino,'size':mutex_stat.st_size,'mode':stat.S_IMODE(mutex_stat.st_mode)},'eligibleForIndependentReview':eligible,'mutationPerformed':False,'runtimeInvocations':0}
  persist(OP/'inventory.json',inventory); persist(OP/'terminal.json',{'status':'PASS' if eligible else 'RED','eligible':eligible,'mutationPerformed':False}); require(eligible)
 except Exception:
  if is_absent(OP/'terminal.json'):
   try: persist(OP/'terminal.json',{'status':'RED','eligible':False,'mutationPerformed':False})
   except Exception: pass
  raise
if __name__=='__main__':
 try:
  require(len(sys.argv)==3 and sys.argv[1]=='--authorization'); main(sys.argv[2])
 except Exception:
  print('MUTEX_INSPECTION_BLOCKED',file=sys.stderr); raise SystemExit(1)
