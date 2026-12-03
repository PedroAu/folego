# Static filesystem capture only: never imports or evaluates target JS/TS modules.
from pathlib import Path
import hashlib,json,os,re,stat,subprocess,difflib
P=Path.cwd();D=P/'qa/saas-01-t07-v3-checkpoint/dev/implementation-02';BASE=P/'qa/saas-01-t07-v3-checkpoint'
H=lambda b:hashlib.sha256(b).hexdigest()
def write(path,value):
 with path.open('x') as f:f.write(json.dumps(value,indent=2,ensure_ascii=False)+'\n')
oldpath=P/'qa/saas-01-t07-checkpoint/dev/freeze-t07-02.json';old=json.loads(oldpath.read_text())
# First establish installed dependency/browser continuity using the historical complete byte set.
for path,expected in old['sourceHashes'].items():
 if path.startswith('node_modules/'):assert H((P/path).read_bytes())==expected,path
for path,expected in old['externalHashes'].items():assert H(Path(path).read_bytes())==expected,path
for path,expected in old['externalSymlinkHashes'].items():assert H(os.readlink(path).encode())==expected,path
for entry in old['runtimeClosure']['absentOptional']:
 for candidate in entry['candidates']:assert not os.path.lexists(candidate),candidate
# Recapture complete installed packages, including manifests/exports/assets, nested packages,
# native Darwin binaries, symlinks/real targets, modes and directory membership.
package_roots={entry['path'] for entry in old['runtimeClosure']['packages']}|{'node_modules/@playwright/test','node_modules/playwright','node_modules/playwright-core'}
integrity={};nodefiles={}
def capture(path):
 rel=str(path.relative_to(P));st=path.lstat();item={'mode':stat.S_IMODE(st.st_mode),'realpath':str(path.resolve())}
 if path.is_symlink():item.update(kind='SYMLINK',targetHash=H(os.readlink(path).encode()))
 elif path.is_dir():item.update(kind='DIRECTORY',entries=sorted(p.name for p in path.iterdir()))
 else:
  assert path.is_file(),rel;item.update(kind='FILE');nodefiles[rel]=H(path.read_bytes())
 integrity[rel]=item
for root in sorted(package_roots):
 base=P/root;capture(base)
 for directory,dirs,files in os.walk(base,followlinks=False):
  for name in sorted(dirs+files):capture(Path(directory)/name)
# Local closure: retain shared runtime inputs; historical H5/v2 harnesses are predecessors only.
skip={'playwright.saas-t07.config.ts','playwright.saas-hosted-h5.config.ts'}
paths={k for k in old['sourceHashes'] if not k.startswith(('node_modules/','dist/','qa/saas-01-t07-checkpoint/dev/')) and not k.startswith('tests/') and k not in skip}
for folder in ['app','server','src','db','drizzle','dist']:
 paths.update(str(p.relative_to(P)) for p in (P/folder).rglob('*') if p.is_file() and not p.is_symlink())
helpers=['saas-hosted-runtime.mjs','saas-hosted-v1-fixtures.mjs','saas-hosted-provider-fixture.mjs','saas-hosted-control.ts','saas-hosted-release-v3-preflight.mjs']
paths.update('tests/helpers/'+name for name in helpers)
owned=['tests/saas-t07-v3.spec.ts','playwright.saas-t07-v3.config.ts','qa/saas-01-t07-v3-checkpoint/dev/run-t07-v3.mjs','tests/helpers/saas-hosted-release-v3-preflight.mjs']
paths.update(owned)
paths.add('cloudflare-env.d.ts')
paths.update(['qa/saas-01-csp-checkpoint/source-review.json','qa/saas-01-csp-checkpoint/build-verification.json'])
source={k:H((P/k).read_bytes()) for k in sorted(paths)};source.update(nodefiles)
# Reconstruct precisely the fixture's sorted inventory/hash algorithm without starting it.
artifact={}
for prefix in ['client','drizzle','server']:
 base=P/'drizzle' if prefix=='drizzle' else P/'dist'/prefix
 for p in sorted(base.rglob('*')):
  assert not p.is_symlink(),str(p)
  if p.is_file():artifact[prefix+'/'+str(p.relative_to(base))]=H(p.read_bytes())
manifest=H(json.dumps(artifact,separators=(',',':'),ensure_ascii=False).encode());assert manifest=='34644d1da5293c563d7b4143d458eb5148352a7f7a8909880808590b6170a6ab'
release=json.loads(re.search(r'const HASHES\s*=\s*(\{[^\n]+\});',(P/'dist/client/sw.js').read_text())[1])
csp=re.search(r'export const CONTENT_SECURITY_POLICY = ("[^\n]+")\s*;', (P/'app/content-security-policy.ts').read_text())[1];csp=json.loads(csp)
node=Path(old['nodeExecutable']['path']);assert H(node.read_bytes())==old['nodeExecutable']['sha256']
checks=[]
for name in ['tests/saas-t07-v3.spec.ts','playwright.saas-t07-v3.config.ts','qa/saas-01-t07-v3-checkpoint/dev/run-t07-v3.mjs','tests/helpers/saas-hosted-release-v3-preflight.mjs']:
 result=subprocess.run([str(node),'--check',name],capture_output=True)
 log=D/('parser-final-'+Path(name).name+'.log');log.write_bytes(result.stdout+result.stderr)
 checks.append({'command':[str(node),'--check',name],'exitCode':result.returncode,'log':str(log.relative_to(P))});assert result.returncode==0,name
