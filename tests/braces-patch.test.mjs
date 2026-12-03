import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, unlinkSync, cpSync, rmSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { root, verifyUnlocked, withPatchLock } from '../scripts/braces-patch.mjs';
// Refuse to run the known regression if the patch is absent or altered.
withPatchLock(verifyUnlocked);
const req = createRequire(import.meta.url);
const upstream = req('../patches/braces-depth-v2/upstream');
const patched = req('../node_modules/braces');
const code = 'BRACES_COMPLEXITY_LIMIT';
const reject = fn => assert.throws(fn, error => error.code === code && !/Maximum call stack|x{20}/.test(error.message));
const nested = (n, open = '{', close = '}') => open.repeat(n) + 'x' + close.repeat(n);
const normalize = value => value && typeof value === 'object' ? Array.isArray(value) ? value.map(normalize) : Object.fromEntries(Object.entries(value).filter(([key]) => !['parent', 'prev'].includes(key)).map(([key, item]) => [key, normalize(item)])) : value;
function outcome(fn) { try { return { value: normalize(fn()) }; } catch (error) { return { error: error.name, message: error.message }; } }

let differentialCases = 0;
test('differential: all APIs, deterministic shallow corpus and existing options', () => {
  const patterns = ['', 'plain', 'a,b', '{}', '{,}', '{a,b}', '{a,a,b}', '{a,,b}', 'pre{a,b}post', '{a,{b,c}}', '{{a,b},c}', '{', '}', '{a', 'a}', '{a,b', '${a,b}', '$foo{a,b}', '"{a,b}"', "'{a,b}'", '`{a,b}`', '\\{a,b\\}', '{a\\,b,c}', '[{a,b}]', '[a\\]b]{x,y}', '(a{b,c})', '(a,b)', '{1..5}', '{5..1}', '{01..05}', '{-03..03}', '{1..9..2}', '{a..f}', '{f..a..2}', '{a..z..3}', '{a..}', '{a..b,c}', '{x,{1..3},y}', '{a,b}{1,2}'];
  for (let i = 0; i < 64; i++) patterns.push(`p${i}{a,${i % 5},${i % 3 === 0 ? '{x,y}' : 'z'}}s`);
  const opts = [{}, { expand: true }, { noempty: true }, { nodupes: true }, { noempty: true, nodupes: true }, { escapeInvalid: true }, { keepEscaping: true }, { keepQuotes: true }, { rangeLimit: 3 }, { rangeLimit: false }, { maxLength: 5 }, { maxLength: Infinity }, { expand: true, noempty: true, nodupes: true }];
  for (const input of patterns) for (const options of opts) {
    for (const api of ['main', 'create', 'parse', 'compile', 'expand', 'stringify']) {
      const invoke = library => api === 'main' ? library(input, options) : ['compile', 'stringify'].includes(api) ? library[api](library.parse(input, options), options) : library[api](input, options);
      assert.deepEqual(outcome(() => invoke(patched)), outcome(() => invoke(upstream)), `${api}: ${JSON.stringify(input)} ${JSON.stringify(options)}`);
      differentialCases++;
    }
  }
  for (const api of ['parse', 'compile', 'expand']) {
    const input = 'x'.repeat(10001);
    assert.deepEqual(outcome(() => patched[api](input)), outcome(() => upstream[api](input)));
    differentialCases++;
  }
  console.log(JSON.stringify({ differentialCases }));
});

