# SAAS-05 — arquitetura de cobrança, assinatura e entitlements

> Data: 15/10/2026  
> Estado: contrato arquitetural proposto; gateway, planos, preços, fiscal e políticas permanecem pendentes  
> Limite: não contrata gateway, não cria produto/preço, não abre checkout e não cobra ninguém

## 1. Objetivo

SAAS-05 introduz assinatura B2C sem acoplar o domínio financeiro ao gateway. O gateway processa pagamento em checkout hospedado; o Fôlego mantém um espelho mínimo de cliente/assinatura/eventos e publica `entitlements` server-side como fonte de autorização do produto. *(FR-047–FR-051, CON-007)*

Cobrança entra depois da beta manual e de uma oferta validada. Cancelamento de assinatura, revogação bancária, desvinculação do WhatsApp e exclusão da conta são operações distintas, ainda que o encerramento possa orquestrá-las.

## 2. Decisões e pendências

- `[AUTO-DECISION] Escolher gateway? → Não` (razão: meios, custos, recorrência, Pix/cartão, fiscal, estorno, suporte e contrato não foram avaliados).
- `[AUTO-DECISION] Criar preço/plano? → Não` (razão: PRD exige validação da oferta e proíbe metas/valores inventados).
- `[AUTO-DECISION] Confiar no redirect de checkout? → Não` (razão: somente evento autenticado e conciliado altera entitlement).
- `[AUTO-DECISION] Acoplar acesso diretamente ao status externo? → Não` (razão: entitlement normalizado permite política, graça e troca de gateway auditáveis).
- `[AUTO-DECISION] Armazenar cartão? → Não` (razão: FR-051; checkout e dados completos ficam no gateway).

Permanecem pendentes: entidade vendedora, gateway, país/região, DPA/suboperadores, meios, moeda, plano, preço, trial, cupom, renovação, arrependimento, cancelamento, grace period, inadimplência, estorno, chargeback, reembolso, imposto/nota fiscal, suporte, unidade de custo e reconciliação contábil.

## 3. Rastreabilidade

| Requisito | Resposta arquitetural |
| --- | --- |
| FR-047 | `entitlements` server-side com plano/estado/limites/validade/version |
| FR-048 | cliente nunca define plano ou direito |
| FR-049 | webhook autenticado, inbox idempotente e conciliação |
| FR-050 | estados normalizados para assinatura, cancelamento, falha, estorno e restauração |
| FR-051 | checkout hospedado; sem cartão completo no Fôlego |
| FR-005, FR-038 | tudo escopado por conta e auditado sem conteúdo financeiro pessoal |
| FR-053–FR-055 | CLI de consulta/reconciliação anterior à UI |
| NFR-001–NFR-013 | isolamento, secrets, logs, consistência e jobs |
| NFR-021–NFR-029 | gates, ambientes, observabilidade, privacidade e fornecedores |
| CON-007 | gateway/oferta/fiscal/suporte como gates |
| CON-010–CON-014 | sem serviço financeiro, story/CLI/monólito e sem números inventados |

## 4. Arquitetura

```mermaid
flowchart LR
    P[PWA] --> API[Billing API]
    API --> AUTH[AccountContext]
    AUTH --> BP[Billing Provider Port]
    BP --> CHECK[Checkout/portal hospedado]
    GW[Gateway webhook] --> WH[Webhook edge]
    WH --> IN[Event Inbox]
    IN --> Q[Fila]
    Q --> PROC[Billing Processor]
    PROC --> SUB[(Customer/Subscription)]
    PROC --> ENT[(Entitlements)]
    PROC --> AUD[Audit/metrics]
    API --> ENT
    FIN[Product policies] --> ENT
```

| Componente | Responsabilidade |
| --- | --- |
| Billing API | checkout/portal session e estado próprio |
| Provider Adapter | traduz customer, checkout, subscription, invoice, refund e event |
| Webhook Inbox | raw body, assinatura, event ID e persistência idempotente |
| Billing Processor | normaliza eventos fora de ordem e atualiza espelho |
| Entitlement Engine | calcula direito efetivo por política versionada |
| Reconciliation Job | compara gateway, espelho e entitlements; não corrige silenciosamente |
| Finance/Fiscal Export | metadados mínimos aprovados para conciliação/nota, fora do core financeiro pessoal |
| Support/Admin | consulta sanitizada e ações limitadas por RBAC/auditoria |

