"""Read-only T15 evidence; no install, build, promotion, or personal files."""
from pathlib import Path
import datetime, hashlib, json, os, subprocess

ROOT = Path(__file__).resolve().parents[4]
ACTIVE = ROOT / 'outputs/financas-pessoais'
EVIDENCE = Path(__file__).resolve().parent / ('recheck-' + datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%S%fZ'))
EVIDENCE.mkdir()
PROBE = ROOT / '.tmp/folego-braces-candidate'
PROBE.mkdir(exist_ok=True)
ENV = {'PATH': os.environ['PATH'], 'LANG': 'en_US.UTF-8', 'TMPDIR': str(PROBE),
       'npm_config_cache': str(PROBE / 'npm-cache'),
       'npm_config_userconfig': str(PROBE / 'user.npmrc'),
       'npm_config_globalconfig': str(PROBE / 'global.npmrc'),
       'npm_config_update_notifier': 'false'}
records = []

def save(name, obj):
    (EVIDENCE / name).write_text(json.dumps(obj, indent=2) + '\n')

def command(name, args, cwd=ACTIVE, timeout=45):
    start = datetime.datetime.now(datetime.timezone.utc).isoformat()
    p = subprocess.run(args, cwd=cwd, env=ENV, text=True, capture_output=True, timeout=timeout)
    (EVIDENCE / (name + '.stdout')).write_text(p.stdout)
    (EVIDENCE / (name + '.stderr')).write_text(p.stderr)
    records.append({'name': name, 'argv': args, 'cwd': str(cwd), 'started': start, 'exitCode': p.returncode})
    return p

def hashes():
    result = {}
    roots = ['src', 'server', 'app', 'db', 'build', 'scripts', 'public', 'dist', '.browser-dist']
    candidates = [ACTIVE / 'package.json', ACTIVE / 'package-lock.json']
    for name in roots:
        candidates.extend(p for p in (ACTIVE / name).rglob('*') if p.is_file())
    for p in sorted(candidates):
        if p.is_symlink() or any(x.startswith('.env') or x == '.wrangler' for x in p.parts):
            continue
        result[str(p.relative_to(ACTIVE))] = hashlib.sha256(p.read_bytes()).hexdigest()
    return result

before = hashes()
save('active-before-sha256.json', before)
for name in ['package.json', 'package-lock.json']:
    # Metadata-only probe; intentionally not a runnable candidate or a source copy.
    (PROBE / name).write_bytes((ACTIVE / name).read_bytes())

for package in ['braces', 'micromatch', 'fast-glob', 'vite-plugin-dynamic-import', 'vite-plugin-commonjs', 'vinext']:
    p = command('registry-' + package, ['/usr/bin/curl', '--fail', '--silent', '--show-error', '--max-time', '30', 'https://registry.npmjs.org/' + package], PROBE)
    if p.returncode == 0:
        d = json.loads(p.stdout)
        latest = d['versions'][d['dist-tags']['latest']]
        save('registry-' + package + '-summary.json', {'name': package, 'distTags': d['dist-tags'],
             'publishedVersions': list(d['versions']), 'latestVersion': latest['version'],
             'latestDependencies': latest.get('dependencies', {}), 'latestEngines': latest.get('engines', {})})

command('github-advisory', ['/usr/bin/curl', '--fail', '--silent', '--show-error', '--max-time', '30', 'https://api.github.com/advisories/GHSA-vfj7-8cjw-p6xm'], PROBE)
command('upstream-issue-70', ['/usr/bin/curl', '--fail', '--silent', '--show-error', '--max-time', '30', 'https://api.github.com/repos/micromatch/braces/issues/70'], PROBE)
command('npm-ls-affected', ['npm', 'ls', 'braces', 'micromatch', 'fast-glob', 'vite-plugin-dynamic-import', 'vite-plugin-commonjs', 'vinext', '--all', '--json'])
command('npm-audit-all', ['npm', 'audit', '--package-lock-only', '--json', '--ignore-scripts'], PROBE)
command('npm-audit-prod', ['npm', 'audit', '--package-lock-only', '--omit=dev', '--json', '--ignore-scripts'], PROBE)

command('product-import-search', ['rg', '-n', 'braces|micromatch|fast-glob|vite-plugin-commonjs|vite-plugin-dynamic-import', 'src', 'server', 'app', 'db', 'build', 'scripts', '--glob', '!shell.ts'])
command('artifact-marker-search', ['rg', '-n', '-l', 'vite-plugin-dynamic-import|vite-plugin-commonjs|node_modules/braces|micromatch|PAHT_FILL|rangeLimit', 'dist', '.browser-dist', 'public/assets', 'app/shell.ts', '--glob', '*.js', '--glob', '*.mjs', '--glob', '*.json', '--glob', '*.ts'])
command('installed-code-path', ['rg', '-n', 'commonjs\\(|globFiles|fastGlob\\.sync|micromatch\\.braces|require\\(.braces',
    'node_modules/vinext/dist/config/next-config.js',
    'node_modules/vite-plugin-commonjs/dist/index.mjs',
    'node_modules/vite-plugin-dynamic-import/dist/index.mjs',
    'node_modules/vite-plugin-dynamic-import/node_modules/fast-glob/out/utils/pattern.js',
    'node_modules/micromatch/index.js'])

# Bounded child-process proof against the installed library only, not an HTTP endpoint.
for depth in [8, 1024, 4096, 8192]:
    script = "const braces=require('./node_modules/braces'); const n=" + str(depth) + "; try { const r=braces('{'.repeat(n)+'a'+'}'.repeat(n),{expand:true}); console.log(JSON.stringify({depth:n,chars:2*n+1,resultCount:r.length})); } catch(e) {console.log(JSON.stringify({depth:n,chars:2*n+1,error:e.name,message:e.message}));process.exitCode=2}"
    command('bounded-library-depth-' + str(depth), ['node', '--max-old-space-size=128', '-e', script], timeout=8)

lock = json.loads((ACTIVE / 'package-lock.json').read_text())
names = ['braces', 'micromatch', 'fast-glob', 'vite-plugin-dynamic-import', 'vite-plugin-commonjs', 'vinext']
save('affected-lock-entries.json', {k: v for k, v in lock['packages'].items() if any(k.endswith('/node_modules/' + x) or k == 'node_modules/' + x for x in names)})
after = hashes()
save('active-after-sha256.json', after)
save('active-integrity.json', {'equal': before == after, 'fileCountBefore': len(before), 'fileCountAfter': len(after),
    'changed': [k for k in before.keys() | after.keys() if before.get(k) != after.get(k)],
    'personalFilesOpenedOrCopied': False, 'candidateInstalled': False, 'buildRun': False, 'promoted': False})
save('command-results.json', records)
print(json.dumps({'commands': len(records), 'activeUnchanged': before == after, 'evidence': str(EVIDENCE)}))