test('parser: exact brace, paren, mixed and unbalanced boundaries; lexical structures', () => {
  for (const n of [63, 64, 65]) {
    for (const [open, close] of [['{','}'], ['(',')'], ['{(',')}']]) {
      const count = open.length * n;
      const input = nested(n, open, close);
      for (const api of ['parse', 'compile', 'expand']) {
        if (count > 64) reject(() => patched[api](input, { maxDepth: Infinity, maxLength: Infinity }));
        else assert.doesNotThrow(() => patched[api](input));
      }
    }
    for (const open of ['{', '(']) {
      if (n > 64) reject(() => patched.parse(open.repeat(n) + 'x'));
      else assert.doesNotThrow(() => patched.parse(open.repeat(n) + 'x'));
    }
  }
  for (const n of [63, 64, 65]) {
    const opens = Array.from({ length: n }, (_, i) => i % 2 ? '(' : '{');
    const input = opens.join('') + 'x' + [...opens].reverse().map(ch => ch === '{' ? '}' : ')').join('');
    if (n > 64) reject(() => patched.parse(input));
    else assert.doesNotThrow(() => patched.parse(input));
  }
  for (const input of ['\\{'.repeat(100), '"' + '{'.repeat(100) + '"', '[' + '{'.repeat(100) + ']', nested(63) + '..a,b']) assert.doesNotThrow(() => patched.parse(input));
  reject(() => patched.parse('{'.repeat(65) + '..x,y'));
  for (const n of [63, 64]) {
    const input = '{'.repeat(n) + 'a,b' + '}'.repeat(n);
    assert.deepEqual(patched.expand(input), upstream.expand(input));
    const parens = '('.repeat(n - 1) + '{a,b}' + ')'.repeat(n - 1);
    assert.deepEqual(patched.expand(parens), upstream.expand(parens));
  }
});

function ast(depth) {
  const rootNode = { type: 'root', nodes: [] };
  let current = rootNode;
  for (let i = 1; i <= depth; i++) {
    const child = i === depth ? { type: 'text', value: 'x' } : { type: 'paren', nodes: [] };
    child.parent = current;
    current.nodes.push(child);
    current = child;
  }
  return rootNode;
}
test('AST: direct lib APIs, child depth, visit budget, shared subtrees, cycles, shape, parent budget', () => {
  for (const api of ['compile', 'expand', 'stringify']) {
    const direct = req(`../node_modules/braces/lib/${api}.js`);
    assert.doesNotThrow(() => direct(ast(65)));
    reject(() => direct(ast(66)));
    for (const nodes of [null, {}, [null], [undefined], [1], [[]]]) reject(() => direct({ type: 'root', nodes }));
    const cyclic = { type: 'root', nodes: [] }; cyclic.nodes.push(cyclic); reject(() => direct(cyclic));
    let shared = { type: 'text', value: 'x' };
    for (let i = 0; i < 16; i++) shared = { type: 'paren', nodes: [shared, shared] };
    reject(() => direct({ type: 'root', nodes: [shared] }));
    const leaf = { type: 'text', value: 'x' };
    assert.doesNotThrow(() => direct({ type: 'root', nodes: Array(32767).fill(leaf) }));
    reject(() => direct({ type: 'root', nodes: Array(32768).fill(leaf) }));
    assert.doesNotThrow(() => direct(patched.parse('a{b,c}d')));
  }
  const expand = req('../node_modules/braces/lib/expand.js');
  const parentChain = steps => {
    const node = { type: 'paren', nodes: [] }; let p = node;
    for (let i = 0; i < steps; i++) { p.parent = { type: i === steps - 1 ? 'root' : 'paren', nodes: [], queue: [] }; p = p.parent; }
    return node;
  };
  assert.doesNotThrow(() => expand(parentChain(65)));
  reject(() => expand(parentChain(66)));
  const cycle = { type: 'paren', nodes: [] }; cycle.parent = cycle; reject(() => expand(cycle));
  // A legitimate subtree retains its parent and must remain usable by stringify.
  const parsed = patched.parse('a{b,c}d'); assert.equal(patched.stringify(parsed.nodes[2]), '{b,c}');
});