## 5. Provider port e seleção

```ts
interface BillingProvider {
  createCustomer(input: { accountId: string; contactRef?: string }): Promise<{ externalCustomerId: string }>;
  createCheckoutSession(input: CheckoutCommand): Promise<{ url: string; expiresAt: string }>;
  createPortalSession(input: { externalCustomerId: string; returnUrl: string }): Promise<{ url: string; expiresAt: string }>;
  getSubscription(id: string): Promise<ProviderSubscription>;
  verifyWebhook(rawBody: Uint8Array, headers: Headers): Promise<VerifiedBillingEvent>;
}
```

| Critério | Evidência |
| --- | --- |
| Negócio | recorrência, meios aprovados, moeda, cancelamento, reembolso e chargeback |
| Checkout | hospedado/tokenizado, acessível, português, retorno allowlisted |
| Eventos | assinatura, IDs únicos, retries, ordenação e recuperação de evento |
| Fiscal | integração ou exportação compatível com decisão contábil/fiscal humana |
| Segurança | PCI scope, secrets, rotação, 3DS/antifraude quando aplicável |
| Privacidade | região, DPA, subprocessadores, retenção, export/delete |
| Operação | sandbox, SLA, suporte, status page e reconciliação |
| Custo | tarifa, mínimo, chargeback, reembolso, Pix/cartão e câmbio, conforme contrato |
| Portabilidade | exportar customers/subscriptions e substituir adapter |

ADR e aprovação Product/Finance/Legal/Privacy/Security/Architect são gates. O Fôlego não inventa requisitos fiscais nem considera sandbox como habilitação para cobrar.

## 6. Modelo conceitual

| Entidade | Conteúdo mínimo | Invariante |
| --- | --- | --- |
| `billing_customers` | account, provider, external ID, state, timestamps | um customer ativo por provider/account conforme policy |
| `billing_subscriptions` | account, external ID, price ref, status, período, cancel state | owner server-side |
| `billing_events` | provider event ID, type, hash, received/processed, error | unique provider + event ID |
| `billing_invoices` | external ID, status, currency, amount cents, dates | sem dados completos de cartão |
| `entitlements` | account, capability, limit/value, source, status, valid from/to, version | fonte autoritativa do acesso |
| `entitlement_changes` | before/after, reason, source event, actor, timestamp | trilha de mudança |
| `billing_reconciliation_runs` | escopo, contagens, divergências, estado | sem auto-fix destrutivo |

Email e dados de contato são referenciados pelo módulo Identity/Privacy; não duplicados sem necessidade. `priceRef` e IDs externos não concedem direito por si. Política traduz estado normalizado em entitlement.

## 7. Estados e política de entitlement

Assinatura normalizada: `none | trialing | active | past_due | paused | cancel_scheduled | canceled | refunded | disputed | incomplete`

Evento: `received → verified → deduplicated → queued → processed | ignored | failed`

Entitlement: `pending | active | grace | restricted | inactive`

A tradução exata entre estados e acesso depende da política comercial/legal aprovada. Regras obrigatórias:

- redirect/client state nunca ativa acesso;
- webhook/evento ou consulta reconciliada é a origem da mudança;
- evento antigo não regride estado mais novo sem regra explícita;
- acesso não é removido por falha transitória do gateway sem policy;
- cancelamento agendado informa data efetiva;
- exclusão da conta e cancelamento continuam separados;
- override administrativo tem prazo, motivo, actor e auditoria; não falsifica cobrança.

## 8. API proposta

Rotas autenticadas usam `AccountContext`, CSRF, `private, no-store`, correlation ID e rate limit. Plan/price aceitos devem vir de catálogo server-side vigente; o cliente envia apenas uma escolha permitida, nunca entitlement.

