# SAAS-04 — arquitetura de Open Finance comercial

> Data: 15/10/2026  
> Estado: contrato arquitetural proposto; provedor, contrato, custo, cobertura e configuração permanecem pendentes  
> Limite: não conecta instituição, não migra item Meu Pluggy, não cria conta de fornecedor e não processa dado bancário real

## 1. Objetivo e estado brownfield

SAAS-04 introduz conexão bancária individual para contas SaaS por integração comercial regular, consentimento explícito e vínculo server-side a `account_id`. *(FR-040–FR-046)*

O reader atual em `server/personal-bank.ts` é owner-only, usa credenciais e allowlist privadas e foi desenhado para Meu Pluggy pessoal. Ele permanece exclusivo do piloto. Seus itens, secrets, owner ID e fluxo não podem ser reaproveitados para usuários do SaaS nem provar cobertura comercial. *(CON-005–CON-006)*

## 2. Decisões e pendências

- `[AUTO-DECISION] Selecionar Pluggy comercial? → Não` (razão: o PRD exige avaliação de contrato, cobertura, custo, sandbox, dados, webhooks e suporte; Meu Pluggy não satisfaz uso comercial).
- `[AUTO-DECISION] Migrar item pessoal para conta SaaS? → Não` (razão: ownership e consentimento comercial precisam nascer no fluxo aprovado da própria conta).
- `[AUTO-DECISION] Sincronizar no request? → Não` (razão: NFR-013 e NFR-020 exigem job idempotente e inspecionável).
- `[AUTO-DECISION] Usar account_id como clientUserId quando o provedor suportar? → Sim, por adapter e valor opaco` (razão: vínculo estável sem email; validar formato/contrato antes).
- `[AUTO-DECISION] Importar saldo/cartão/pendente na primeira fase? → Não presumir` (razão: primeira integração limita escopo a instituições, contas e transações efetivamente aprovadas e testadas).

Permanecem pendentes: provedor/plano, unidade de custo, instituições/modalidades cobertas, ambiente, região, DPA, suboperadores, widget, assinatura de webhook, rate limits, SLA, refresh, retenção, revogação, suporte, fila, scheduler, object store e limites medidos.

## 3. Rastreabilidade

| Requisito | Resposta arquitetural |
| --- | --- |
| FR-040 | provider port comercial; fluxo pessoal bloqueado |
| FR-041 | uma conexão pertence a um `account_id`; ID externo protegido |
| FR-042 | widget oficial + estado/expiração/revogação |
| FR-043 | webhook autenticado, deduplicado e assíncrono |
| FR-044 | import idempotente, reconciliação e preservação de classificação/vínculos |
| FR-045 | interromper sync, remover vínculo e orientar/executar revogação aplicável |
| FR-046 | estado/última sync/reconexão sem promessa de cobertura/atualização |
| FR-005, FR-016–FR-020 | ownership, vínculo de movimento, CAS e idempotência |
| FR-054–FR-055 | CLI operacional e domínio compartilhado |
| NFR-001–NFR-013 | isolamento, segredo, logs, consistência e jobs |
| NFR-018–NFR-020 | budgets medidos e integração não bloqueante |
| NFR-021–NFR-029 | gates, ambientes, observabilidade, privacidade e operadores |
| CON-005–CON-006 | Meu Pluggy pessoal proibido para SaaS; contrato e teste autorizados |
| CON-010–CON-014 | somente leitura/organização, CLI first, story e monólito |

## 4. Componentes

```mermaid
flowchart LR
    P[PWA] --> API[Banking API]
    API --> AUTH[AccountContext + Entitlement]
    AUTH --> BP[Banking Provider Port]
    BP --> W[Widget/token provider]
    W --> INST[Instituição]
    EXT[Webhook público] --> IN[Webhook Inbox]
    IN --> Q[Fila]
    Q --> SYNC[Sync Worker]
    SYNC --> BP
    SYNC --> MAP[Normalizer + Reconciliation]
    MAP --> CORE[Finance Core]
    CORE --> DB[(Dados por account_id)]
    API --> OBS[Audit/Observability]
```

