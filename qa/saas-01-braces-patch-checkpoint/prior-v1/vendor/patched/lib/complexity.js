'use strict';

// Local revision folego-braces-depth-v1; see adjacent attribution and manifest.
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

// Follow only the same ancestor edges used by expand; legitimate parent/prev
// backreferences are not children and must not be treated as AST cycles.
const parent = node => {
  const seen = new Set();
  let steps = 0;
  if (!isNode(node)) fail();
  while (node.type !== 'brace' && node.type !== 'root' && node.parent) {
    if (seen.has(node) || ++steps > MAX_PARENT_STEPS) fail();
    seen.add(node);
    node = node.parent;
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
      const nodes = frame.node.nodes;
      if (nodes !== undefined && !Array.isArray(nodes)) fail();
      if (checkParents) parent(frame.node);
      frame.nodes = nodes;
      frame.entered = true;
      active.add(frame.node);
    }
    if (frame.nodes && frame.index < frame.nodes.length) {
      stack.push({ node: frame.nodes[frame.index++], depth: frame.depth + 1, entered: false, index: 0 });
    } else {
      active.delete(frame.node);
      stack.pop();
    }
  }
};

module.exports = { MAX_CONTAINERS, fail, parent, validate };
