'use strict';

// Local revision folego-braces-depth-v2; see adjacent attribution and manifest.
// Fixed mandatory limits: options cannot disable or increase these budgets.
const MAX_CONTAINERS = 64;
const MAX_AST_DEPTH = 65;
const MAX_VISITS = 32768;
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
  if (!Object.hasOwn(descriptor, 'value')) fail();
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
const validateQueue = queue => {
  if (!Array.isArray(queue)) fail();
  const active = new Set();
  const stack = [{ value: queue, depth: 0, entered: false, index: 0 }];
  let visits = 0;

  while (stack.length) {
    const frame = stack[stack.length - 1];
    if (!frame.entered) {
      if (frame.depth > MAX_AST_DEPTH || active.has(frame.value)) fail();
      active.add(frame.value);
      frame.entered = true;
    }

    if (frame.index < frame.value.length) {
      const key = String(frame.index++);
      const descriptor = Object.getOwnPropertyDescriptor(frame.value, key);
      if (++visits > MAX_VISITS) fail();
      if (descriptor === undefined) {
        if (key in frame.value) fail();
        continue;
      }
      if (!Object.hasOwn(descriptor, 'value')) fail();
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
};

const validateOwnData = node => {
  for (const key of ['value', 'ranges', 'commas']) {
    const value = ownData(node, key);
    if (value !== undefined || Object.hasOwn(node, key)) validateScalar(value);
  }

  const queue = ownData(node, 'queue');
  if (queue !== undefined || Object.hasOwn(node, 'queue')) validateQueue(queue);
};

const readParentFields = node => {
  const type = ownData(node, 'type');
  if (type !== undefined) validateScalar(type);
  return { type, parent: ownData(node, 'parent') };
};

// Preflight every ancestor, including external queues, before expand mutates
// any node. Legitimate parent/prev backreferences are not child cycles.
const validateParentChain = node => {
  const seen = new Set();
  let steps = 0;
  if (!isNode(node)) fail();
  while (true) {
    validateOwnData(node);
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
  while (stack.length) {
    const frame = stack[stack.length - 1];
    if (!frame.entered) {
      if (!isNode(frame.node) || frame.depth > MAX_AST_DEPTH || ++visits > MAX_VISITS || active.has(frame.node)) fail();
      validateOwnData(frame.node);
      const nodes = ownData(frame.node, 'nodes');
      if (nodes !== undefined && !Array.isArray(nodes)) fail();
      if (checkParents) validateParentChain(frame.node);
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
        if (!Object.hasOwn(descriptor, 'value')) fail();
        stack.push({ node: descriptor.value, depth: frame.depth + 1, entered: false, index: 0 });
      }
    } else {
      active.delete(frame.node);
      stack.pop();
    }
  }
};

module.exports = { MAX_CONTAINERS, fail, parent, validate };
