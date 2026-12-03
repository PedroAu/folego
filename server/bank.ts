import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';

type JsonObject = Record<string, unknown>;
export type BankTransaction = {
  id: string;
  description: string;
  amountCents: number;
  type: 'income' | 'expense';
  date: string;
  category: 'Importado';
  source: 'bank';
  accountId: string;
};
export type BankAccount = { id: string; name: string; type: string; currencyCode: string };
type BankOptions = {
  clientId?: string;
  clientSecret?: string;
  ownerFile: string;
  fetch?: typeof globalThis.fetch;
  now?: () => number;
};

export class BankError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const UUID = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;
const PROVIDER = 'https://api.pluggy.ai';
const MAX_PAGES = 200;
function object(value: unknown): JsonObject {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new BankError(502, 'O provedor retornou um formato inesperado. Tente novamente.');
  }
  return value as JsonObject;
}
function results(value: JsonObject): JsonObject[] {
  if (!Array.isArray(value.results)) throw new BankError(502, 'A lista bancária retornada é inválida.');
  return value.results.map(object);
}
function safeId(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-z\d_-]{1,128}$/i.test(value)) {
    throw new BankError(502, 'O identificador bancário retornado é inválido.');
  }
  return value;
}
export function validateItemId(value: unknown): string {
  if (typeof value !== 'string' || !UUID.test(value)) {
    throw new BankError(400, 'Informe um identificador de conexão válido.');
  }
  return value;
}

