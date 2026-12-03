"""Bounded read-only scan; evidence contains paths/counts/hashes, never matches."""
from pathlib import Path
import re,json,hashlib,datetime,base64
ROOT=Path(__file__).resolve().parents[2]
OUT=Path(__file__).resolve().parent
RULES={
 'aws_access_key':re.compile(r'(?<![A-Z0-9])(?:AKIA|ASIA)[A-Z0-9]{16}(?![A-Z0-9])'),
 'openai_key':re.compile(r'(?<![A-Za-z0-9_-])sk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{32,}'),
 'github_token':re.compile(r'(?<![A-Za-z0-9_])(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{50,})'),
 'stripe_live_secret':re.compile(r'(?<![A-Za-z0-9_])sk_live_[A-Za-z0-9]{20,}'),
 'supabase_secret':re.compile(r'(?<![A-Za-z0-9_])sb_secret_[A-Za-z0-9_-]{20,}'),
 'private_key_material':re.compile(r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----\s*[A-Za-z0-9+/=\s]{64,}-----END (?:RSA |EC |OPENSSH )?PRIVATE KEY-----'),
 'named_secret_literal':re.compile(r'''(?i)(?:["']?)(?:PLUGGY_CLIENT_SECRET|OPENAI_API_KEY|ANTHROPIC_API_KEY|CLOUDFLARE_API_TOKEN|SUPABASE_SERVICE_ROLE_KEY|DATABASE_URL|api[_-]?key|api[_-]?token|client[_-]?secret|service[_-]?role[_-]?key)(?:["']?)\s*[:=]\s*["']([^"'\r\n]{12,})["']'''),
 'credential_url':re.compile(r'(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|https?)://[^\s:/"\'<>]{1,120}:[^\s@/"\'<>]{8,120}@'),
}
JWT=re.compile(r'eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{10,}')
PLACEHOLDER=re.compile(r'(?i)^(?:your[-_ ]|example|placeholder|fixture|synthetic|test[-_]|dummy|fake|configure|changeme|replace|<|\$\{|process\.|env\.)')
def detect(text):
 found={}
 for name,pattern in RULES.items():
  matches=list(pattern.finditer(text))
  if name=='named_secret_literal':matches=[m for m in matches if not PLACEHOLDER.search(m.group(1))]
  if matches:found[name]=len(matches)
 jwt=0
 for token in JWT.findall(text):
  try:
   payload=token.split('.')[1];data=json.loads(base64.urlsafe_b64decode(payload+'='*((-len(payload))%4)))
   if isinstance(data,dict) and data.get('role')=='service_role':jwt+=1
  except Exception:pass
 if jwt:found['supabase_service_role_jwt']=jwt
 return found
# No actual credentials are used or retained in this detector check.
positives={
 'aws_access_key':'AKIA'+'A'*16,'openai_key':'sk-'+'A'*48,
 'github_token':'ghp_'+'a'*36,'stripe_live_secret':'sk_live_'+'a'*24,
 'supabase_secret':'sb_secret_'+'a'*24,
 'private_key_material':'-----BEGIN PRIVATE KEY-----\n'+'A'*64+'\n-----END PRIVATE KEY-----',
 'named_secret_literal':'PLUGGY_CLIENT_SECRET="'+'Ab9'*16+'"',
 'credential_url':'postgresql://demo:'+'Ab9'*8+'@localhost/db',
}
enc=lambda d:base64.urlsafe_b64encode(json.dumps(d).encode()).decode().rstrip('=')
positives['supabase_service_role_jwt']=enc({'alg':'HS256'})+'.'+enc({'role':'service_role'})+'.'+'A'*32
negative='const secret=env.PLUGGY_CLIENT_SECRET; const OPENAI_API_KEY=process.env.OPENAI_API_KEY; PLUGGY_CLIENT_SECRET="fixture-example-value"; apiKey="configure-no-servidor";'
checks={k:detect(v).get(k,0)==1 for k,v in positives.items()};checks['negative_runtime_placeholder']=not detect(negative)
assert all(checks.values()),checks
(OUT/'detector-fixture-results.json').write_text(json.dumps({'checks':checks,'positiveCases':len(positives),'negativeCases':1,'syntheticOnly':True,'matchedValuesRetained':False},indent=2)+'\n')
SETS={
 'source':list(ROOT.glob('*.json'))+list(ROOT.glob('*.ts'))+list(ROOT.glob('*.mjs'))+list(ROOT.glob('*.html'))+[p for d in ['src','server','app','scripts','db','public','tests','drizzle'] for p in (ROOT/d).rglob('*') if p.is_file()],
 'client':[p for p in (ROOT/'dist/client').rglob('*') if p.is_file()],
 'server':[p for p in (ROOT/'dist/server').rglob('*') if p.is_file()],
 'browserArtifact':[p for p in (ROOT/'.browser-dist').rglob('*') if p.is_file()],
}
report={'capturedAtUtc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'methodSha256':hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),'exclusions':['node_modules','.env*','.wrangler','git history','other packages','qa evidence'],'sets':{}}
TERMS=['braces','micromatch','fast-glob','vite-plugin-commonjs','vite-plugin-dynamic-import','fflate','satori','@vercel/og','esbuild','ImageResponse','unzipSync']
reach={}
for group,files in SETS.items():
 scanned=0;binary=0;findings=[];inventory=[];terms={t:[] for t in TERMS}
 for path in sorted(set(files)):
  data=path.read_bytes();rel=str(path.relative_to(ROOT));inventory.append({'path':rel,'bytes':len(data),'sha256':hashlib.sha256(data).hexdigest()})
  if b'\0' in data[:4096]:binary+=1;continue
  try:text=data.decode('utf8')
  except UnicodeDecodeError:binary+=1;continue
  scanned+=1;found=detect(text)
  if found:findings.append({'path':rel,'rules':found})
  for term in TERMS:
   count=text.count(term)
   if count:terms[term].append({'path':rel,'count':count})
 report['sets'][group]={'textFilesScanned':scanned,'binarySkipped':binary,'bytes':sum(x['bytes'] for x in inventory),'findings':findings,'inventorySha256':hashlib.sha256(json.dumps(inventory,sort_keys=True).encode()).hexdigest()}
 (OUT/(group+'-scan-inventory.json')).write_text(json.dumps(inventory,indent=2)+'\n')
 reach[group]=terms
(OUT/'secret-scan.sanitized.json').write_text(json.dumps(report,indent=2)+'\n')
(OUT/'dependency-string-reachability.json').write_text(json.dumps(reach,indent=2)+'\n')
print(json.dumps({'fixtureChecks':checks,'scan':report['sets'],'dependencyStringTotals':{g:{t:sum(x['count'] for x in hits) for t,hits in terms.items()} for g,terms in reach.items()}},indent=2))
