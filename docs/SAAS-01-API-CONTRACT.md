# SAAS-01 — contrato da API de conta e finanças

Data: 15/10/2026. Estado: contrato alvo para a fundação. Base path novo: `/api/v1`. As rotas `/api/cloud/*` permanecem compatíveis durante a migration e não recebem funcionalidades SaaS novas.

## Princípios

- JSON UTF-8, HTTPS e mesma origem para a PWA.
- A sessão é verificada no servidor; o cliente nunca escolhe a conta proprietária.
- `account_id` não é seletor de ownership em path, query, header ou body. `expectedAccountId` é permitido somente como precondição de troca de conta, comparada ao contexto autenticado.
- Mutações exigem origem válida, `Content-Type: application/json` e proteção CSRF.
- Respostas autenticadas usam `Cache-Control: private, no-store` e `Vary: Cookie`.
- Toda resposta inclui `X-Correlation-Id`; o cliente pode enviar um valor válido, mas o servidor pode substituí-lo.
- O limite inicial de snapshot continua 1 MiB. Outros limites são configuráveis e documentados por ambiente.

## Erro padrão

```json
{
  "error": {
    "code": "REVISION_CONFLICT",
    "message": "Existe uma versão mais recente.",
    "correlationId": "01J..."
  }
}
```

Mensagens não incluem stack, SQL, token, provider payload, email ou dados financeiros. O código é estável; a mensagem pode ser localizada.

## Bootstrap da PWA

### `GET /api/capabilities`

Extensão do contrato de seleção server-side, definida em
[SAAS-01-PWA-ADAPTER-DESIGN.md](../qa/SAAS-01-PWA-ADAPTER-DESIGN.md).
Requer sessão verificada e mesma origem. Retorna `version` igual a `1` e
`financeApi` igual a `legacy`, `v1` ou `unavailable`, conforme a seleção server-side.
Por exemplo, `{"version":1,"financeApi":"legacy"}` representa uma resposta que seleciona o transporte legado. Usa `private, no-store`, `Vary: Cookie`,
correlation ID e erros sanitizados. Não provisiona conta, confirma migração
ou copia dados financeiros.

A seleção consulta flags, binding ativo e autoridade persistida. Schema v2
parcial, erro de consulta ou vínculo inválido falham fechado. Flags desligadas
não devolvem autoridade ao legado quando o ledger já está verified. Schema
inteiramente ausente e flags desligadas preservam o piloto. Com leitura v2
habilitada, a política de rate limit completa é obrigatória.

A resposta é uma indicação de transporte, não autorização de dados. O cliente
resolve `/api/v1/account` antes de abrir namespace v2 e os endpoints financeiros
revalidam conta/autoridade em cada operação. Falha de bootstrap ou API v1 não
permite fallback automático para legado ou identidade do localStorage.

## Conta

### `GET /api/v1/account`

Retorna a conta resolvida da sessão.

```json
{
  "accountId": "uuid",
  "status": "active",
  "locale": "pt-BR",
  "currency": "BRL",
  "timezone": "America/Sao_Paulo",
  "identity": { "provider": "chatgpt-sites", "emailVerified": true }
}
```

Não retorna `subject`, IDs de sessão ou outras identidades vinculadas. Estados: 200, 401, 403 e 503.

## Snapshot financeiro

### `GET /api/v1/finance/snapshot`

```json
{
  "accountId": "uuid",
  "revision": 12,
  "snapshot": {},
  "updatedAt": "2026-10-15T12:00:00.000Z"
}
```

Conta ainda vazia retorna `revision: 0`, `snapshot: null` e `updatedAt: null`.

### `PUT /api/v1/finance/snapshot`

Headers obrigatórios: proteção CSRF definida pelo runtime. Body:

```json
{
  "expectedAccountId": "uuid",
  "baseRevision": 12,
  "mutationId": "uuid",
  "reason": "save",
  "snapshot": {}
}
```

`reason`: `save`, `migration` ou `import`. Sucesso retorna o mesmo formato do GET com a nova revisão. Retry com mesmo `mutationId`, conteúdo e base retorna o resultado aceito sem nova revisão enquanto a revisão aceita estiver retida. Se o receipt comprovar aceitação mas essa revisão já tiver sido podada, retorna 409 `MUTATION_RESULT_PRUNED`, preservando o receipt e sem executar novamente a mutação. O cliente deve reconciliar com a revisão atual; não deve gerar automaticamente outro mutation ID para repetir o efeito. O mesmo ID com outro conteúdo retorna 409 `IDEMPOTENCY_CONFLICT`. Essa exceção também vale para restore e preserva a semântica legada de retenção de 50 revisões.

## Histórico e restore

### `GET /api/v1/finance/history`

Retorna no máximo 50 metadados e resumos validados da própria conta, em revisão decrescente. Não aceita `accountId` por query.

