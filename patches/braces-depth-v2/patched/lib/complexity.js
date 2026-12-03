'use strict';

// Local revision folego-braces-depth-v2; see adjacent attribution and manifest.
// Fixed mandatory limits: options cannot disable or increase these budgets.
const MAX_CONTAINERS = 64;
const MAX_AST_DEPTH = 65;
const MAX_VISITS = 32768;
const MAX_TOTAL_VISITS = 2 * MAX_VISITS;
const MAX_PARENT_STEPS = 65;

const fail = () => {
  const error = new RangeError('Brace structure exceeds the supported complexity limit');
  error.code = 'BRACES_COMPLEXITY_LIMIT';
  throw error;
};
const isNode = node => node !== null && typeof node === 'object' && !Array.isArray(node);
const isSafeScalar = value => value === null || (typeof value !== 'object' && typeof value !== 'function');

const ownData = (node, key) => {
  const descriptor = Object.getOwnPropertyDescriptor(node, key);
  if (descriptor === undefined) {
    if (key in node) fail();
    return undefined;
  }
  if (!Object.prototype.hasOwnProperty.call(descriptor, 'value')) fail();
  return descriptor.value;
};

// AST values and numeric metadata are consumed by concatenation, truthiness and
// fill-range. Objects/functions would allow user-controlled coercion and arrays
// can hide unbounded or cyclic structures, so only primitive values are valid.
const validateScalar = value => {
  if (!isSafeScalar(value)) fail();
};

// Expand accepts pre-existing ancestor queues on direct AST input. Preserve the
// upstream semantics for finite arrays of primitive leaves, while bounding both
// depth and work and rejecting cycles before expand writes node.queue.
const validateArray = array => {
  if (!Array.isArray(array) || Object.getPrototypeOf(array) !== Array.prototype
      || Object.getOwnPropertyDescriptor(array, Symbol.iterator)
      || Object.getOwnPropertyDescriptor(array, Symbol.isConcatSpreadable)) fail();
};

const visit = work => {
  if (++work.total > MAX_TOTAL_VISITS) fail();
};

const validateQueue = (queue, work) => {
  if (work.queues.has(queue)) return;
  const active = new Set();
  const stack = [{ value: queue, depth: 0, entered: false, index: 0 }];

  while (stack.length) {
    const frame = stack[stack.length - 1];
    if (!frame.entered) {
      if (frame.depth > MAX_AST_DEPTH || active.has(frame.value)) fail();
      validateArray(frame.value);
      active.add(frame.value);
      frame.entered = true;
    }

    if (frame.index < frame.value.length) {
      const key = String(frame.index++);
      const descriptor = Object.getOwnPropertyDescriptor(frame.value, key);
      visit(work);
      if (++work.queueEntries > MAX_VISITS) fail();
      if (descriptor === undefined) {
        if (key in frame.value) fail();
        continue;
      }
      if (!Object.prototype.hasOwnProperty.call(descriptor, 'value')) fail();
      const value = descriptor.value;
      if (Array.isArray(value)) {
        stack.push({ value, depth: frame.depth + 1, entered: false, index: 0 });
      } else {
        validateScalar(value);
      }
    } else {
      active.delete(frame.value);
      stack.pop();
    }
  }
  work.queues.add(queue);
};

const validateOwnData = (node, work) => {
  for (const key of ['value', 'type', 'ranges', 'commas', 'invalid', 'dollar', 'isOpen', 'isClose', 'open', 'close']) {
    validateScalar(ownData(node, key));
  }
  if (ownData(node, 'type') === 'comma') {
    const prev = ownData(node, 'prev');
    if (prev !== undefined) {
      if (!isNode(prev)) fail();
      validateScalar(ownData(prev, 'type'));
    }
  }
  const queue = ownData(node, 'queue');
  if (queue !== undefined || Object.prototype.hasOwnProperty.call(node, 'queue')) validateQueue(queue, work);
};

const readParentFields = node => {
  const type = ownData(node, 'type');
  if (type !== undefined) validateScalar(type);
  return { type, parent: ownData(node, 'parent') };
};

// Preflight every ancestor, including external queues, before expand mutates
// any node. Legitimate parent/prev backreferences are not child cycles.
const validateParentChain = (node, work) => {
  const seen = new Set();
  let steps = 0;
  if (!isNode(node)) fail();
  while (true) {
    visit(work);
    validateOwnData(node, work);
    const fields = readParentFields(node);
    if (fields.type === 'brace' || fields.type === 'root' || !fields.parent) break;
    if (seen.has(node) || ++steps > MAX_PARENT_STEPS) fail();
    seen.add(node);
    node = fields.parent;
    if (!isNode(node)) fail();
  }
  return node;
};

// Runtime resolution intentionally does not validate queue contents. The full
// parent chain was validated in preflight, so generated queues cannot introduce
// a new post-mutation rejection in this helper.
const parent = node => {
  const seen = new Set();
  let steps = 0;
  if (!isNode(node)) fail();
  while (true) {
    const fields = readParentFields(node);
    if (fields.type === 'brace' || fields.type === 'root' || !fields.parent) break;
    if (seen.has(node) || ++steps > MAX_PARENT_STEPS) fail();
    seen.add(node);
    node = fields.parent;
    if (!isNode(node)) fail();
  }
  return node;
};

// Iterative depth-first traversal with an active-path set (shared subtrees are
// allowed, but each occurrence consumes a visit). Never enqueue a wide subtree.
const validate = (ast, checkParents = false) => {
  const active = new Set();
  const stack = [{ node: ast, depth: 0, entered: false, index: 0 }];
  let visits = 0;
  const work = { total: 0, queueEntries: 0, queues: new Set() };
  while (stack.length) {
    const frame = stack[stack.length - 1];
    if (!frame.entered) {
      if (!isNode(frame.node) || frame.depth > MAX_AST_DEPTH || ++visits > MAX_VISITS || active.has(frame.node)) fail();
      visit(work);
      if (checkParents) validateParentChain(frame.node, work);
      else validateOwnData(frame.node, work);
      const nodes = ownData(frame.node, 'nodes');
      if (nodes !== undefined) validateArray(nodes);
      frame.nodes = nodes;
      frame.entered = true;
      active.add(frame.node);
    }
    if (frame.nodes && frame.index < frame.nodes.length) {
      const key = String(frame.index++);
      const descriptor = Object.getOwnPropertyDescriptor(frame.nodes, key);
      if (descriptor === undefined) {
        if (key in frame.nodes) fail();
        stack.push({ node: undefined, depth: frame.depth + 1, entered: false, index: 0 });
      } else {
        if (!Object.prototype.hasOwnProperty.call(descriptor, 'value')) fail();
        stack.push({ node: descriptor.value, depth: frame.depth + 1, entered: false, index: 0 });
      }
    } else {
      active.delete(frame.node);
      stack.pop();
    }
  }
};

module.exports = { MAX_CONTAINERS, fail, parent, validate };