assert not (D/'lint-1.log').read_bytes();assert 'tsc --noEmit' in (D/'typecheck-1.log').read_text()
checks.extend([{'command':'focused eslint four owned files','exitCode':0,'log':str((D/'lint-1.log').relative_to(P))},{'command':'npm run typecheck','exitCode':0,'log':str((D/'typecheck-1.log').relative_to(P))}])
write(D/'checks.json',checks)
for name in owned[:3]:
 before=(D/('before-'+Path(name).name)).read_text();after=(P/name).read_text()
 (D/(Path(name).name+'.diff')).write_text(''.join(difflib.unified_diff(before.splitlines(True),after.splitlines(True),fromfile='before/'+name,tofile=name)))
preflight=P/owned[3];(D/(preflight.name+'.diff')).write_text(''.join(difflib.unified_diff((P/'tests/helpers/saas-hosted-h5-runner.mjs').read_text().splitlines(True),preflight.read_text().splitlines(True),fromfile='reference/saas-hosted-h5-runner.mjs',tofile=owned[3])))
protected=json.loads((D/'protected-before.json').read_text());mismatch=[p for p,h in protected.items() if H((P/p).read_bytes())!=h];assert not mismatch,mismatch
write(D/'protected-after.json',protected)
for name in ['source-review-v3-01.json','g0-review-v3-01.json','execution-release-v3-01.json']:assert not (BASE/name).exists(),name
assert not list((BASE/'dev').glob('claim-*'));assert not list((BASE/'dev').glob('pass-*'));assert not (BASE/'dev/runs').exists()
f={k:v for k,v in old.items() if k not in ['previousFreezeSha256','sourceNoGoSha256','implementationSelfAssessment','remainingBlockingLimit']}
f.update(attemptId='T07-XSS-02',artifactManifest=manifest,gateFile='g0-review-v3-01.json',sourceReviewFile='source-review-v3-01.json',rootExecutionReleaseFile='execution-release-v3-01.json',sourceHashes=dict(sorted(source.items())),installedIntegrity=dict(sorted(integrity.items())),shellHash=release.pop('/'),assetHashes=release,expectedCSP={'enforce':csp,'reportOnly':'ABSENT','meta':'ABSENT','integralResult':'PASS','sourceExpectationOnly':'Expected result; no T07-XSS-02 runtime/browser observation performed'},runtimeExecuted=False,sourceReviewStatus='PENDING',implementationSelfAssessment='STATIC_ONLY_PENDING_INDEPENDENT_SOURCE_REVIEW_G0_RELEASE_AND_FRESH_PREFLIGHT',predecessors={str(oldpath.relative_to(P)):H(oldpath.read_bytes()),'qa/saas-01-t07-v3-checkpoint/dev/implementation-01/HANDOFF.md':H((BASE/'dev/implementation-01/HANDOFF.md').read_bytes()),'qa/saas-01-t07-v3-checkpoint/dev/implementation-01/freeze-blocked.json':H((BASE/'dev/implementation-01/freeze-blocked.json').read_bytes())},preflightContract={'helper':owned[3],'directoryPattern':'qa/saas-01-hosted-release-v3-checkpoint/dev-cli-<timestamp>-<uuid8>','command':['--preflight'],'freshAfterFreeze':True,'oldH5EvidenceRejected':True},releaseArtifactInventory=artifact)
f['ledger']['model']='MONOTONIC_EMISSION_TOKENS_EPOCH_CURRENT_PROBE_SINGLEFLIGHT_NETWORK_TIMING_DIAGNOSTIC'
f['ledger']['requirements']=['reserve monotonically numbered emission slot and Node performance.now before awaits','network timing start/headers/responseEnd are diagnostic only; never JS consumption admission','REFRESH cap increments epoch and clears current','no stale flight may emit another request','PROBE requires prior current snapshot token emission in same epoch plus observed ready/blocked DOM and one active probe','HISTORY requires ready/blocked DOM plus explicit action and epoch-stable five tokens','unfinished prefix allowed only after later epoch supersedes it','each document ends with completed current snapshot; A_RELOAD exactly one full history','all200, request completion and unchanged route/document/asset/total caps plus exact counters']
f['ledger']['ambiguityPolicy']='Any admitted token-flight parse must satisfy all epoch/current/availability/singleflight constraints; no arbitrary shuffle. Network timings cannot manufacture or prohibit JS consumption.'
f['runtimeClosure']['roots']=sorted(set(f['runtimeClosure']['roots'])|{'@playwright/test','playwright','playwright-core'})
f['runtimeClosure']['currentPackageRoots']=sorted(package_roots)
f['runtimeClosure']['resolution']+=' Revalidated old installed byte set and recaptured full current package trees, including complete Playwright package integrity/modes; static filesystem only.'
freeze=BASE/'dev/freeze-t07-v3-01.json';write(freeze,f)
write(D/'static-validation.json',{'status':'PASS_STATIC_ONLY','artifactManifest':manifest,'artifactEntries':len(artifact),'ownedHashes':{k:source[k] for k in owned},'freezeSha256':H(freeze.read_bytes()),'sourceInputs':len(source),'installedIntegrityEntries':len(integrity),'browserFiles':len(f['externalHashes']),'browserSymlinks':len(f['externalSymlinkHashes']),'protectedEntriesUnchanged':len(protected),'oldMismatch':'Historical pre-CSP freeze mismatch superseded by new explicitly assigned release; original evidence preserved','importsExecuted':False,'runtimeOrBrowserExecuted':False,'gatesClaimsReceiptsRunsCreated':False})
print(json.dumps({'freezeSha256':H(freeze.read_bytes()),'ownedHashes':{k:source[k] for k in owned},'sourceInputs':len(source),'integrity':len(integrity),'protected':len(protected)},indent=2))
