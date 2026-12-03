"""Name/metadata-only Q0 candidate builder. Never reads listed source content."""

import hashlib
import json
from pathlib import Path

ROOT = Path('/Users/pedroaugusto/Documents/Pedro/PedroHub/apps/folego')
SCOPE = ROOT / 'qa/saas-01-hosted-h5-checkpoint/g0-quality-20261202-01/scope'
BUILD_SCOPE = ROOT / 'qa/saas-01-hosted-h5-checkpoint/g0-build-isolated-r6-20261202-01/scope'
Q0 = SCOPE / 'allowed-source-paths-R5.json'
DEPS = BUILD_SCOPE / 'dependency-allowlist-r7.json'
GATE_B = SCOPE / 'gate-b-name-candidates-R5.json'
OUT = SCOPE / 'quality-isolated-union-r2.json'
PINS = {
    Q0: '99f09f6d6731023b7c68f078835854a8d111a6412e767b7f94e19f467a0774f6',
    DEPS: '8db7c78098e5baa058f6ca6d19f8838ac0d25ca20182fb27be2ed5398cfd89eb',
    GATE_B: '822e932fb7d9c141fdca3c9b4a1b24812a6a2d97c8abebfb8afc334779669688',
}


def load_pinned(path):
    raw = path.read_bytes()  # Scope documents only; never dereferences listed paths.
    if hashlib.sha256(raw).hexdigest() != PINS[path]:
        raise ValueError(f'scope document drift: {path.name}')
    return json.loads(raw)


def build_union(first, deps, gate_b_doc):
    if first.get('schema') != 'folego-h5-g0-quality-q0-allowed-source-candidate-r5':
        raise ValueError('unexpected Q0 scope schema')
    if deps.get('schema') != 'folego-r7-dependency-allowlist-candidate-v1':
        raise ValueError('unexpected dependency scope schema')
    if len(first.get('paths', [])) != 360 or len(deps.get('items', [])) != 46809:
        raise ValueError('candidate count changed')
    rows = {}
    for item in deps['items']:
        name = item['path']
        if name in rows or not name.startswith('node_modules/'):
            raise ValueError('duplicate/invalid dependency name')
        typ = item['type']
        if typ not in ('file', 'symlink'):
            raise ValueError('unexpected dependency type')
        row = {'path': name, 'type': typ, 'sourceRoles': ['dependency']}
        if typ == 'file':
            row.update(sizeBytes=item['size'], mode=item['mode'])
        else:
            row.update(target=item['target'], normalizedTargetPath=item['normalizedTargetPath'])
        rows[name] = row
    overlap = []
    for item in first['paths']:
        name = item['path']
        meta = item['metadata']
        if meta.get('kind') != 'regular' or meta.get('nameOnly') is not True:
            raise ValueError('Q0 row must be regular metadata-only')
        if name in rows:
            row = rows[name]
            if row['type'] != 'file' or row['sizeBytes'] != meta['sizeBytes']:
                raise ValueError('Q0/dependency metadata mismatch')
            row['sourceRoles'].append('quality-q0-r5')
            overlap.append(name)
        else:
            rows[name] = {'path': name, 'type': 'file',
                          'sizeBytes': meta['sizeBytes'],
                          'sourceRoles': ['quality-q0-r5']}
    if len(overlap) != 57 or len(rows) != 47112:
        raise ValueError('union cardinality mismatch')
    names = sorted(rows)
    regular = [rows[name] for name in names if rows[name]['type'] == 'file']
    symlinks = [rows[name] for name in names if rows[name]['type'] == 'symlink']
    regular_names = {row['path'] for row in regular}
    if len(symlinks) != 32 or any(row['normalizedTargetPath'] not in regular_names for row in symlinks):
        raise ValueError('dependency symlink target outside literal regular set')
    if gate_b_doc.get('schema') != 'folego-h5-g0-quality-gate-b-name-candidates-r5':
        raise ValueError('unexpected Gate B names schema')
    gate_b = [row['path'] for row in gate_b_doc.get('paths', [])]
    if len(gate_b) != 65 or gate_b != sorted(set(gate_b)) or any(name not in rows for name in gate_b):
        raise ValueError('Gate B literal name list mismatch')
    return {
        'schema': 'folego-h5-g0-quality-isolated-union-candidate-r2',
        'status': 'NAME_METADATA_ONLY_NO_GO_Q0_COPY',
        'packageRoot': str(ROOT),
        'sourceDocuments': [
            {'path': str(path.relative_to(ROOT)), 'sha256': PINS[path]}
            for path in (Q0, DEPS, GATE_B)
        ],
        'counts': {'q0Names': 360, 'dependencyEntries': 46809,
                   'overlapFiles': 57, 'distinctEntries': len(names),
                   'regularFiles': len(regular), 'symlinks': len(symlinks),
                   'logicalRegularBytes': sum(row['sizeBytes'] for row in regular),
                   'gateBNameCandidates': len(gate_b)},
        'selectedGateBNames': gate_b,
        'items': [rows[name] for name in names],
        'boundary': 'Names and metadata only; no listed source content was read or hashed.',
    }


def main():
    result = build_union(load_pinned(Q0), load_pinned(DEPS), load_pinned(GATE_B))
    encoded = (json.dumps(result, ensure_ascii=False, separators=(',', ':')) + '\n').encode()
    with OUT.open('xb') as file:
        file.write(encoded)
        file.flush()
    print(json.dumps({'output': str(OUT), 'counts': result['counts']}))


if __name__ == '__main__':
    main()
