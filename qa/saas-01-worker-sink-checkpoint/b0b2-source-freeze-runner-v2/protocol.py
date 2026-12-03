"""Exact 22-command protocol and strict output oracle for the source freeze."""

import hashlib
import re
import shlex
from pathlib import Path


ROOT = Path('/Users/pedroaugusto/Documents/Pedro/PedroHub')
SOURCE = ROOT / 'apps/folego'
SINK = SOURCE / 'qa/saas-01-worker-sink-checkpoint'
PLAN = SINK / 'ATTEMPT-5-GATE-B-SDK27-2-B0B2-SOURCE-FREEZE-PLAN-2026-12-02.md'
PLAN_QA = SINK / 'ATTEMPT-5-GATE-B-SDK27-2-B0B2-FREEZE-PLANS-QA-REVIEW-2026-12-02.md'
DESIGN = SINK / 'ATTEMPT-5-GATE-B-SDK27-2-B0B2-CLOSURE-ARCH-DESIGN-2026-12-02.md'
DESIGN_QA = SINK / 'ATTEMPT-5-GATE-B-SDK27-2-B0B2-CLOSURE-ARCH-DESIGN-QA-REVIEW-V2-2026-12-02.md'
MAPPING_QA = SINK / 'ATTEMPT-5-GATE-B-SDK-REBASE-B0B-MAPPING-QA-REVIEW-2026-12-02.md'
DOCUMENTS = (
    (PLAN, '39cbead458b24e3fe047227c3563a5a48182b9cfeb3e70bb474bd47f57f5a26d'),
    (PLAN_QA, 'db9128c2e8e5ed65b2460d8159dbec5db84bec4413f0234eede7e3945fd06901'),
    (DESIGN, '0ff8037e36ba2b8c98baa323ff01009c5cff65cf6d43e913f13ec0141f2052da'),
    (DESIGN_QA, 'daaa2b7691a27840ae08f0ff68111591ad67643abd065a58cf0b50f7ab0b3154'),
    (MAPPING_QA, 'c19f7d4ae6a76b5aa61b5c5f6d1d0e9cdb582e27d47abb0298dd7e51ae8c287a'),
)
PREFIX = ('/usr/bin/env', '-i', 'PATH=/usr/bin:/bin', 'LANG=C', 'LC_ALL=C')
FORMAT = '%HT|%N|%Y|%d|%i|%u|%p|%z|%m'
CANON = (
    str(SINK / 'native/attempt5-darwin-helper.h'),
    str(SINK / 'native/attempt5-darwin-helper.c'),
)
ALIAS = (
    str(ROOT / 'outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/native/attempt5-darwin-helper.h'),
    str(ROOT / 'outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/native/attempt5-darwin-helper.c'),
)
PARENTS = (
    '/Users', '/Users/pedroaugusto', '/Users/pedroaugusto/Documents',
    '/Users/pedroaugusto/Documents/Pedro', str(ROOT), str(ROOT / 'apps'),
    str(SOURCE), str(SOURCE / 'qa'), str(SINK), str(SINK / 'native'),
    str(ROOT / 'outputs'), str(ROOT / 'outputs/financas-pessoais'),
)
PHASE = 'GB-SDK27-2-B0B2-SOURCE-FREEZE-20261202-01'
THREAD = '01a23465-51c1-7e31-8c02-5e37892b1fc8'
MESSAGE = '01a237dd-3fd1-7443-a010-65ffebeab2e4'
TOTAL_NS = 420_000_000_000
CLEANUP_NS = 30_000_000_000
MAX_OUTPUT = 65_536
PER_COMMAND_NS = tuple(30_000_000_000 if index in (18, 19) else 15_000_000_000
                       for index in range(22))


def digest(data):
    return hashlib.sha256(data).hexdigest()


def exact_commands():
    def stat_cmd(path):
        return PREFIX + ('/usr/bin/stat', '-f', FORMAT, path)
    return tuple(
        [stat_cmd(path) for path in PARENTS]
        + [PREFIX + ('/usr/bin/realpath', path) for path in ALIAS]
        + [stat_cmd(path) for path in CANON]
        + [stat_cmd(path) for path in ALIAS]
        + [PREFIX + ('/usr/bin/shasum', '-a', '256', path) for path in CANON]
        + [stat_cmd(path) for path in CANON]
    )


