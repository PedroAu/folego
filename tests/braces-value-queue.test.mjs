import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { root, verifyUnlocked, withPatchLock } from '../scripts/braces-patch.mjs';
withPatchLock(verifyUnlocked);
const req = createRequire(import.meta.url);
const upstream = req('../patches/braces-depth-v2/upstream');
const patched = req('../node_modules/braces');
const code = 'BRACES_COMPLEXITY_LIMIT';
const message = 'Brace structure exceeds the supported complexity limit';
const reject = fn => assert.throws(fn, error => error.code === code && error.message === message);
const normalize = value => typeof value === 'bigint' ? { bigint: String(value) } : typeof value === 'symbol' ? { symbol: String(value) } : value;
function outcome(fn) { try { return { value: normalize(fn()) }; } catch (error) { return { error: error.name, message: error.message, code: error.code }; } }
const valueAst = value => ({ type: 'root', nodes: [{ type: 'text', value }] });
const queueAst = queue => ({ type: 'paren', parent: { type: 'root', queue }, nodes: [{ type: 'text', value: 'x' }] });
const nestedArray = edges => { let value = ['seed']; for (let i = 0; i < edges; i++) value = [value]; return value; };
const captureOwn = object => Reflect.ownKeys(object).map(key => [key, Object.getOwnPropertyDescriptor(object, key)]);
const assertOwnUnchanged = (object, before) => {
  assert.deepEqual(Reflect.ownKeys(object), before.map(([key]) => key));
  for (const [key, descriptor] of before) {
    const current = Object.getOwnPropertyDescriptor(object, key);
    for (const property of ['configurable', 'enumerable', 'writable', 'get', 'set']) assert.equal(current[property], descriptor[property]);
    if (Object.hasOwn(descriptor, 'value')) assert.equal(current.value, descriptor.value);
  }
};
const captureArrayGraph = rootValue => {
  const seen = new Set();
  const stack = [rootValue];
  const state = [];
  while (stack.length) {
    const value = stack.pop();
    if (!Array.isArray(value) || seen.has(value)) continue;
    seen.add(value);
    state.push([value, captureOwn(value)]);
    for (const item of value) if (Array.isArray(item)) stack.push(item);
  }
  return state;
};
const assertArrayGraphUnchanged = state => { for (const [array, before] of state) assertOwnUnchanged(array, before); };

for (const target of ['value-deep', 'value-cycle', 'queue-deep', 'queue-cycle', 'ranges-deep', 'ranges-cycle', 'commas-deep', 'commas-cycle']) {
    for (const api of target.startsWith('value') ? ['compile', 'expand', 'stringify'] : target.startsWith('queue') ? ['expand'] : ['compile', 'expand']) {
      test(`patched only: ${target}/${api} rejects in finite 5s/96MB subprocess`, () => {
      const astSource = target.startsWith('value') ? "{type:'root',nodes:[{type:'text',value:a}]}" : target.startsWith('queue') ? "{type:'paren',parent:{type:'root',queue:[a]},nodes:[{type:'text',value:'x'}]}" : `{type:'root',nodes:[{type:'brace',open:true,close:true,ranges:${target.startsWith('ranges') ? 'a' : '0'},commas:${target.startsWith('commas') ? 'a' : '0'},nodes:[{type:'text',value:'x'}]}]}`;
      const program = `const b=require('./node_modules/braces');let a=[];if(${JSON.stringify(target)}.endsWith('cycle'))a.push(a);else for(let i=0;i<12000;i++)a=[a];const ast=${astSource};try{b.${api}(ast);console.log(JSON.stringify({target:${JSON.stringify(target)},api:${JSON.stringify(api)},returned:true}));process.exitCode=2}catch(e){console.log(JSON.stringify({target:${JSON.stringify(target)},api:${JSON.stringify(api)},code:e.code,name:e.name,message:e.message}));process.exitCode=e.code==='${code}'?0:3}`;
      const result = spawnSync(process.execPath, ['--max-old-space-size=96', '-e', program], { cwd: root, timeout: 5000, encoding: 'utf8', env: { PATH: process.env.PATH } });
      console.log(JSON.stringify({ target, api, status: result.status, signal: result.signal, error: result.error?.code, stdout: result.stdout.trim(), stderr: result.stderr.trim() }));
      assert.equal(result.status, 0, JSON.stringify(result));
      assert.equal(result.signal, null);
      assert.equal(result.error, undefined);
      assert.deepEqual({ code: JSON.parse(result.stdout).code, message: JSON.parse(result.stdout).message }, { code, message });
      });
    }
  }