| Componente | Responsabilidade |
| --- | --- |
| Banking API | criar sessão de widget, listar estado, solicitar sync/revoke |
| Provider Adapter | traduz contrato externo e esconde credenciais/formato |
| Connection Registry | owner, provider item, consentimento, status e timestamps |
| Webhook Inbox | validar corpo bruto/assinatura, dedupe e persistir antes de 2xx |
| Sync Scheduler/Worker | pagina, limita, normaliza e registra resultado por etapa |
| Reconciliation | external ID, correção, dedupe e preservação de categoria/vínculos |
| Finance Core | valida movimento e aplica mutação com CAS/idempotência |
| Consent/Privacy | transparência, validade, revogação e ciclo de dados |

O browser nunca recebe credencial de API nem informa owner de item existente. `connectionId` público é um ID interno aleatório; o ID do provedor fica server-side.

## 5. Provider port e seleção

```ts
interface OpenFinanceProvider {
  createConnectSession(input: { accountId: string; callbackState: string }): Promise<{ token: string; expiresAt: string }>;
  resolveConnection(input: { externalItemId: string }): Promise<ProviderConnection>;
  listTransactions(input: SyncCursor): AsyncIterable<ProviderTransactionPage>;
  revokeConnection(input: { externalItemId: string }): Promise<RevokeResult>;
  verifyWebhook(rawBody: Uint8Array, headers: Headers): Promise<VerifiedProviderEvent>;
}
```

| Critério | Evidência antes da escolha |
| --- | --- |
| Autorização/ecossistema | contrato comercial regular e responsabilidades documentadas |
| Cobertura | instituição, modalidade e ambiente testados; sem inferir pelo marketing |
| Consentimento | escopo, validade, renovação, revogação e status disponíveis |
| Ownership | identificador de usuário/cliente server-side e item consultável com vínculo verificável |
| Dados | schema, paginação, correções, IDs estáveis e timestamps documentados |
| Webhooks | assinatura/secret, IDs, retries, ordenação e replay documentados |
| Privacidade | região, retenção, suboperadores, treinamento e eliminação/DPA |
| Segurança | secrets, rotação, allowlist de host, limites e incidentes |
| Operação | sandbox, SLA, status page, suporte e exportação de dados |
| Custo | unidade cobrada, mínimos, excedentes, cancelamento e cenário medido |

Um ADR registra comparação e escolha. Não usar URLs/endpoints ou preços até verificação no contrato/documentação vigente da story.

## 6. Modelo conceitual

| Entidade | Conteúdo mínimo | Invariante |
| --- | --- | --- |
| `bank_connections` | ID interno, account, provider, external item protegido, instituição, estado, consent dates | item pertence a uma conta |
| `bank_consents` | finalidade/escopo/version, autorização, validade, revogação e origem | não confundir autorização Open Finance com consentimento LGPD genérico |
| `bank_sync_runs` | connection, trigger, cursor, estado, contagens, tempos, error code | um job tem owner persistido |
| `bank_webhook_events` | provider event ID, type, hash, received/processed, attempt | unique por provider + event ID |
| `bank_external_records` | connection, external transaction ID/version/hash, local movement ID | unique no escopo da conexão |
| `bank_reconciliation` | mudança detectada, decisão, classificação/vínculo preservado | correção não duplica movimento |

Tokens e secrets não entram nessas tabelas. Se o provedor exigir token por item, ele fica em cofre/armazenamento cifrado aprovado e é referenciado por ID, com rotação e acesso mínimo.

## 7. Estados

Conexão: `not_connected → connect_session_issued → awaiting_consent → connected → syncing → connected | degraded | reauth_required | revoked | removed`

Sync: `queued → running → fetched → validated → committed | no_change | retry_wait | failed_terminal | cancelled`

Webhook: `received → verified → deduplicated → queued → processed | ignored | failed`

`removed` é remoção local conforme policy; `revoked` é revogação confirmada no fluxo aplicável. A UI nunca trata um como o outro sem evidência.

## 8. API proposta

Rotas autenticadas usam `AccountContext`, CSRF, `private, no-store`, correlation ID e rate limit. Nenhuma aceita `account_id`, external item ou provider token como owner.