/** A local, single-owner reader. No payment or investment execution endpoints. */
export function createBankService(options: BankOptions) {
  const request = options.fetch ?? globalThis.fetch;
  const now = options.now ?? Date.now;
  let key: { value: string; expiresAt: number } | undefined;
  let keyRequest: Promise<string> | undefined;
  let ownerRequest: Promise<string> | undefined;
  const configured = Boolean(options.clientId?.trim() && options.clientSecret?.trim());

  async function owner(): Promise<string> {
    if (!ownerRequest) {
      ownerRequest = (async () => {
        await mkdir(dirname(options.ownerFile), { recursive: true, mode: 0o700 });
        try {
          const saved = object(JSON.parse(await readFile(options.ownerFile, 'utf8')));
          if (typeof saved.clientUserId !== 'string' || !UUID.test(saved.clientUserId)) {
            throw new Error('Invalid owner file');
          }
          await chmod(options.ownerFile, 0o600);
          return saved.clientUserId;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
            throw new BankError(500, 'Não foi possível ler o vínculo local das contas. Preserve .data/bank-owner.json.');
          }
          const clientUserId = randomUUID();
          try {
            await writeFile(options.ownerFile, JSON.stringify({ clientUserId }), { mode: 0o600, flag: 'wx' });
          } catch (writeError) {
            if ((writeError as NodeJS.ErrnoException).code === 'EEXIST') {
              const saved = object(JSON.parse(await readFile(options.ownerFile, 'utf8')));
              if (typeof saved.clientUserId === 'string' && UUID.test(saved.clientUserId)) return saved.clientUserId;
            }
            throw new BankError(500, 'Não foi possível salvar o vínculo local das contas.');
          }
          return clientUserId;
        }
      })();
    }
    return ownerRequest;
  }

  async function transport(path: string, init: RequestInit = {}): Promise<JsonObject> {
    let response: Response;
    try {
      response = await request(`${PROVIDER}${path}`, { ...init, redirect: 'error', signal: AbortSignal.timeout(15_000) });
    } catch {
      throw new BankError(502, 'Não foi possível acessar o provedor bancário. Verifique a internet e tente novamente.');
    }
    if (!response.ok) {
      if (response.status === 404) throw new BankError(404, 'Conexão não encontrada ou removida. Conecte a conta novamente.');
      if (response.status === 429) throw new BankError(429, 'O provedor atingiu o limite de consultas. Tente mais tarde.');
      if (response.status === 401 || response.status === 403) {
        throw new BankError(502, 'O provedor recusou o acesso. Verifique credenciais, permissões e consentimento.');
      }
      throw new BankError(502, 'O provedor não concluiu a consulta. Tente novamente mais tarde.');
    }
    if (response.status === 204) return {};
    try {
      return object(await response.json());
    } catch {
      throw new BankError(502, 'O provedor retornou uma resposta inválida.');
    }
  }

  async function apiKey(): Promise<string> {
    if (!configured) throw new BankError(503, 'Configure PLUGGY_CLIENT_ID e PLUGGY_CLIENT_SECRET no servidor para conectar contas.');
    if (key && key.expiresAt > now()) return key.value;
    if (!keyRequest) {
      keyRequest = (async () => {
        const data = await transport('/auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ clientId: options.clientId, clientSecret: options.clientSecret }),
        });
        if (typeof data.apiKey !== 'string' || !data.apiKey) throw new BankError(502, 'O provedor não emitiu a autorização do servidor.');
        key = { value: data.apiKey, expiresAt: now() + 110 * 60 * 1000 };
        return data.apiKey;
      })().finally(() => { keyRequest = undefined; });
    }
    return keyRequest;
  }
  async function api(path: string, method = 'GET', body?: JsonObject): Promise<JsonObject> {
    const apiKeyValue = await apiKey();
    return transport(path, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-API-KEY': apiKeyValue },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  }
  async function listByPage(path: string): Promise<JsonObject[]> {
    const collected: JsonObject[] = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      const data = await api(`${path}${path.includes('?') ? '&' : '?'}page=${page}&pageSize=500`);
      collected.push(...results(data));
      if (data.totalPages === 0 && collected.length === 0) return collected;
      if (!Number.isInteger(data.totalPages) || (data.totalPages as number) < page) {
        throw new BankError(502, 'A paginação bancária retornada é inválida.');
      }
      if (page === data.totalPages) return collected;
    }
    throw new BankError(502, 'O histórico excede o limite desta versão. Nenhuma importação foi concluída.');
  }
  async function ownedItem(itemId: string): Promise<JsonObject> {
    const [item, clientUserId] = await Promise.all([api(`/items/${itemId}`), owner()]);
    if (item.id !== itemId || item.clientUserId !== clientUserId) {
      throw new BankError(403, 'Esta conexão não pertence a esta instalação do aplicativo.');
    }
    const connector = object(item.connector);
    if (connector.isOpenFinance !== true || connector.isSandbox !== false || connector.country !== 'BR') {
      throw new BankError(403, 'Esta versão aceita somente contas brasileiras pelo Open Finance.');
    }
    return item;
  }

  return {
    status: () => ({ configured }),
    async connectToken() {
      const connectors = await listByPage('/connectors?countries=BR&isOpenFinance=true&sandbox=false');
      const connectorIds = connectors
        .filter(c => c.isOpenFinance === true && c.isSandbox === false && c.country === 'BR' && Number.isInteger(c.id))
        .map(c => c.id as number);
      if (!connectorIds.length) throw new BankError(503, 'Não há bancos Open Finance habilitados nesta configuração do provedor.');
      const data = await api('/connect_token', 'POST', {
        options: { clientUserId: await owner(), avoidDuplicates: true },
      });
      if (typeof data.accessToken !== 'string' || !data.accessToken) throw new BankError(502, 'O provedor não emitiu o token de conexão.');
      return { accessToken: data.accessToken, connectorIds, expiresInSeconds: 1800 };
    },
    async sync(value: unknown) {
      const itemId = validateItemId(value);
      const item = await ownedItem(itemId);
      if (item.status !== 'UPDATED' || item.executionStatus !== 'SUCCESS') {
        throw new BankError(409, 'A conexão ainda não está atualizada. Aguarde a sincronização ou renove o consentimento no provedor.');
      }
      const providerAccounts = await listByPage(`/accounts?itemId=${itemId}`);
      const accounts: BankAccount[] = providerAccounts.map(account => {
        if (account.itemId !== itemId) throw new BankError(502, 'O provedor retornou uma conta de outra conexão.');
        return {
          id: safeId(account.id),
          name: typeof account.name === 'string' ? account.name.slice(0, 160) : 'Conta bancária',
          type: typeof account.type === 'string' ? account.type : 'UNKNOWN',
          currencyCode: typeof account.currencyCode === 'string' ? account.currencyCode : 'UNKNOWN',
        };
      });
      const transactions = new Map<string, BankTransaction>();
      let skippedTransactions = 0;
      const importable = accounts.filter(account => account.type === 'BANK' && account.currencyCode === 'BRL');
      for (const account of importable) {
        let path = `/v2/transactions?accountId=${encodeURIComponent(account.id)}`;
        const seenPaths = new Set<string>();
        for (let page = 1; page <= MAX_PAGES; page++) {
          if (seenPaths.has(path)) throw new BankError(502, 'O provedor repetiu uma página. Nenhuma importação foi concluída.');
          seenPaths.add(path);
          const data = await api(path);
          for (const row of results(data)) {
            if (row.accountId !== account.id) throw new BankError(502, 'O provedor retornou uma movimentação de outra conta.');
            if (row.currencyCode !== 'BRL' || row.status !== 'POSTED') { skippedTransactions++; continue; }
            const amountCents = typeof row.amount === 'number' ? Math.round((Math.abs(row.amount) + Number.EPSILON) * 100) : NaN;
            const date = typeof row.date === 'string' ? row.date.slice(0, 10) : '';
            if (!Number.isSafeInteger(amountCents) || amountCents <= 0 || amountCents > 100_000_000_000
              || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date))
              || new Date(date).toISOString().slice(0, 10) !== date
              || (row.type !== 'CREDIT' && row.type !== 'DEBIT')
              || typeof row.description !== 'string' || !row.description.trim()) {
              skippedTransactions++; continue;
            }
            const id = `pluggy:${safeId(row.id)}`;
            transactions.set(id, {
              id, description: row.description.trim().slice(0, 160), amountCents,
              type: row.type === 'CREDIT' ? 'income' : 'expense', date,
              category: 'Importado', source: 'bank', accountId: account.id,
            });
            if (transactions.size > 100_000) throw new BankError(502, 'O histórico excede o limite desta versão. Nenhuma importação foi concluída.');
          }
          if (data.next === null) break;
          if (typeof data.next !== 'string' || !data.next.startsWith('?') || data.next.length > 8192) {
            throw new BankError(502, 'O cursor bancário retornado é inválido.');
          }
          const next = new URL(`/v2/transactions${data.next}`, PROVIDER);
          if (next.searchParams.get('accountId') !== account.id || !next.searchParams.get('after') || next.hash) {
            throw new BankError(502, 'O cursor bancário retornado possui um escopo inválido.');
          }
          path = `/v2/transactions${data.next}`;
          if (page === MAX_PAGES) throw new BankError(502, 'O histórico excede o limite desta versão. Nenhuma importação foi concluída.');
        }
      }
      return {
        itemId, institution: String(object(item.connector).name ?? 'Banco').slice(0, 160),
        status: String(item.status).slice(0, 80), lastSyncedAt: new Date(now()).toISOString(),
        transactions: [...transactions.values()], accounts, skippedTransactions,
        skippedAccounts: accounts.length - importable.length,
      };
    },
    async disconnect(value: unknown) {
      const itemId = validateItemId(value);
      await ownedItem(itemId);
      await api(`/items/${itemId}`, 'DELETE');
      return { disconnected: true, itemId };
    },
  };
}

export type BankService = ReturnType<typeof createBankService>;
