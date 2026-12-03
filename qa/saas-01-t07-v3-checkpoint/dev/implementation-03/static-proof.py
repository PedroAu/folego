# Pure/static witness only. Reads source text; never imports/evaluates the target model.
from pathlib import Path
import hashlib,json
P=Path.cwd();D=P/'qa/saas-01-t07-v3-checkpoint/dev/implementation-03';H=lambda b:hashlib.sha256(b).hexdigest()
s=(P/'tests/saas-t07-v3.spec.ts').read_text();cloud=(P/'src/cloud.ts').read_text();main=(P/'src/main.ts').read_text()
assert "if(r.blockedAtPause===false&&r.readyAtPause===false){const found=startFlight('REFRESH');" in s
assert "if(!r.blockedAtPause){const found=startFlight('REFRESH');" not in s
start=cloud.index(' async refresh(){');segment=cloud[start:cloud.index('async ',start+8)] if 'async ' in cloud[start+8:] else cloud[start:]
assert segment.index('this.clearMemory()')<segment.index("this.notify('loading'")<segment.index('await this.capability()')
assert 'this.changed();' in cloud and "new CloudStore(localStorage,fetch,()=>" in main and 'state=cloud!.state;render();' in main
# Boolean truth table independently states the admission invariant, not a copy of the parser.
truth=[]
for blocked in [False,True]:
 for ready in [False,True]:truth.append({'blockedAtPause':blocked,'readyAtPause':ready,'refreshAdmitted':blocked is False and ready is False})
assert truth[0]['refreshAdmitted'] is True
assert all(not row['refreshAdmitted'] for row in truth[1:])
# Completed prefix leaves no incomplete continuation. At the next cap with ready=true,blocked=false,
# REFRESH is disallowed; PROBE/HISTORY both require blocked=true. Hence no start kind remains.
counter={'prefix':['cap','account','snapshot'],'prefixRefreshCompleted':True,'next':{'token':'cap','readyAtPause':True,'blockedAtPause':False},'suffix':['account','snapshot']}
ready=counter['next']['readyAtPause'];blocked=counter['next']['blockedAtPause']
branches={'REFRESH':blocked is False and ready is False,'PROBE':blocked is True and ready is True,'HISTORY':blocked is True and ready is True}
assert not any(branches.values())
result={'status':'STATIC_PURE_WITNESS_PASS','targetImportedOrExecuted':False,'fullModelEvaluated':False,'scope':'Source-string correspondence and independent boolean admission truth table. Not browser/runtime evidence or full grammar regression.','sourceHashes':{'src/cloud.ts':H(cloud.encode()),'src/main.ts':H(main.encode()),'tests/saas-t07-v3.spec.ts':H(s.encode())},'syncSourceOrder':['clearMemory','notify loading -> changed -> main render','capability fetch'],'truthTable':truth,'counterexample':counter,'candidateStartsAfterCompletedPrefix':branches,'admissibleContinuations':0,'conclusion':'No source-valid branch; REFRESH_LOADING_INVARIANT after full parse failure. BOOT/loading refresh remains admitted; existing owner blocked probe/history admission unchanged.'}
(D/'static-proof.json').write_text(json.dumps(result,indent=2)+'\n')
print(result['status'])