### `POST /api/v1/finance/restore`

```json
{
  "expectedAccountId": "uuid",
  "baseRevision": 12,
  "restoreRevision": 8,
  "mutationId": "uuid"
}
```

Restore valida que a versão pertence à conta e cria revisão 13 com `reason: restore`.

## Compatibilidade

| Rota atual | Rota alvo | Regra |
| --- | --- | --- |
| `GET/PUT /api/cloud/snapshot` | `/api/v1/finance/snapshot` | Adapter temporário; mesma semântica de CAS |
| `GET /api/cloud/history` | `/api/v1/finance/history` | Sem acesso cruzado |
| `POST /api/cloud/restore` | `/api/v1/finance/restore` | Preserva idempotência |
| `GET /api/cloud/health` | `/api/v1/health` | Não autentica nem expõe dependências internas |

O adapter legado preserva o formato público legado (`userId`, `expectedUserId`, erros e revisões) e converte internamente para a conta resolvida. `expectedUserId` deve corresponder ao subject da sessão verificada antes da conversão; nunca basta corresponder a algum vínculo da conta. Ele não aceita `accountId` enviado pelo browser como override. A remoção das rotas antigas depende de telemetria e story própria. Receipts migrados mantêm hash e versão do algoritmo legado (`legacy-user-v1`); novas operações v1 usam namespace de hash próprio (`account-v1`). O servidor escolhe a versão pelo receipt persistido, não por header/body, e não aceita uma comparação alternativa indiscriminada de hashes. Para retry de receipt legado, o adapter recompõe a precondição original somente a partir da identidade autenticada e do vínculo verificado. Snapshot fornecido no retry deve ser comparado usando a serialização histórica que originou o hash; normalizar ou trocar `expectedUserId` por `expectedAccountId` antes dessa comparação quebraria a idempotência.

### Shadow e replay entre protocolos

A capacidade server-side de shadow usa um batch D1 único para save/restore e sua projeção legada. Falha SQL em qualquer etapa retorna 503 sanitizado e reverte current, history, receipts, sidecar e geração. Não existe replicação posterior ou segunda execução financeira. Sem shadow, o efeito permanece exclusivo v2 e invalida a prova de rollback.

Receipt `account-v1` novo com shadow recebe exatamente um sidecar `account-legacy-v1`: hash primário canônico e hash legado histórico são calculados da mesma requisição, antes de normalizar o snapshot. A rota v1 compara somente o hash canônico; a rota legada compara somente o digest legado do sidecar validado. Receipt primário `legacy-user-v1` compara o hash histórico em ambas as rotas e não recebe sidecar. O servidor nunca aceita uma escolha de algoritmo pelo browser nem uma comparação genérica entre hashes alternativos.

Retry não altera sidecar, generation, timestamps ou retenção. JSON reordenado pode ser equivalente no protocolo account e diferente no protocolo legado; o hash legado originalmente aceito permanece imutável. Depois de rollback, `/api/cloud` usa a projeção histórica; `/api/v1` financeiro permanece indisponível até re-migração confirmada. Esta re-migração conserva os receipts account primários e sidecars, acrescentando somente novos receipts legados. Consulte o [contrato de shadow](../qa/SAAS-01-SHADOW-DESIGN.md).

## Habilitação, identidade e cliente

As flags server-side `FOLEGO_SAAS_V2_READ_ENABLED`, `FOLEGO_SAAS_V2_WRITE_ENABLED` e `FOLEGO_SAAS_V2_SHADOW_WRITE_ENABLED` têm default `false`; valor desconhecido nunca habilita funcionalidade. Leitura v2 exige flag de leitura e ledger verificado; escrita v2 exige também leitura v2 habilitada. Flag não é prova de consistência nem autorização para rollback. Em estado desabilitado/incompleto a operação v1 indisponível retorna 503 sanitizado, sem simular conta vazia. Health público retorna somente prontidão mínima, sem schema, tabelas ou bindings.

Sites é responsável pela autenticação hospedada: preservar o helper server-only `getChatGPTUser()` como adapter documentado; os headers de visitante são injetados pela plataforma, e service access não fornece identidade de usuário. Não criar segundo token ou stack de sessão. Headers `oai-authenticated-user-*`, hostname, `Origin`, IP ou cookie local recebidos livremente do browser não bastam para criar `VerifiedIdentity` em servidor direto fora dessa borda. Em desenvolvimento, preservar o middleware que remove headers recebidos e injeta a fixture somente no ambiente local. Null do helper resulta em 401; falha de infraestrutura/adapter resulta em 503. Fora do runtime Sites ou do ensaio local configurado, falhar fechado, sem fallback para headers crus. A revisão local não comprova comportamento de produção nem revogação real.