test('differential shallow AST: primitive values and legitimate nested external queues retain upstream output', () => {
  let comparisons = 0;
  for (const value of [undefined, null, '', 'a', 0, 42, -1.5, false, true, 1n, Symbol.for('synthetic')]) {
    for (const api of ['compile', 'expand', 'stringify']) {
      assert.deepEqual(outcome(() => patched[api](valueAst(value))), outcome(() => upstream[api](valueAst(value))), `${api}:${String(value)}`);
      comparisons++;
    }
  }
  for (const field of ['ranges', 'commas']) for (const value of [undefined, null, '', '0', '1', 0, 1, false, true, 1n, Symbol.for('metadata')]) {
    for (const api of ['compile', 'expand', 'stringify']) {
      const fresh = () => ({ type: 'root', nodes: [{ type: 'brace', open: true, close: true, [field]: value, nodes: [{ type: 'text', value: 'x' }] }] });
      assert.deepEqual(outcome(() => patched[api](fresh())), outcome(() => upstream[api](fresh())), `${api}:${field}:${String(value)}`);
      comparisons++;
    }
  }
  for (const queue of [[], ['a'], [['a', 'b']], ['a', ['b', ['c']]], [null, undefined, 1, false], [[], ['a']]]) {
    const fresh = () => structuredClone(queue);
    assert.deepEqual(outcome(() => patched.expand(queueAst(fresh()))), outcome(() => upstream.expand(queueAst(fresh()))));
    comparisons++;
  }
  console.log(JSON.stringify({ shallowValueQueueComparisons: comparisons }));
});

test('direct APIs: reject executable/coercible object values/queue leaves before any input mutation', () => {
  for (const api of ['compile', 'expand', 'stringify']) {
    const direct = req(`../node_modules/braces/lib/${api}.js`);
    for (const value of [{}, [], () => 'x']) {
      const ast = valueAst(value);
      reject(() => direct(ast));
      assert.equal(Object.hasOwn(ast, 'queue'), false);
      assert.equal(Object.hasOwn(ast.nodes[0], 'queue'), false);
    }
  }
  for (const leaf of [{}, () => 'x']) {
    const queue = [[leaf]];
    const ast = queueAst(queue);
    reject(() => patched.expand(ast));
    assert.equal(Object.hasOwn(ast, 'queue'), false);
    assert.equal(ast.parent.queue, queue);
    assert.equal(queue.length, 1);
    assert.equal(queue[0][0], leaf);
  }
});