| Método/rota | Resultado |
| --- | --- |
| `GET /api/v1/billing/summary` | assinatura/entitlements próprios e ações disponíveis |
| `GET /api/v1/billing/offers` | ofertas aprovadas para ambiente/segmento, sem confiar em cache antigo |
| `POST /api/v1/billing/checkout-sessions` | sessão hospedada curta, vinculada à conta e idempotente por intenção de compra |
| `POST /api/v1/billing/portal-sessions` | portal do customer próprio |
| `POST /api/v1/billing/cancellation-preview` | efeito/data conforme policy, sem cancelar |
| `POST /api/v1/billing/cancellations` | solicita cancelamento idempotente |
| `GET /api/v1/entitlements` | direitos efetivos próprios |
| `POST /webhooks/billing/{provider}` | webhook público isolado/autenticado |

Refund/estorno pode ser portal, suporte ou API administrativa conforme gateway e policy; não expor endpoint genérico ao usuário sem story específica.

## 9. Checkout e ativação

```mermaid
sequenceDiagram
    participant U as Pessoa
    participant F as Fôlego
    participant G as Gateway
    participant W as Webhook Inbox
    participant E as Entitlement Engine
    U->>F: escolher oferta aprovada
    F->>G: criar checkout(account ref, price ref)
    G-->>U: checkout hospedado
    U->>G: pagamento
    G-->>U: redirect de retorno
    U->>F: consultar status
    F-->>U: pending até evento conciliado
    G->>W: evento assinado
    W->>E: evento idempotente normalizado
    E-->>F: entitlement efetivo
    F-->>U: acesso/estado confirmado
```

Return URL usa allowlist exata e não carrega token/segredo. `success=true`, session ID ou price enviado pelo browser não ativa nada.

Antes de chamar o gateway, o desenho exige reservar no máximo uma intenção de checkout pendente por conta, associada à oferta vigente. Requisições repetidas para a mesma intenção reutilizam a chave de idempotência do gateway e a sessão válida já criada. Uma intenção incompatível enquanto outra está pendente retorna conflito. Na confirmação, a reconciliação serializa a ativação por conta e registra o identificador de assinatura. Se o provedor confirmar duas cobranças, conceder uma única assinatura efetiva, registrar o conflito e encaminhar a cobrança duplicada para a política de cancelamento ou estorno. Esses controles dependem de prova com o gateway escolhido e testes de concorrência antes da ativação.

## 10. Webhook, ordenação e reconciliação

Webhook valida assinatura sobre corpo bruto, timestamp/replay quando suportado, tamanho, schema, ambiente e event ID. Persiste inbox antes de 2xx. O processor mantém versão/tempo do objeto e aplica transição válida; evento duplicado retorna resultado já processado.

Eventos fora de ordem são comparados com estado atual e, quando necessário, provocam fetch server-side do objeto do gateway. Falha entra em retry limitado/dead letter e alerta. Reconciliation periódica compara customers/subscriptions/invoices/entitlements por janela aprovada e gera divergências; correção automática só ocorre em transições comprovadamente seguras e documentadas.

## 11. Cancelamento, falha, estorno e reativação

- preview mostra efeito e data efetiva aprovados;
- cancelamento grava request idempotente e aguarda confirmação do gateway;
- inadimplência usa policy de grace/restrição aprovada, com comunicação e suporte;
- estorno/chargeback/refund altera estado por evento conciliado e preserva trilha;
- reativação usa checkout/portal e evento novo; cliente não restaura direito localmente;
- encerramento da conta orquestra cancelamento conforme termos, mas exclusão de dados segue SAAS-03;
- registro fiscal/consumerista eventualmente conservado fica restrito e explicado conforme decisão humana.

## 12. Segurança e privacidade

- secret/webhook key apenas em runtime/cofre, separados por ambiente;
- raw-body signature, event replay, rate limit e allowlist de provider config;
- checkout/portal URL validada contra hosts aprovados; open redirect/SSRF proibidos;
- customer/subscription/invoice sempre resolvidos com account vínculo server-side;
- cartão completo, CVV, senha e dados sensíveis de pagamento nunca passam/persistem no Fôlego;
- logs sem email, endereço, cartão, payload/invoice completo ou conteúdo financeiro pessoal;
- suporte com RBAC, motivo e ação auditada;
- catálogo/preço server-side; centavos e moeda validados;
- ambientes/sandbox/produção e chaves separados;
- mudança de fornecedor/tratamento atualiza inventário, aviso/termos e consentimentos quando aplicável.

