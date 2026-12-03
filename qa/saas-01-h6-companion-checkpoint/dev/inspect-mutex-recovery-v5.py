from __future__ import annotations
import datetime, hashlib, json, os, re, selectors, stat, subprocess, sys, time
from pathlib import Path
SELF=Path(__file__).absolute(); BASE=SELF.parent.parent; PLAN=BASE/'mutex-recovery-plan-05.json'; OP=BASE/'dev/mutex-inspection-H6C-C0-01-v5'
REVIEWS=('mutex-recovery-plan-review-architect-05.json','mutex-recovery-plan-review-qa-05.json','mutex-recovery-plan-review-data-05.json')
def require(c,code='MUTEX_INSPECTION_BLOCKED'):
 if not c: raise RuntimeError(code)
def digest(v): return hashlib.sha256(v).hexdigest()
def read_bytes_regular(path):
 raw=Path(path); require(raw.is_absolute() and '..' not in raw.parts and '.' not in raw.parts); path=Path(os.path.normpath(str(raw))); require(path==raw and os.path.commonpath((str(BASE),str(path)))==str(BASE) and os.path.realpath(BASE)==str(BASE))
 current=BASE
 for part in path.relative_to(BASE).parts[:-1]:
  current=current/part; parent_stat=os.lstat(current); require(stat.S_ISDIR(parent_stat.st_mode) and not stat.S_ISLNK(parent_stat.st_mode))
 fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW)
 try:
  before=os.fstat(fd); require(stat.S_ISREG(before.st_mode)); chunks=[]
  while True:
   chunk=os.read(fd,65536)
   if not chunk: break
   chunks.append(chunk)
  after=os.fstat(fd); stable=lambda s:(s.st_dev,s.st_ino,s.st_size,stat.S_IMODE(s.st_mode),s.st_mtime_ns,s.st_ctime_ns); require(stable(before)==stable(after)); return b''.join(chunks),after
 finally: os.close(fd)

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
 proc=None; selector=None; text=None
 try:
  proc=subprocess.Popen(['/bin/ps','-axo','pid=,ppid=,pgid=,lstart=,state='],stdout=subprocess.PIPE,stderr=subprocess.PIPE,env={'PATH':'/usr/bin:/bin','LC_ALL':'C'}); selector=selectors.DefaultSelector(); selector.register(proc.stdout,selectors.EVENT_READ,'out'); selector.register(proc.stderr,selectors.EVENT_READ,'err'); buffers={'out':bytearray(),'err':bytearray()}; deadline=time.monotonic()+5
  while selector.get_map():
   remaining=deadline-time.monotonic()
   if remaining<=0: raise RuntimeError('MUTEX_PS_TIMEOUT')
   events=selector.select(remaining)
   if not events: raise RuntimeError('MUTEX_PS_TIMEOUT')
   for key,_ in events:
    chunk=os.read(key.fileobj.fileno(),65536)
    if not chunk: selector.unregister(key.fileobj); continue
    buffers[key.data].extend(chunk); require(len(buffers['out'])<=1048576 and len(buffers['err'])<=4096)
  code=proc.wait(timeout=max(0.001,deadline-time.monotonic())); require(code==0 and not buffers['err']); text=bytes(buffers['out']).decode('utf8')
 finally:
  if selector is not None: selector.close()
  if proc is not None:
   if proc.poll() is None:
    proc.kill()
    try: proc.wait(timeout=1)
    except Exception: pass
   if proc.stdout is not None: proc.stdout.close()
   if proc.stderr is not None: proc.stderr.close()
 require(text is not None); pids={v['pid'] for v in owners}; pgids={v['pgid'] for v in owners}; matches=[]; lines=[x for x in text.splitlines() if x.strip()]; require(len(lines)<=100000); pattern=re.compile(r'^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.{24})\s+(\S+)\s*$')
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
 require(absent(OP)); os.mkdir(OP,0o700); sync_dir(OP.parent); persist(OP/'claim.json',{'schemaVersion':1,'attemptId':'H6C-MUTEX-INSPECTION-05','authorizationSha256':digest(auth_bytes),'planSha256':plan_sha,'toolSha256':digest(self_bytes),'maxInvocations':1})
 try:
  mb,_,ms=read_json_regular(BASE/plan['mutex']['path']); require(digest(mb)==plan['mutex']['sha256'] and (ms.st_dev,ms.st_ino,ms.st_size,stat.S_IMODE(ms.st_mode))==(plan['mutex']['dev'],plan['mutex']['ino'],plan['mutex']['size'],0o600))
  for rel,expected in plan['preservedEvidence'].items(): require(digest(read_bytes_regular(BASE/rel)[0])==expected)
  matches=process_matches(plan['owners']); parent_absent=absent(Path(plan['parentPath'])); eligible=not matches and parent_absent
  inv={'schemaVersion':1,'scope':'MUTEX_RECOVERY_INSPECTION','planSha256':plan_sha,'authorizationSha256':digest(auth_bytes),'toolSha256':digest(self_bytes),'capturedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'processSource':'/bin/ps -axo pid,ppid,pgid,lstart,state','processLimits':{'timeoutMs':5000,'maxStdoutBytes':1048576,'maxRows':100000,'capture':'bounded-selector-pipes'},'targetOwners':plan['owners'],'matches':matches,'parentPath':plan['parentPath'],'parentAbsent':parent_absent,'mutex':{'sha256':digest(mb),'dev':ms.st_dev,'ino':ms.st_ino,'size':ms.st_size,'mode':stat.S_IMODE(ms.st_mode)},'eligibleForIndependentReview':eligible,'mutationPerformed':False,'runtimeInvocations':0}
  persist(OP/'inventory.json',inv); persist(OP/'terminal.json',{'status':'PASS' if eligible else 'RED','eligible':eligible,'mutationPerformed':False}); require(eligible)
 except Exception:
  if absent(OP/'terminal.json'):
   try: persist(OP/'terminal.json',{'status':'RED','eligible':False,'mutationPerformed':False})
   except Exception: pass
  raise
if __name__=='__main__':
 try: require(len(sys.argv)==3 and sys.argv[1]=='--authorization'); main(sys.argv[2])
 except Exception: print('MUTEX_INSPECTION_BLOCKED',file=sys.stderr); raise SystemExit(1)
