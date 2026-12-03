"""Version Q0 union after R3 exact Gate B names, with no source-content reads."""

import hashlib
import json
from pathlib import Path

SCOPE = Path(__file__).resolve().parent
SOURCE = SCOPE / 'quality-isolated-union-r3.json'
OUT = SCOPE / 'quality-isolated-union-r4.json'
SOURCE_SHA256 = '1af2ee1f3bf5d8cea53c9495e0ff6f1e4b288c38f17198677a1f68fca76e837f'


def main():
    raw = SOURCE.read_bytes()  # Name/metadata document only.
    if hashlib.sha256(raw).hexdigest() != SOURCE_SHA256:
        raise ValueError('R3 union drift')
    value = json.loads(raw)
    if value.get('schema') != 'folego-h5-g0-quality-isolated-union-candidate-r3' or \
            value.get('counts', {}).get('distinctEntries') != 47112 or \
            len(value.get('selectedGateBNames', [])) != 65:
        raise ValueError('R3 union structure drift')
    value['schema'] = 'folego-h5-g0-quality-isolated-union-candidate-r4'
    value['status'] = 'R4_FD_RELATIVE_SYMLINK_SOURCE_ONLY_NO_GO_Q0_COPY'
    value['sourceUnionR3Sha256'] = SOURCE_SHA256
    value['boundary'] = ('Name/metadata-only R4 candidate; no listed Gate B or '
                         'authentication source content was read or hashed.')
    output = (json.dumps(value, ensure_ascii=False, separators=(',', ':')) + '\n').encode()
    with OUT.open('xb') as file:
        file.write(output)
        file.flush()
    print(json.dumps({'output': str(OUT), 'sha256': hashlib.sha256(output).hexdigest()}))


if __name__ == '__main__':
    main()