test('preflight rejects deep and inherited/accessor semantic data before mutation or getter execution', () => {
  const deep = () => {
    let value = [];
    for (let i = 0; i < 66; i++) value = [value];
    return value;
  };

  for (const api of ['compile', 'expand', 'stringify']) {
    const direct = req(`../node_modules/braces/lib/${api}.js`);
    const ast = valueAst(deep());
    reject(() => direct(ast));
    assert.equal(Object.hasOwn(ast, 'queue'), false);
    assert.equal(Object.hasOwn(ast.nodes[0], 'queue'), false);

    const inheritedNode = Object.assign(Object.create({ value: deep() }), { type: 'text' });
    const inheritedAst = { type: 'root', nodes: [inheritedNode] };
    reject(() => direct(inheritedAst));
    assert.equal(Object.hasOwn(inheritedAst, 'queue'), false);
    assert.equal(Object.hasOwn(inheritedNode, 'queue'), false);

    let getterReads = 0;
    const accessorNode = { type: 'text' };
    Object.defineProperty(accessorNode, 'value', { enumerable: true, get() { getterReads++; return 'secret-marker'; } });
    const accessorAst = { type: 'root', nodes: [accessorNode] };
    reject(() => direct(accessorAst));
    assert.equal(getterReads, 0);
    assert.equal(Object.hasOwn(accessorAst, 'queue'), false);
    assert.equal(Object.hasOwn(accessorNode, 'queue'), false);
  }

  const queue = deep();
  const ast = queueAst(queue);
  reject(() => patched.expand(ast));
  assert.equal(Object.hasOwn(ast, 'queue'), false);
  assert.equal(ast.parent.queue, queue);

  const inheritedParent = Object.assign(Object.create({ queue: deep() }), { type: 'root' });
  const inheritedQueueAst = { type: 'paren', parent: inheritedParent, nodes: [{ type: 'text', value: 'x' }] };
  reject(() => patched.expand(inheritedQueueAst));
  assert.equal(Object.hasOwn(inheritedQueueAst, 'queue'), false);
  assert.equal(Object.hasOwn(inheritedParent, 'queue'), false);

  let queueGetterReads = 0;
  const accessorParent = { type: 'root' };
  Object.defineProperty(accessorParent, 'queue', { enumerable: true, get() { queueGetterReads++; return [['secret-marker']]; } });
  const accessorQueueAst = { type: 'paren', parent: accessorParent, nodes: [{ type: 'text', value: 'x' }] };
  reject(() => patched.expand(accessorQueueAst));
  assert.equal(queueGetterReads, 0);
  assert.equal(Object.hasOwn(accessorQueueAst, 'queue'), false);

  let queueLeafReads = 0;
  const accessorQueue = [];
  Object.defineProperty(accessorQueue, '0', { enumerable: true, get() { queueLeafReads++; return 'secret-marker'; } });
  const accessorLeafAst = queueAst(accessorQueue);
  reject(() => patched.expand(accessorLeafAst));
  assert.equal(queueLeafReads, 0);
  assert.equal(Object.hasOwn(accessorLeafAst, 'queue'), false);

  let childReads = 0;
  const accessorNodes = [];
  Object.defineProperty(accessorNodes, '0', { enumerable: true, get() { childReads++; return { type: 'text', value: 'secret-marker' }; } });
  const accessorChildAst = { type: 'root', nodes: accessorNodes };
  reject(() => patched.compile(accessorChildAst));
  assert.equal(childReads, 0);
  assert.equal(Object.hasOwn(accessorChildAst, 'queue'), false);
});

test('queue budgets use child edges 65/66 and flat entries 32768/32769 exactly', () => {
  const depth65 = nestedArray(65);
  const acceptedDepth = queueAst(depth65);
  assert.deepEqual(patched.expand(acceptedDepth), ['seedx']);

  const depth66 = nestedArray(66);
  const rejectedDepth = queueAst(depth66);
  const depthState = captureArrayGraph(depth66);
  const depthAstState = captureOwn(rejectedDepth);
  const depthParentState = captureOwn(rejectedDepth.parent);
  reject(() => patched.expand(rejectedDepth));
  assertOwnUnchanged(rejectedDepth, depthAstState);
  assertOwnUnchanged(rejectedDepth.parent, depthParentState);
  assertArrayGraphUnchanged(depthState);

  const width32768 = Array(32768).fill('a');
  const acceptedWidth = queueAst(width32768);
  const widthResult = patched.expand(acceptedWidth);
  assert.equal(widthResult.length, 32768);
  assert.equal(widthResult.at(-1), 'ax');

  const width32769 = Array(32769).fill('a');
  const rejectedWidth = queueAst(width32769);
  const widthState = captureArrayGraph(width32769);
  const widthAstState = captureOwn(rejectedWidth);
  const widthParentState = captureOwn(rejectedWidth.parent);
  reject(() => patched.expand(rejectedWidth));
  assertOwnUnchanged(rejectedWidth, widthAstState);
  assertOwnUnchanged(rejectedWidth.parent, widthParentState);
  assertArrayGraphUnchanged(widthState);
});

