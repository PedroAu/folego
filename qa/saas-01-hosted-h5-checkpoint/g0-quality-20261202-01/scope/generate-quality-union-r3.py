"""Bind the exact 65 Gate B names to the name-only R3 quality union."""

import hashlib
import json
from pathlib import Path

SCOPE = Path(__file__).resolve().parent
R2 = SCOPE / 'quality-isolated-union-r2.json'
GATE_B = SCOPE / 'gate-b-name-candidates-R5.json'
OUT = SCOPE / 'quality-isolated-union-r3.json'
PINS = {
    R2: 'e38d96a827954d9a9d27c4bc8ece1eb054d4c2ec67a552c3b76128c1758d826a',
    GATE_B: '822e932fb7d9c141fdca3c9b4a1b24812a6a2d97c8abebfb8afc334779669688',
}


def pinned_json(path):
    raw = path.read_bytes()  # Only name/metadata documents are read.
    if hashlib.sha256(raw).hexdigest() != PINS[path]:
        raise ValueError(f'candidate document drift: {path.name}')
    return json.loads(raw)


def build():
    previous = pinned_json(R2)
    gate_b = pinned_json(GATE_B)
    if previous.get('schema') != 'folego-h5-g0-quality-isolated-union-candidate-r2' or \
            gate_b.get('schema') != 'folego-h5-g0-quality-gate-b-name-candidates-r5':
        raise ValueError('unexpected source schema')
    literal = [row['path'] for row in gate_b['paths']]
    names = [row['path'] for row in previous['items']]
    if len(literal) != 65 or literal != sorted(set(literal)) or \
            literal != previous['selectedGateBNames'] or \
            not set(literal).issubset(names) or len(names) != 47112:
        raise ValueError('literal Gate B set or union cardinality changed')
    result = dict(previous)
    result['schema'] = 'folego-h5-g0-quality-isolated-union-candidate-r3'
    result['status'] = 'EXACT_GATE_B_NAME_SET_BOUND_NO_GO_Q0_COPY'
    result['exactGateBNameSource'] = {
        'path': str(GATE_B), 'sha256': PINS[GATE_B],
        'count': len(literal),
    }
    result['sourceUnionR2Sha256'] = PINS[R2]
    result['boundary'] = ('Exact 65 Gate B names bound to pinned name document; '
                          'no listed source content was read or hashed.')
    return result


def main():
    raw = (json.dumps(build(), ensure_ascii=False, separators=(',', ':')) + '\n').encode()
    with OUT.open('xb') as file:
        file.write(raw)
        file.flush()
    print(json.dumps({'output': str(OUT), 'sha256': hashlib.sha256(raw).hexdigest()}))


if __name__ == '__main__':
    main()
