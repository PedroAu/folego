import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

test('preview invocation stays bound to the session returned by its context', async (t) => {
  const { connectorPreview } = await import(new URL('../build/connector-preview-plugin.mjs', import.meta.url).href);
  const project = await mkdtemp(join(tmpdir(), 'folego-preview-'));
  t.after(() => rm(project, { recursive: true, force: true }));
  const directory = join(project, '.sites-runtime', 'connector-preview');
  const first = randomUUID();
  const replacement = randomUUID();
  await mkdir(join(directory, first), { recursive: true });
  await mkdir(join(directory, replacement));
  const sessionFile = join(directory, 'session.json');
  const publishSession = (id: string) => writeFile(sessionFile, JSON.stringify({
    id, expiresAt: null, timeoutMs: 100, connectorIds: ['fixture'],
  }));
  await publishSession(first);

  type Middleware = (req: IncomingMessage, res: ServerResponse) => void;
  const routes = new Map<string, Middleware>();
  const http = createServer((req, res) => {
    const handler = routes.get(req.url ?? '');
    if (handler) handler(req, res);
    else { res.statusCode = 404; res.end(); }
  }).listen(0, '127.0.0.1');
  t.after(() => { http.close(); http.closeAllConnections(); });
  await once(http, 'listening');
  const address = http.address();
  assert.ok(address && typeof address === 'object');
  const plugin = connectorPreview();
  plugin.configResolved({ root: project });
  plugin.configureServer({ config: { server: { port: address.port } }, middlewares: {
    use(path: string, handler: Middleware) { routes.set(path, handler); },
  } });
  const moduleId = plugin.resolveId('virtual:sites-connector-preview');
  const source = plugin.load.call({ environment: { name: 'ssr' } }, moduleId);
  const { default: bridge } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

  const context = await bridge.getContext();
  assert.equal(context.sessionId, first);
  await publishSession(replacement);
  assert.equal((await bridge.invoke(context.sessionId, 'fixture', 'read', {})).status, 'binding_unavailable');
  assert.deepEqual(await readdir(join(directory, replacement)), []);
  assert.equal((await bridge.getContext()).sessionId, replacement);
});

test('connector protocol accepts nonempty argument and driver result records with Zod 4', async () => {
  const { invocationSchema, driverMessageSchema } = await import(new URL('../scripts/connector-preview/protocol.mjs', import.meta.url).href);
  const invocation = { connectorId: 'fixture', actionName: 'read', arguments: { limit: 2 } };
  const result = { jsonrpc: '2.0', id: randomUUID(), result: { content: [{ type: 'text', text: 'fixture' }] } };
  assert.deepEqual(invocationSchema.parse(invocation), invocation);
  assert.deepEqual(driverMessageSchema.parse(result), result);
});
