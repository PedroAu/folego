from __future__ import annotations
import datetime, hashlib, json, os, re, stat, subprocess, sys, tempfile
from pathlib import Path
SELF=Path(__file__).absolute(); BASE=SELF.parent.parent; PLAN=BASE/'mutex-recovery-plan-03.json'; OP=BASE/'dev/mutex-inspection-H6C-C0-01-v3'
REVIEWS=('mutex-recovery-plan-review-architect-03.json','mutex-recovery-plan-review-qa-03.json','mutex-recovery-plan-review-data-03.json')
def require(c,code='MUTEX_INSPECTION_BLOCKED'):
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
def process_matches(owners):
 with tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as err:
  proc=subprocess.Popen(['/bin/ps','-axo','pid=,ppid=,pgid=,lstart=,state='],stdout=out,stderr=err,env={'PATH':'/usr/bin:/bin','LC_ALL':'C'})
  try: code=proc.wait(timeout=5)
  except subprocess.TimeoutExpired: proc.kill(); proc.wait(); raise RuntimeError('MUTEX_PS_TIMEOUT')
  out_size=out.tell(); err_size=err.tell(); require(code==0 and out_size<=1048576 and err_size==0); out.seek(0); text=out.read().decode('utf8')
 pids={v['pid'] for v in owners}; pgids={v['pgid'] for v in owners}; matches=[]; lines=[x for x in text.splitlines() if x.strip()]; require(len(lines)<=100000)
 pattern=re.compile(r'^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.{24})\s+(\S+)\s*$')
 for line in lines:
  m=pattern.match(line); require(m is not None); row={'pid':int(m[1]),'ppid':int(m[2]),'pgid':int(m[3]),'birth':m[4],'state':m[5]}
  if row['pid'] in pids or row['pgid'] in pgids: matches.append(row)
 return matches
def main(auth_path):
 self_bytes,_=read_bytes_regular(SELF); auth_bytes,gate,_=read_json_regular(Path(auth_path).absolute()); plan_bytes,plan,_=read_json_regular(PLAN); plan_sha=digest(plan_bytes)
 require(gate.get('scope')=='MUTEX_INSPECTION_ONLY' and gate.get('verdict')=='APPROVED' and gate.get('rootAuthorized') is True and gate.get('maxInvocations')==1 and gate.get('runtimeAuthorized') is False and gate.get('mutexMutationAuthorized') is False)
 require(gate.get('planSha256')==plan_sha and gate.get('toolSha256')==digest(self_bytes)==plan['tools']['inspection']['sha256'] and set(gate.get('reviewHashes',{}))==set(REVIEWS))
 for rel in REVIEWS:
  rb,rv,_=read_json_regular(BASE/rel); require(digest(rb)==gate['reviewHashes'][rel] and rv.get('verdict')=='APPROVED' and rv.get('planSha256')==plan_sha)
 require(absent(OP)); os.mkdir(OP,0o700); sync_dir(OP.parent); persist(OP/'claim.json',{'schemaVersion':1,'attemptId':'H6C-MUTEX-INSPECTION-03','authorizationSha256':digest(auth_bytes),'planSha256':plan_sha,'toolSha256':digest(self_bytes),'maxInvocations':1})
 try:
  mb,_,ms=read_json_regular(BASE/plan['mutex']['path']); require(digest(mb)==plan['mutex']['sha256'] and (ms.st_dev,ms.st_ino,ms.st_size,stat.S_IMODE(ms.st_mode))==(plan['mutex']['dev'],plan['mutex']['ino'],plan['mutex']['size'],0o600))
  for rel,expected in plan['preservedEvidence'].items(): require(digest(read_bytes_regular(BASE/rel)[0])==expected)
  matches=process_matches(plan['owners']); parent_absent=absent(Path(plan['parentPath'])); eligible=not matches and parent_absent
  inv={'schemaVersion':1,'scope':'MUTEX_RECOVERY_INSPECTION','planSha256':plan_sha,'authorizationSha256':digest(auth_bytes),'toolSha256':digest(self_bytes),'capturedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'processSource':'/bin/ps -axo pid,ppid,pgid,lstart,state','processLimits':{'timeoutMs':5000,'maxStdoutBytes':1048576,'maxRows':100000,'capture':'bounded-temporary-file'},'targetOwners':plan['owners'],'matches':matches,'parentPath':plan['parentPath'],'parentAbsent':parent_absent,'mutex':{'sha256':digest(mb),'dev':ms.st_dev,'ino':ms.st_ino,'size':ms.st_size,'mode':stat.S_IMODE(ms.st_mode)},'eligibleForIndependentReview':eligible,'mutationPerformed':False,'runtimeInvocations':0}
  persist(OP/'inventory.json',inv); persist(OP/'terminal.json',{'status':'PASS' if eligible else 'RED','eligible':eligible,'mutationPerformed':False}); require(eligible)
 except Exception:
  if absent(OP/'terminal.json'):
   try: persist(OP/'terminal.json',{'status':'RED','eligible':False,'mutationPerformed':False})
   except Exception: pass
  raise
if __name__=='__main__':
 try: require(len(sys.argv)==3 and sys.argv[1]=='--authorization'); main(sys.argv[2])
 except Exception: print('MUTEX_INSPECTION_BLOCKED',file=sys.stderr); raise SystemExit(1)
