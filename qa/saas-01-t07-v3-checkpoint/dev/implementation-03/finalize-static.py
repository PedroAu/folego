# File hashes, syntax parsers and static artifact capture only. No target-module evaluation.
from pathlib import Path
import hashlib,json,os,subprocess,difflib
P=Path.cwd();B=P/'qa/saas-01-t07-v3-checkpoint';D=B/'dev/implementation-03';H=lambda b:hashlib.sha256(b).hexdigest()
def save(path,value):
 with path.open('x') as out:out.write(json.dumps(value,indent=2,ensure_ascii=False)+'\n')
oldPath=B/'dev/freeze-t07-v3-01.json';oldBytes=oldPath.read_bytes();f=json.loads(oldBytes)
changed=['tests/saas-t07-v3.spec.ts','qa/saas-01-t07-v3-checkpoint/dev/run-t07-v3.mjs']
for path,expected in f['sourceHashes'].items():
 if path not in changed:assert H((P/path).read_bytes())==expected,path
for path in changed:f['sourceHashes'][path]=H((P/path).read_bytes())
for path,expected in f['externalHashes'].items():assert H(Path(path).read_bytes())==expected,path
for path,expected in f['externalSymlinkHashes'].items():assert H(os.readlink(path).encode())==expected,path
for path,entry in f['installedIntegrity'].items():
 p=P/path;assert p.lstat().st_mode&0o7777==entry['mode'],path;assert str(p.resolve())==entry['realpath'],path
 if entry['kind']=='DIRECTORY':assert sorted(q.name for q in p.iterdir())==entry['entries'],path
 elif entry['kind']=='SYMLINK':assert p.is_symlink() and H(os.readlink(p).encode())==entry['targetHash'],path
for item in f['runtimeClosure']['absentOptional']:
 for path in item['candidates']:assert not os.path.lexists(path),path
checks=[]
for path in changed+['playwright.saas-t07-v3.config.ts','tests/helpers/saas-hosted-release-v3-preflight.mjs']:
 r=subprocess.run([f['nodeExecutable']['path'],'--check',path],capture_output=True);log=D/('parser-'+Path(path).name+'.log');log.write_bytes(r.stdout+r.stderr);checks.append({'argv':['node','--check',path],'exitCode':r.returncode,'log':str(log.relative_to(P))});assert r.returncode==0,path
checks += [{'command':'eslint four v3 owned sources','exitCode':0,'log':str((D/'lint-1.log').relative_to(P))},{'command':'npm run typecheck','exitCode':0,'log':str((D/'typecheck-1.log').relative_to(P))}]
assert not (D/'lint-1.log').read_bytes();assert 'tsc --noEmit' in (D/'typecheck-1.log').read_text();save(D/'checks.json',checks)
for path in changed:
 before=(D/('before-'+Path(path).name)).read_text();after=(P/path).read_text();(D/(Path(path).name+'.diff')).write_text(''.join(difflib.unified_diff(before.splitlines(True),after.splitlines(True),fromfile='before/'+path,tofile=path)))
protected=json.loads((D/'protected-before.json').read_text());assert all(H((P/path).read_bytes())==value for path,value in protected.items());save(D/'protected-after.json',protected)
for prefix in ['source-review-v3-','g0-review-v3-','execution-release-v3-']:
 for version in ['01','02']:assert not (B/(prefix+version+'.json')).exists()
assert not (B/'dev/runs').exists();assert not (B/'dev/active-engine.json').exists();assert not list((B/'dev').glob('claim-*'));assert not list((B/'dev').glob('pass-*'))
f.update(gateFile='g0-review-v3-02.json',sourceReviewFile='source-review-v3-02.json',rootExecutionReleaseFile='execution-release-v3-02.json',sourceReviewStatus='PENDING',implementationSelfAssessment='STATIC_ONLY_REFRESH_LOADING_REMEDIATION_PENDING_INDEPENDENT_REVIEW',runtimeExecuted=False)
f['predecessors'].update({str(oldPath.relative_to(P)):H(oldBytes),'qa/saas-01-t07-v3-checkpoint/dev/implementation-02/HANDOFF.md':H((B/'dev/implementation-02/HANDOFF.md').read_bytes())})
f['predecessorStatus']={'freeze-t07-v3-01.json':'HISTORICAL_NEEDS_WORK_REFRESH_ADMISSION_FINDING','historicalBytesPreserved':True}
f['ledger']['requirements'].insert(2,'REFRESH start requires blockedAtPause===false AND readyAtPause===false: clearMemory + synchronous loading/render precede capability emission (BOOT preserved)')
f['ledger']['refreshCounterexample']='Completed refresh, then cap ready=true blocked=false followed by account/snapshot: no REFRESH/PROBE/HISTORY start; reject. Independently checked boolean/static witness only; target not imported or executed.'
f['ledger']['failureDiagnosticPredicate']='REFRESH_LOADING_INVARIANT only after all parses fail and a ready/unblocked cap is observed; finite predicate/document/slots payload-free diagnostic'
freeze=B/'dev/freeze-t07-v3-02.json';save(freeze,f)
assert H(oldPath.read_bytes())==H(oldBytes)
source={p:f['sourceHashes'][p] for p in changed+['playwright.saas-t07-v3.config.ts','tests/helpers/saas-hosted-release-v3-preflight.mjs']}
save(D/'static-validation.json',{'status':'STATIC_ONLY_PASS_PENDING_QA','freezeSha256':H(freeze.read_bytes()),'predecessorFreezeSha256':H(oldBytes),'sourceHashes':source,'sourceInputs':len(f['sourceHashes']),'protectedUnchanged':len(protected),'configPreflightProductCSPUnchanged':True,'truthTableWitness':H((D/'static-proof.json').read_bytes()),'noTargetImportsOrFunctionalExecution':True,'noGatesClaimsReceiptsRuns':True})
print(json.dumps({'freezeSha256':H(freeze.read_bytes()),'sources':source,'protected':len(protected)},indent=2))