test('value/ranges/commas/queue rejection is preflight-only and preserves every supplied object', () => {
  for (const field of ['value', 'ranges', 'commas', 'queue']) {
    for (const api of ['compile', 'expand', 'stringify']) {
      const payload = nestedArray(66);
      const node = { type: field === 'value' ? 'text' : 'brace', open: true, close: true, nodes: [{ type: 'text', value: 'x' }], [field]: payload };
      const ast = { type: 'root', nodes: [node] };
      const astState = captureOwn(ast);
      const nodeState = captureOwn(node);
      const childState = captureOwn(node.nodes[0]);
      const payloadState = captureArrayGraph(payload);
      reject(() => patched[api](ast));
      assertOwnUnchanged(ast, astState);
      assertOwnUnchanged(node, nodeState);
      assertOwnUnchanged(node.nodes[0], childState);
      assertArrayGraphUnchanged(payloadState);
    }
  }
});

test('all semantic fields reject inherited data and accessors without reading getters', () => {
  for (const field of ['value', 'ranges', 'commas', 'queue']) {
    for (const api of ['compile', 'expand', 'stringify']) {
      const inheritedNode = Object.assign(Object.create({ [field]: nestedArray(66) }), { type: 'text', nodes: [] });
      const inheritedAst = { type: 'root', nodes: [inheritedNode] };
      reject(() => patched[api](inheritedAst));
      assert.equal(Object.hasOwn(inheritedNode, field), false);
      assert.equal(Object.hasOwn(inheritedAst, 'queue'), false);

      let getterReads = 0;
      const accessorNode = { type: 'text', nodes: [] };
      Object.defineProperty(accessorNode, field, { enumerable: true, get() { getterReads++; return nestedArray(66); } });
      const accessorAst = { type: 'root', nodes: [accessorNode] };
      reject(() => patched[api](accessorAst));
      assert.equal(getterReads, 0);
      assert.equal(Object.hasOwn(accessorAst, 'queue'), false);
    }
  }
});

test('large queues generated by expand are not revalidated after the preflight', () => {
  const pattern = '{a,b}'.repeat(16);
  const result = patched.expand(pattern);
  assert.equal(result.length, 65536);
  assert.equal(result[0], 'a'.repeat(16));
  assert.equal(result.at(-1), 'b'.repeat(16));
});

test('direct AST rejects executable flags and nonstandard child iterators before reading them', () => {
  for (const api of ['compile', 'expand', 'stringify']) {
    let invoked = false;
    const ast = valueAst('x');
    Object.defineProperty(ast.nodes[0], 'invalid', { get() { invoked = true; return false; } });
    reject(() => patched[api](ast, { escapeInvalid: true }));
    const other = valueAst('x');
    other.nodes[Symbol.iterator] = function* () { invoked = true; yield other.nodes[0]; };
    reject(() => patched[api](other));
    assert.equal(invoked, false);
  }
});

test('explicit queues share a budget and only expand follows parent queues', () => {
  const first = { type: 'text', value: 'x', queue: Array(18000).fill('x') };
  const second = { type: 'text', value: 'y', queue: Array(18000).fill('y') };
  const ast = { type: 'root', nodes: [first, second] };
  for (const api of ['expand', 'compile', 'stringify']) reject(() => patched[api](ast));
  assert.equal(first.queue.length, 18000);
  assert.equal(second.queue.length, 18000);
  const ancestorOnly = { type: 'paren', nodes: [{ type: 'text', value: 'x' }], parent: { type: 'root', queue: Array(32769) } };
  assert.equal(patched.compile(ancestorOnly), 'x');
  assert.equal(patched.stringify(ancestorOnly), 'x');
  reject(() => patched.expand(ancestorOnly));
});
