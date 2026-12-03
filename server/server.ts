import { STANDALONE_CONTENT_SECURITY_POLICY } from '../app/content-security-policy.ts';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { readFile, realpath, stat } from 'node:fs/promises';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BankError, createBankService } from './bank.ts';
import type { BankService } from './bank.ts';

const APP_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ORIGINS = new Set([
  'http://localhost:5178', 'http://127.0.0.1:5178',
  'http://localhost:4318', 'http://127.0.0.1:4318',
]);
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
};

function reply(response: ServerResponse, status: number, payload: unknown) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(payload));
}

function requireLocal(request: IncomingMessage) {
  const host = request.headers.host;
  // Loopback-only listen plus exact Host validation prevents browser DNS rebinding.
  if (host !== 'localhost:4318' && host !== '127.0.0.1:4318') {
    throw new BankError(403, 'Acesso permitido somente pelo endereço local do aplicativo.');
  }
  const origin = request.headers.origin;
  if (origin && !ORIGINS.has(origin)) throw new BankError(403, 'Origem não autorizada.');
  const fetchSite = request.headers['sec-fetch-site'];
  if (fetchSite === 'cross-site') throw new BankError(403, 'Requisição externa bloqueada.');
  if (request.method === 'POST' && request.headers['x-finance-app'] !== '1') {
    throw new BankError(403, 'Requisição inválida. Use o aplicativo ou a CLI documentada.');
  }
}

async function readBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  if (!request.headers['content-type']?.startsWith('application/json')) throw new BankError(415, 'Envie dados em JSON.');
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const bytes = Buffer.from(chunk);
    size += bytes.length;
    if (size > 4096) throw new BankError(413, 'A requisição excede o tamanho permitido.');
    chunks.push(bytes);
  }
  try {
    const data: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid object');
    return data as Record<string, unknown>;
  } catch {
    throw new BankError(400, 'Os dados enviados são inválidos.');
  }
}

async function serveStatic(request: IncomingMessage, response: ServerResponse, pathname: string, dist: string) {
  if (request.method !== 'GET' && request.method !== 'HEAD') throw new BankError(405, 'Método não permitido.');
  let decoded: string;
  try { decoded = decodeURIComponent(pathname); } catch { throw new BankError(400, 'Endereço inválido.'); }
  if (decoded.includes('\0') || decoded.includes('\\') || decoded.split('/').some(part => part.startsWith('.'))) {
    throw new BankError(404, 'Arquivo não encontrado.');
  }
  const distPath = await realpath(dist).catch(() => { throw new BankError(503, 'Execute npm run build para preparar a interface.'); });
  let target = resolve(distPath, `.${decoded === '/' ? '/index.html' : decoded}`);
  if (!target.startsWith(`${distPath}${sep}`)) throw new BankError(404, 'Arquivo não encontrado.');
  const exists = await stat(target).then(info => info.isFile()).catch(() => false);
  if (!exists) {
    if (extname(decoded)) throw new BankError(404, 'Arquivo não encontrado.');
    target = resolve(distPath, 'index.html');
  }
  const canonical = await realpath(target).catch(() => { throw new BankError(404, 'Arquivo não encontrado.'); });
  if (!canonical.startsWith(`${distPath}${sep}`)) throw new BankError(404, 'Arquivo não encontrado.');
  const content = await readFile(canonical);
  // The document/SPA stays fresh; exact release bytes protect cached public files.
  const cacheControl = extname(canonical) === '.html' ? 'no-store'
    : pathname === '/sw.js' ? 'no-cache'
    : decoded.startsWith('/assets/') || ['/icon.svg', '/icon-192.png', '/icon-512.png', '/manifest.webmanifest'].includes(decoded)
      ? 'public, max-age=3600' : 'no-store';
  response.writeHead(200, { 'Content-Type': TYPES[extname(canonical)] ?? 'application/octet-stream', 'Cache-Control': cacheControl });
  response.end(request.method === 'HEAD' ? undefined : content);
}

export function createAppServer(options: { bank?: BankService; dist?: string } = {}) {
  const bank = options.bank ?? createBankService({
    clientId: process.env.PLUGGY_CLIENT_ID, clientSecret: process.env.PLUGGY_CLIENT_SECRET,
    ownerFile: resolve(APP_ROOT, '.data/bank-owner.json'),
  });
  return createServer(async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('X-Frame-Options', 'DENY');
    response.setHeader('Content-Security-Policy', STANDALONE_CONTENT_SECURITY_POLICY);
    try {
      requireLocal(request);
      const origin = request.headers.origin;
      if (origin) {
        response.setHeader('Access-Control-Allow-Origin', origin);
        response.setHeader('Vary', 'Origin');
      }
      const url = new URL(request.url ?? '/', 'http://127.0.0.1:4318');
      if (url.pathname.startsWith('/api/')) {
        if (request.method === 'GET' && url.pathname === '/api/bank/status') return reply(response, 200, bank.status());
        if (request.method !== 'POST') throw new BankError(405, 'Método não permitido.');
        const body = await readBody(request);
        if (url.pathname === '/api/bank/connect-token') return reply(response, 200, await bank.connectToken());
        if (url.pathname === '/api/bank/sync') return reply(response, 200, await bank.sync(body.itemId));
        if (url.pathname === '/api/bank/disconnect') return reply(response, 200, await bank.disconnect(body.itemId));
        throw new BankError(404, 'Operação não encontrada.');
      }
      await serveStatic(request, response, url.pathname, options.dist ?? resolve(APP_ROOT, 'dist'));
    } catch (error) {
      if (response.headersSent) { response.end(); return; }
      if (error instanceof BankError) return reply(response, error.status, { message: error.message });
      reply(response, 500, { message: 'Não foi possível concluir a operação. Tente novamente.' });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const server = createAppServer();
  server.requestTimeout = 30_000;
  server.headersTimeout = 10_000;
  server.listen(4318, '127.0.0.1', () => {
    console.log('Finanças pessoais: http://127.0.0.1:4318 — acesso local.');
  });
  server.on('error', () => { console.error('Não foi possível iniciar o servidor local na porta 4318.'); process.exitCode = 1; });
}