| Método/rota | Resultado |
| --- | --- |
| `GET /api/v1/banking/connections` | conexões próprias, instituição/estado/datas sanitizadas |
| `POST /api/v1/banking/connect-sessions` | token efêmero para widget oficial da conta atual |
| `POST /api/v1/banking/connect-callback` | confirma callback/state e registra somente item da sessão |
| `GET /api/v1/banking/connections/{id}` | estado próprio |
| `POST /api/v1/banking/connections/{id}/syncs` | enfileira sync idempotente |
| `GET /api/v1/banking/syncs/{id}` | estado/contagens sem payload bancário bruto |
| `POST /api/v1/banking/connections/{id}/reauthorize` | inicia fluxo oficial quando suportado |
| `POST /api/v1/banking/connections/{id}/revoke` | solicita revogação e acompanha resultado |
| `DELETE /api/v1/banking/connections/{id}` | remove vínculo local conforme policy, sem falsa revogação |
| `POST /webhooks/open-finance/{provider}` | endpoint público isolado e autenticado |

Paths finais e payloads dependem do provider/story. O webhook não compartilha middleware de sessão do usuário e não recebe `account_id` confiável do payload; resolve conexão pelo vínculo persistido.

## 9. Fluxo de conexão

```mermaid
sequenceDiagram
    participant U as Pessoa autenticada
    participant A as Banking API
    participant P as Provedor comercial
    participant I as Instituição
    participant D as Connection Registry
    U->>A: iniciar conexão
    A->>A: account + policy + entitlement
    A->>P: criar sessão com user ref opaca
    P-->>U: widget oficial
    U->>I: autorizar no fluxo oficial
    I-->>P: consentimento/resultado
    P-->>A: callback/evento
    A->>A: state/assinatura + vínculo de sessão
    A->>D: registrar item para account atual
    A-->>U: connected/pending, sem prometer importação
```

Cancelar, falhar ou fechar o widget não cria conexão. Callback sem sessão/state válido é rejeitado. Um item já ligado a outra conta causa conflito e alerta; nunca é reassociado por email ou `clientUserId` enviado pelo browser.

## 10. Webhook e sincronização

Webhook valida assinatura sobre corpo bruto, timestamp/replay, tamanho, schema, provider/account configuration e event ID. Persiste inbox idempotente antes de 2xx. Eventos desconhecidos são registrados de forma sanitizada/ignorados, nunca viram mutação financeira.

O worker:

1. carrega connection + `account_id` server-side;
2. confirma estado/consentimento;
3. obtém páginas com host fixo, timeout, limite e cursor validado;
4. valida moeda, tipo, status, data, centavos e IDs conforme escopo aprovado;
5. normaliza lote inteiro antes de commit;
6. reconcilia external ID/version/hash com movimento local;
7. preserva classificação e vínculos compatíveis;
8. executa mutação idempotente/CAS no Finance Core e, na mesma transação do commit, confirma novamente o estado do consentimento e a versão da conexão que autorizou a busca. Se a conexão foi revogada, expirou ou mudou entre a paginação e a gravação, descarta o lote e mantém a última sincronização bem-sucedida;
9. registra contagens/estado, sem conteúdo em logs;
10. agenda retry limitado ou terminaliza com próximo passo.

Falha parcial não importa lote truncado nem atualiza `lastSuccessfulSyncAt`. `lastAttemptAt`, `providerDataAsOf` e `lastSuccessfulSyncAt` são distintos.

## 11. Revogação e ciclo de dados

- a revogação local invalida a versão da conexão de forma atômica, bloqueia novos syncs e faz falhar o commit de jobs em andamento que ainda usam a versão anterior;
- adapter solicita revogação/removal no provedor quando o contrato suportar;
- UI mostra `revocation_pending` até confirmação;
- instrução à instituição/provedor é apresentada quando a ação não puder ser feita por API;
- remover conexão local não apaga silenciosamente movimentos já importados;
- dados pós-revogação seguem SAAS-03 e decisão jurídica por categoria;
- deletion da conta cancela jobs, revoga/encerra conexão e registra etapa;
- consentimento Open Finance não substitui automaticamente base/transparência LGPD do produto.

## 12. Segurança

- segredo e token somente server-side/cofre; bundle/repo/log scan;
- host/base URL fixos; redirect externo, SSRF, cursor URL e proxy genérico proibidos;
- widget token curto, account-bound e origin/callback allowlisted;
- webhook raw-body, signature, replay, event ID e rate limit;
- IDOR/tenant tests em connection, sync, event e external record;
- provider payload não confiável: schema, bytes, páginas, moeda, centavos e datas;
- external descriptions nunca entram em HTML/log; prompt/IA não faz parte do primeiro import;
- jobs usam owner persistido, não payload externo;
- support/admin não vê payload bancário por padrão;
- circuit/degradação não usa cache de outra conta e não afirma dado atual.