A PWA seleciona o cliente v1 por capacidade fornecida pelo servidor, após resolver a conta; conserva o caminho legado enquanto v2 estiver desligado. A escolha não pode ser um override de ownership no browser. Namespace v2 só nasce após resolução autenticada; cache/pendência legado exige prévia, backup e confirmação explícita, e não é atribuído automaticamente no primeiro login. O adapter respeita o estado durável de migração e a consistência da sombra definidos na especificação de migração.

## Status HTTP

| Status | Uso |
| --- | --- |
| 200 | leitura ou mutação concluída/retry compatível |
| 400 | schema, revisão, UUID ou campo inválido |
| 401 | sessão ausente/inválida |
| 403 | origem/CSRF inválidos ou conta suspensa |
| 404 | recurso da própria conta inexistente ou existência não revelada |
| 409 | revisão, conta esperada ou idempotência conflitante |
| 413 | corpo/snapshot excede limite |
| 405 | método não permitido, com `Allow` |
| 415 | content type inválido |
| 429 | limite excedido, com `Retry-After` |
| 503 | identidade ou armazenamento indisponível; cópia local preservada |

## Rate limit e abuso

Aplicar seis regras explícitas em `FOLEGO_SAAS_RATE_LIMITS`: `admission`, `health`, `auth`, `read`, `mutation` e `restore`, cada uma com `{ limit, windowMs }` inteiros positivos seguros, sem valores padrão. Configuração ausente/inválida, antiga com quatro categorias ou limiter indisponível bloqueia a rota v1 com 503 `RATE_LIMIT_UNAVAILABLE`. Os valores são definidos por ambiente depois de medição; fixtures com números pequenos não são metas operacionais.

Rotas protegidas consomem um teto global `admission` antes da verificação de sessão. Havendo IP confiável, consomem também `auth` por IP antes do provider; sem IP, não inventar uma dimensão por cliente. Depois de validar a identidade, consumir `auth` somente por `(provider, subject)` antes de resolver/provisionar a conta, sem repetir o IP nessa chamada. Após resolver a conta, consumir `read`, `mutation` ou `restore` somente pelas dimensões confiáveis de identidade, conta e IP opcional. Não acrescentar bucket anônimo/global aos limites autenticados. Chamadas não globais sem dimensão válida falham fechado. IP só vem de capacidade confiável do adapter/borda, nunca de headers encaminhados livremente pelo browser; o adapter Sites atual não comprova essa capacidade.

Health permanece público, responde somente prontidão mínima e usa exclusivamente seu teto global `health`: não chama provider/resolver nem consome admission/auth/read. O teto global de admissão é proteção compartilhada intencional, independente de quotas pessoais, e seu esgotamento ainda pode afetar disponibilidade coletiva. A separação não é prova de mitigação completa de DDoS. Restore e operações de identidade exigem políticas adequadas ao risco, medidas por ambiente.

Contadores duráveis D1 usam a tabela técnica existente `rate_limit_buckets`, compartilhada entre instâncias, e namespace `rate-v2` com categoria, dimensão confiável e janela pseudonimizados; não guardar subject/email/IP bruto. Incremento/decisão devem ser atômicos, com concorrência demonstrada em D1 local, relógio injetável e limpeza limitada. Janela fixa permite burst de fronteira; não alegar quota deslizante. 429 mantém `Retry-After`; falhas continuam sanitizadas. O fluxo local precisa produzir 200/429 com schema/configuração válidos. Contrato detalhado, ordem dos estágios, impacto de configuração e testes obrigatórios: [design de rate limit](../qa/SAAS-01-RATE-LIMIT-DESIGN.md).

## API futura e clientes mobile

A PWA usa o contrato `/api/v1`. Um aplicativo nativo futuro usa os mesmos schemas por HTTPS, com autenticação apropriada a cliente público, proteção contra replay e deep links validados. CORS permanece fechado até existir origem confiável aprovada; app nativo não recebe segredo de backend.

Open Finance, billing, exportação/exclusão e sessões terão contratos próprios nas stories correspondentes. Não adicionar endpoints vazios ou simulados na SAAS-01.

## Testes contratuais

- request/response válido para conta vazia e preenchida;
- 401 sem sessão e headers de identidade forjados;
- 409 em `expectedAccountId`, revisão e mutation ID incompatíveis;
- retry compatível sem revisão extra, inclusive receipt legado com hash preservado;
- retry após poda retorna 409 `MUTATION_RESULT_PRUNED`, sem efeito nem remoção de receipt;
- flags desligadas/inválidas, migração sem confirmação e sombra divergente jamais expõem snapshot vazio ou legado desatualizado;
- 404 sem enumerar recurso de outra conta;
- 413 sem alterar estado;
- origem, CSRF, content type e método;
- cache headers e service worker sem API;
- adapter legado e v1 retornam estado equivalente durante a janela;
- correlation ID presente e erro sanitizado.