def preflight_documents():
    checked = {}
    for path, expected in DOCUMENTS:
        data = path.read_bytes()
        actual = digest(data)
        if actual != expected:
            raise RuntimeError('document SHA drift: ' + path.name)
        checked[path.name] = actual
    plan = PLAN.read_text(encoding='utf-8')
    marker = '## Ordem, ambiente e comandos futuros exatos'
    if plan.count(marker) != 1:
        raise RuntimeError('plan command section missing/duplicate')
    block = plan.split(marker, 1)[1].split('```text\n', 1)[1].split('\n```', 1)[0]
    parsed = tuple(tuple(shlex.split(line)) for line in block.splitlines() if line.strip())
    if parsed != exact_commands() or len(parsed) != 22:
        raise RuntimeError('plan commands mismatch exact allowlist')
    return checked


def parse_stat(line, expected_path):
    if not line.endswith('\n') or line.count('\n') != 1:
        raise RuntimeError('stat output not one line')
    parts = line[:-1].split('|')
    if len(parts) != 9 or parts[1] != expected_path:
        raise RuntimeError('stat path/field mismatch')
    kind, path, target, dev, inode, uid, mode, size, mtime = parts
    if kind not in ('Directory', 'Regular File', 'Symbolic Link'):
        raise RuntimeError('unexpected stat kind')
    for value in (dev, inode, uid, size, mtime):
        if not re.fullmatch(r'\d+', value):
            raise RuntimeError('nondecimal stat field')
    if not re.fullmatch(r'[0-7]+', mode):
        raise RuntimeError('non-octal stat mode')
    return {'kind': kind, 'path': path, 'target': target, 'dev': dev, 'ino': inode,
            'uid': uid, 'mode': mode, 'size': int(size), 'mtime': mtime}


class SourceOracle:
    def __init__(self, owner_uid):
        self.owner_uid = str(owner_uid)
        self.parents = []
        self.canonical = {}
        self.alias = {}
        self.hashes = {}

    def check(self, index, stdout, stderr, returncode):
        if returncode != 0 or stderr:
            raise RuntimeError('command failed or stderr nonempty')
        if index < 12:
            row = parse_stat(stdout, PARENTS[index])
            if index < 11 and row['kind'] != 'Directory':
                raise RuntimeError('canonical parent not directory')
            if index == 11 and row['kind'] not in ('Directory', 'Symbolic Link'):
                raise RuntimeError('alias root invalid')
            self.parents.append(row)
            return
        if index in (12, 13):
            offset = index - 12
            if stdout != CANON[offset] + '\n':
                raise RuntimeError('alias realpath mismatch')
            return
        if index in (14, 15, 16, 17, 20, 21):
            if index in (14, 15):
                group, offset, expected = self.canonical, index - 14, CANON[index - 14]
            elif index in (16, 17):
                group, offset, expected = self.alias, index - 16, ALIAS[index - 16]
            else:
                group, offset, expected = None, index - 20, CANON[index - 20]
            row = parse_stat(stdout, expected)
            if row['kind'] != 'Regular File' or row['uid'] != self.owner_uid:
                raise RuntimeError('source kind/owner mismatch')
            if row['size'] < 1 or row['size'] > 1_048_576 or int(row['mode'], 8) & 0o022:
                raise RuntimeError('source size/mode mismatch')
            if group is None:
                if row != self.canonical[offset]:
                    raise RuntimeError('source changed after hash')
            else:
                group[offset] = row
                if index in (16, 17):
                    a, c = row, self.canonical[offset]
                    if (a['dev'], a['ino'], a['uid'], a['mode'], a['size'], a['mtime']) != (
                        c['dev'], c['ino'], c['uid'], c['mode'], c['size'], c['mtime']
                    ):
                        raise RuntimeError('alias inode/metadata mismatch')
            return
        if index in (18, 19):
            offset = index - 18
            pattern = r'([0-9a-f]{64})  ' + re.escape(CANON[offset]) + r'\n'
            found = re.fullmatch(pattern, stdout)
            if found is None:
                raise RuntimeError('hash output mismatch')
            self.hashes[offset] = found.group(1)
            return
        raise RuntimeError('unexpected command index')