## 13. CLI first

Antes da UI comercial, CLI autenticada/auditada deve:

- validar configuração sem imprimir secrets;
- criar/validar connect session em sandbox com fixture;
- inspecionar conexão por ID interno e estado sanitizado;
- enfileirar sync e consultar job;
- reprocessar evento idempotente;
- verificar contagens/deduplicação/reconciliação;
- suspender sync e solicitar revoke;
- provar contas A/B e item já vinculado;
- gerar relatório de cobertura técnica sem alegar cobertura real.

Consulta real só ocorre em sandbox/ambiente autorizado, com conta e consentimento próprios da pessoa responsável pelo teste.

## 14. Observabilidade

Métricas: connect start/complete/fail, consent state, connections por estado, webhook valid/invalid/duplicate, fila/idade, sync duration/pages/records, dedupe/corrections, CAS conflicts, reauth/revoke e provider errors por código. Custos podem ser agregados por unidade contratual sem conteúdo financeiro.

Logs: internal connection/run/event ID, account pseudonimizada, provider, etapa, status, duração e correlation ID. Proibidos: institution credentials, token, external raw item, conta/agência, saldo, descrição, payload e consent document bruto.

Alertas: assinatura falhando, fila parada, sync terminal, volume fora do baseline, cross-account bloqueado, consentimento expirado ainda processando, provider outage e custo anômalo.

## 15. Testes

- connect session sem sessão/CSRF/entitlement e account override;
- callback state/replay/origin inválido; item já ligado a B;
- duas contas A/B em connection/sync/revoke/event;
- webhook signature/timestamp/replay/event duplicate/fora de ordem;
- paginação, cursor repetido, redirect/SSRF, timeout, 429 e payload grande;
- transação duplicada, corrigida, removida, moeda/status/tipo fora do escopo;
- lote parcialmente inválido não comita;
- retry após commit não duplica; CAS conflitante preserva tentativa;
- classificação, dívida/meta e transferência preservadas na correção;
- revogação pendente/falha/confirmada e sync após revoke bloqueado;
- deletion cancela job e restore não reativa conexão;
- logs/bundle/export sem secret ou payload bruto;
- UI mostra estado, última tentativa, data do dado e reconexão honestamente;
- sandbox/fixture, staging autorizado e instituição real são relatórios distintos.

## 16. Gates e rollout

1. SAAS-01, SAAS-02 e SAAS-03 verificadas.
2. ADR escolhe provedor com contrato, DPA, suboperadores, custo e suporte.
3. Sandbox separado, secrets e webhook configurados por DevOps.
4. Contract tests e matriz A/B passam com fixtures/sandbox.
5. Revogação, retenção, suporte e incident response ensaiados.
6. Teste real limitado usa autorização explícita, instituição/modalidade coberta e dados do próprio testador.
7. QA aprova segurança, isolamento, idempotência e UX.
8. Ativação gradual por flag/entitlement; rollback desliga novos connects/syncs sem apagar dados.

Sem todos os gates, registros manuais, PWA e CLI continuam disponíveis. Indisponibilidade do provedor não bloqueia as capacidades equivalentes. *(NFR-035 por analogia de degradação e NFR-020)*

## 17. Decisões pendentes

| Decisão | Responsáveis |
| --- | --- |
| provedor, plano, custo e contrato | Product + Finance + Architect + Legal |
| cobertura/instituições/modalidades | Product + Banking + QA |
| widget, callback e webhook | Architect + Security + DevOps |
| fila/scheduler e limites | Architect + DevOps + QA |
| escopo de contas/transações | Product + Banking + Privacy |
| consentimento, base e retenção | Privacy/Legal + Product |
| revogação e remoção | Banking + Privacy + Support |
| entitlement/limites por plano | Product + Billing + Architect |
| SLO/runbook/suporte | Operations + Provider owner |

Preço, número de conexões, volume, frequência e latência não serão definidos sem contrato e medição. *(CON-014)*