test('known regression: patched only, 9999 chars / 4999 levels, bounded subprocess', () => {
  for (const api of ['compile', 'expand', 'parse']) {
    const program = `const b=require('./node_modules/braces');try{b.${api}('{'.repeat(4999)+'x'+'}'.repeat(4999));process.exit(2)}catch(e){console.log(JSON.stringify({code:e.code,name:e.name,chars:9999,depth:4999}));process.exit(e.code==='${code}'?0:3)}`;
    const result = spawnSync(process.execPath, ['--max-old-space-size=96', '-e', program], { cwd: root, timeout: 5000, encoding: 'utf8', env: { PATH: process.env.PATH } });
    assert.equal(result.status, 0, JSON.stringify(result)); assert.equal(result.signal, null); assert.equal(result.error, undefined); assert.equal(JSON.parse(result.stdout).code, code); assert.equal(result.stderr, '');
    console.log(JSON.stringify({ api, ...JSON.parse(result.stdout) }));
  }
});

test('effective path: micromatch and actual dynamic-import fast-glob enumeration and rejection', () => {
  const verified = withPatchLock(verifyUnlocked);
  const mm = createRequire(verified.effective.fastGlob)(verified.effective.micromatch);
  const fg = req(verified.effective.fastGlob);
  assert.deepEqual(mm.braces('a{b,c}', { expand: true }), ['ab', 'ac']);
  reject(() => mm.braces(nested(65), { expand: true }));
  const fixture = path.join(root, '.braces-glob-fixture'); mkdirSync(fixture, { recursive: true });
  try {
    for (const name of ['a.js', 'b.js', 'c.txt']) writeFileSync(path.join(fixture, name), 'module.exports = 1;\n');
    assert.deepEqual(fg.sync('{a,b}.js', { cwd: fixture }).sort(), ['a.js', 'b.js']);
    reject(() => fg.sync(nested(65), { cwd: fixture }));
  } finally { rmSync(fixture, { recursive: true, force: true }); }
  console.log(JSON.stringify(verified));
});

test('installation guard: idempotence, absent/corrupt/partial/unknown rejection and lock', () => {
  const cli = args => spawnSync(process.execPath, ['scripts/braces-patch.mjs', ...args], { cwd: root, timeout: 10000, encoding: 'utf8', env: { PATH: process.env.PATH } });
  const before = JSON.stringify(withPatchLock(verifyUnlocked));
  assert.equal(cli(['apply']).status, 0); assert.equal(cli(['apply']).status, 0);
  assert.equal(JSON.stringify(withPatchLock(verifyUnlocked)), before);
  const target = path.join(root, 'node_modules/braces');
  const saved = path.join(root, '.braces-guard-saved'); cpSync(target, saved, { recursive: true });
  const restore = () => { rmSync(target, { recursive: true, force: true }); cpSync(saved, target, { recursive: true }); };
  try {
    rmSync(target, { recursive: true }); cpSync(path.join(root, 'patches/braces-depth-v2/upstream'), target, { recursive: true });
    assert.notEqual(cli(['verify']).status, 0);
    const absent = spawnSync(process.execPath, ['scripts/braces-entry.mjs', 'lint'], { cwd: root, timeout: 10000, encoding: 'utf8' });
    assert.notEqual(absent.status, 0); assert.match(absent.stderr, /patch absent/);
    assert.equal(cli(['apply']).status, 0); assert.equal(cli(['verify']).status, 0);
    writeFileSync(path.join(target, 'lib/parse.js'), 'corrupt'); assert.notEqual(cli(['apply']).status, 0); assert.notEqual(cli(['verify']).status, 0); restore();
    unlinkSync(path.join(target, 'lib/complexity.js')); assert.notEqual(cli(['apply']).status, 0); restore();
    const pkg = JSON.parse(readFileSync(path.join(target, 'package.json'), 'utf8')); pkg.version = '3.0.4'; writeFileSync(path.join(target, 'package.json'), JSON.stringify(pkg)); assert.notEqual(cli(['apply']).status, 0); restore();
    mkdirSync(path.join(root, '.braces-depth-v2.lock')); try { assert.notEqual(cli(['verify']).status, 0); } finally { rmSync(path.join(root, '.braces-depth-v2.lock'), { recursive: true }); }
  } finally { restore(); rmSync(saved, { recursive: true }); }
});