## 13. CLI first

Antes da UI paga, CLI autenticada/auditada deve:

- validar configuração/sandbox sem imprimir secret;
- inspecionar customer/subscription/entitlement por IDs internos;
- ingerir fixture de evento e provar idempotência/ordenação;
- reprocessar evento/dead letter;
- executar reconciliação dry-run e emitir divergências;
- aplicar override temporário somente com RBAC, reason e expiry;
- revogar override e consultar trilha;
- provar contas A/B e ambiente sandbox/prod separados.

CLI não cria cobrança real por default, não imprime payload bruto e não aceita `account_id` sem autorização administrativa explícita.

## 14. Observabilidade

Métricas: checkout created/expired, webhook valid/invalid/duplicate, event lag, processing/retry/dead letter, subscriptions por estado, entitlement changes, reconciliation divergences, cancel/refund/dispute e provider errors. Métrica de receita/funil pertence a Finance/Product com acesso e definição aprovados; arquitetura não inventa meta.

Logs usam correlation ID, account/customer/event internos pseudonimizados, type, transition, policy version, duration e result. Alertas: assinatura inválida, fila parada, entitlement divergente, evento antigo aplicado, cross-account bloqueado, ambiente misturado e custo/erro anômalo.

## 15. Testes

- checkout sem sessão/CSRF, price não aprovado e account override;
- redirect falso não ativa acesso;
- webhook assinatura/replay/duplicate/fora de ordem/payload grande;
- duas contas A/B em customer, subscription, invoice, portal e entitlement;
- event após cancel/refund/dispute e transição inválida;
- gateway 429/5xx/timeout sem revogar acesso incorretamente;
- retry/dead letter/reprocessamento com efeito único;
- reconciliation detecta divergência e dry-run não altera;
- override expira e tem actor/reason;
- cartão/payload/secret ausentes de banco, logs, bundle, export e suporte;
- sandbox/prod nunca compartilham IDs/chaves/webhooks;
- UX distingue pendente, ativo, falha, cancelamento agendado e cancelado;
- acessibilidade do checkout/retorno e alternativa de suporte;
- exclusão de conta preserva apenas categorias aprovadas e não reativa entitlement em restore.

## 16. Gates e rollout

1. Oferta e disposição de pagar validadas pelo Product, sem preço inventado.
2. Entidade vendedora, fiscal, termos, cancelamento/reembolso e suporte aprovados.
3. Gateway selecionado por ADR/contrato/DPA/custo e sandbox.
4. SAAS-01/02/03 e operação/incident response verificadas.
5. Contract tests, webhook, reconciliação, A/B e restore passam em sandbox/staging.
6. QA/Security/Privacy/Finance aprovam evidências.
7. Ativação por convite/flag; primeiros pagamentos exigem autorização explícita do responsável do produto.
8. Rollback bloqueia novos checkouts e preserva estado/eventos para conciliação; não apaga dívida/obrigação.

## 17. Decisões pendentes

| Decisão | Responsáveis |
| --- | --- |
| oferta, planos, preço, trial e limites | Product + Finance |
| gateway, contrato, custo e meios | Finance + Legal + Architect |
| entidade/fiscal/nota | Finance + Contábil/Legal |
| cancelamento, arrependimento, refund e dispute | Product + Legal + Support |
| grace/inadimplência/reativação | Product + Finance + UX |
| DPA, região, retenção e suboperadores | Privacy/Legal + Security |
| webhook, fila e reconciliação | Architect + DevOps + QA |
| entitlement por capability/limite | Product + Architect |
| suporte e comunicação | Support + Product + Legal |

Nenhuma dessas decisões é implicitamente resolvida pela escolha do gateway. Cobrança real permanece bloqueada até autorização específica.
