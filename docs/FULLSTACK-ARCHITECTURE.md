# Fôlego — Documento de Arquitetura Full Stack

> Data: 15/10/2026  
> Versão: 1.0  
> Responsável: Aria / AIOX Architect  
> Estado: baseline brownfield e arquitetura-alvo para evolução SaaS; não autoriza implementação ou ação externa

## 1. Introdução

Este documento consolida frontend, backend, persistência, CLI, integrações, segurança e operação do Fôlego. Ele descreve o sistema que existe em `outputs/financas-pessoais/` e a direção contratada pelo [PRD SaaS](./PRD-SAAS.md), separando três classes de afirmação:

- **Implementado:** presente no código ou na configuração do pacote.
- **Contratado:** definido em PRD, ADR ou story aprovada, mas ainda não comprovado como implementado.
- **Pendente:** depende de decisão, fornecedor, contrato, ambiente, medição ou story futura.

Essa distinção é obrigatória para não apresentar o piloto privado como SaaS pronto. O Fôlego acompanha movimentos, dívidas e metas; não movimenta dinheiro, contrata crédito, negocia dívida, executa investimento nem presta consultoria financeira regulada. *(CON-010)*

### 1.1 Sistema existente

O Fôlego é brownfield. O pacote já reúne núcleo financeiro TypeScript, CLI, PWA React/Vite, shell Next.js/Vinext em Cloudflare Workers, persistência D1/Drizzle, autenticação do ChatGPT Sites e leitor bancário pessoal restrito ao proprietário. A API implementada usa `/api/cloud/*` e `/api/bank/*`; a API `/api/v1`, a conta interna por `account_id` e o schema v2 pertencem à SAAS-01, atualmente `Ready for Development`.

Não há starter novo a selecionar. A evolução preserva o pacote e introduz fronteiras modulares e adapters, evitando reescrita ou migração de plataforma sem requisito e evidência.

### 1.2 Fontes de verdade

| Assunto | Fonte primária |
| --- | --- |
| Produto e requisitos | [PRD-SAAS.md](./PRD-SAAS.md) |
| Direção modular SaaS | [SAAS-ARCHITECTURE.md](./SAAS-ARCHITECTURE.md) |
| Conta, identidade e sessão | [ADR-011-IDENTITY-SESSIONS.md](./ADR-011-IDENTITY-SESSIONS.md) |
| API e migração SAAS-01 | [SAAS-01-API-CONTRACT.md](./SAAS-01-API-CONTRACT.md), [SAAS-01-DATA-MIGRATION.md](./SAAS-01-DATA-MIGRATION.md) |
| Ameaças e isolamento | [SAAS-THREAT-MODEL.md](./SAAS-THREAT-MODEL.md) |
| Estado implementado | `package.json`, `src/`, `app/`, `server/`, `db/`, `tests/` |
| Identidade pública | [SAAS-02-IDENTITY-ARCHITECTURE.md](./SAAS-02-IDENTITY-ARCHITECTURE.md) |
| Privacidade | [SAAS-03-PRIVACY-ARCHITECTURE.md](./SAAS-03-PRIVACY-ARCHITECTURE.md) |
| Open Finance | [SAAS-04-OPEN-FINANCE-ARCHITECTURE.md](./SAAS-04-OPEN-FINANCE-ARCHITECTURE.md) |
| Cobrança | [SAAS-05-BILLING-ARCHITECTURE.md](./SAAS-05-BILLING-ARCHITECTURE.md) |
| WhatsApp | [WHATSAPP-INTEGRATION-ARCHITECTURE.md](./WHATSAPP-INTEGRATION-ARCHITECTURE.md) |

### 1.3 Decisões autônomas desta revisão

- `[AUTO-DECISION] Como executar a elicitação do template? → YOLO documentado` (razão: missão autônoma com PRD e contratos disponíveis; nenhuma ação externa foi autorizada).
- `[AUTO-DECISION] Qual estado orientar a arquitetura? → Brownfield primeiro, alvo SaaS por fases` (razão: o piloto está implementado; os módulos SaaS futuros ainda dependem de stories e gates).
- `[AUTO-DECISION] Fixar fornecedores futuros? → Não` (razão: IdP, Open Finance, billing, OCR/transcrição, custos e contratos permanecem pendentes no PRD).
- `[AUTO-DECISION] Substituir D1 agora? → Não` (razão: não há benchmark, carga, custo ou requisito aprovado que justifique migração; D1 versus PostgreSQL permanece decisão antes da beta paga).

### 1.4 Registro de alterações

| Data | Versão | Descrição | Autor |
| --- | --- | --- | --- |
| 15/10/2026 | 0.1 | Contexto brownfield e arquitetura de alto nível | Aria |
| 15/10/2026 | 1.0 | Template fullstack concluído e alinhado ao PRD SaaS, stories e contratos especializados | Aria |

## 2. Rastreabilidade do PRD

| Faixa | Decisão arquitetural | Estado |
| --- | --- | --- |
| FR-001–FR-008 | `account_id`, adapter de identidade, resolução server-side, sessão e recuperação | SAAS-01/02 contratado |
| FR-009–FR-017 | Núcleo funcional compartilhado por CLI/UI/API, centavos e validação integral | Implementado; regressão obrigatória |
| FR-018–FR-025 | snapshot, CAS, idempotência, histórico, offline e backup por conta | Legado implementado por `user_id`; v2 contratado |
| FR-026–FR-030 | migração aditiva, ledger, verificação e rollback | SAAS-01 contratado |
| FR-031–FR-034 | PWA responsiva e API independente do cliente | PWA implementada; API v1 contratada |
| FR-035–FR-039 | privacidade, exportação/exclusão e auditoria sanitizada | SAAS-03 pendente |
| FR-040–FR-046 | Open Finance comercial, consentimento, sync e revogação | SAAS-04 pendente |
| FR-047–FR-051 | entitlement, cobrança, cancelamento e checkout hospedado | SAAS-05 pendente |
| FR-052–FR-055 | CLI antes da UI e regras no núcleo/servidor | Implementado no piloto; expansão por story |
| FR-056–FR-066 | canal oficial WhatsApp, proposta e confirmação | SAAS-08 pendente |
| NFR-001–NFR-010 | isolamento, borda HTTP, segredo, logs, consistência e migração | Baseline existente; ampliação SAAS-01/02 |
| NFR-011–NFR-013 | backup/restore, objetivos operacionais e jobs resilientes | Contratado; metas pendentes |
| NFR-014–NFR-020 | acessibilidade, estados, capacidade e assíncrono | Parte testada no piloto; budgets pendentes |
| NFR-021–NFR-025 | quality gates, ambientes, telemetria e runbooks | Gates locais existentes; operação externa pendente |
| NFR-026–NFR-029 | privacidade e terceiros | SAAS-03 e revisão jurídica pendentes |
| NFR-030–NFR-036 | webhook e conteúdo do WhatsApp | SAAS-08 pendente |
| CON-001–CON-004 | preservar piloto; migração confirmada; conta interna; sem merge por email | Invariantes |
| CON-005–CON-007 | não reutilizar fluxo pessoal; contratos Open Finance e billing | Gates externos |
| CON-008–CON-014 | PWA/pt-BR/BRL, CLI first, story, monólito e sem metas inventadas | Direção obrigatória |
| CON-015–CON-018 | somente WhatsApp oficial, vínculo forte e confirmação de ambiguidade | Gate SAAS-08 |

## 3. Arquitetura de alto nível

### 3.1 Resumo técnico

O Fôlego segue um monólito modular TypeScript implantado como aplicação serverless, com PWA React, rotas server-side e núcleo funcional compartilhado com a CLI. No estado atual, o ChatGPT Sites fornece identidade e acesso privado, o Worker Vinext serve UI e API, e o D1 mantém snapshot, histórico e recibos por `user_id`. O alvo SaaS introduz `account_id` como propriedade canônica, API `/api/v1`, adapters de identidade e módulos internos de Banking, Entitlements, Billing, Privacy, Audit e Messaging. Processamento assíncrono entra somente nos fluxos que o exigem, como webhooks, sincronização bancária, mídia e cobrança, mantendo operações financeiras transacionais no mesmo boundary. A arquitetura privilegia migração aditiva, compatibilidade e rollback; nenhuma integração futura ativa antes dos gates do PRD.

### 3.2 Plataforma e infraestrutura

| Opção | Benefício | Custo/risco | Decisão |
| --- | --- | --- | --- |
| Sites + Workers + D1 | Reutiliza deploy, sessão, banco e testes existentes | Identidade e operação dependem do ambiente Sites | Baseline do piloto e SAAS-01 |
| Cloudflare direto + D1 | Maior controle de domínio, acesso e observabilidade | Exige substituir a sessão Sites e assumir operação | Reavaliar na SAAS-02/07 |
| Plataforma web + PostgreSQL gerenciado | Ecossistema amplo para SaaS e consultas relacionais | Migração de banco, identidade, operação e custo | Só após benchmark/ADR |

**Recomendação:** preservar Sites/Workers/D1 durante fundação e beta manual. A decisão de host público e D1 versus PostgreSQL deve comparar requisitos, migração, RTO/RPO, volume medido, custo e capacidade operacional. Não existe aprovação de troca nesta revisão.

**Host atual:** OpenAI Sites sobre Cloudflare Workers.  
**Serviços atuais:** Sites identity/access, Worker Vinext, assets PWA, D1 e Drizzle.  
**Região:** gerenciada pela plataforma; residência e transferências devem ser avaliadas antes da beta externa.  
**Serviços futuros:** IdP, fila, object storage, Open Finance, billing, WhatsApp e processadores de mídia — todos pendentes de seleção.

### 3.3 Estrutura do repositório

**Estrutura:** pacote fullstack isolado no repositório PedroHub.  
**Monorepo tool:** nenhum dentro do pacote.  
**Organização:** domínio/CLI/cliente em `src/`; rotas em `app/`; adapters server-side em `server/`; acesso D1 em `db/`/`drizzle/`; testes em `tests/`; evidências em `qa/`; documentação em `docs/`.

Separar pacotes ou serviços só quando houver reutilização, escala, isolamento de falha ou ciclo de deploy independente demonstrados. *(CON-013)*

### 3.4 Diagrama

```mermaid
flowchart LR
    U[Pessoa: browser/PWA] --> EDGE[HTTPS / Edge]
    CLI[CLI] --> CORE[Finance Core]
    EDGE --> UI[React PWA]
    EDGE --> BFF[Next/Vinext routes]
    UI --> BFF
    BFF --> ID[Identity adapter]
    ID --> AR[Account resolver]
    AR --> MOD[Monólito modular]
    MOD --> CORE
    MOD --> REPO[Repositories por account_id]
    REPO --> DB[(D1 atual / banco aprovado)]
    MOD -. futura .-> JOBS[Fila e jobs]
    JOBS -. futura .-> OF[Open Finance]
    JOBS -. futura .-> BILL[Billing]
    JOBS -. futura .-> WA[WhatsApp e mídia]
    MOD --> OBS[Logs métricas auditoria sanitizados]
```

### 3.5 Padrões arquiteturais

- **Monólito modular:** módulos no mesmo deploy, interfaces explícitas e sem acesso direto às tabelas alheias. Reduz complexidade operacional sem perder boundaries.
- **Ports and adapters:** domínio desconhece Sites, D1 e fornecedores. Permite substituir identidade, banco e gateway com impacto localizado.
- **BFF same-origin:** centraliza sessão, CSRF, validação, rate limit e redaction.
- **Account context:** toda operação recebe contexto resolvido no servidor; IDs do cliente não escolhem owner.
- **Repository por tenant:** `account_id` é obrigatório no acesso SaaS; consultas sem escopo são inválidas.
- **CAS e idempotência:** revisão base, mutation/event ID e receipt impedem overwrite e efeitos duplicados.
- **Transactional outbox ou fila durável, se disponível:** eventos externos são persistidos antes de processamento; a tecnologia depende da plataforma escolhida.
- **Strangler compatibility:** `/api/cloud/*` permanece adapter temporário durante SAAS-01; retirada exige story e evidência.
- **Progressive enhancement PWA:** shell instalável e leitura da cópia confirmada; APIs e respostas financeiras nunca entram no cache do service worker.
- **Fail closed:** falha de identidade, vínculo, assinatura, configuração ou store não usa fallback inseguro.

## 4. Pilha tecnológica

Versões abaixo são as instaladas no `package.json` em 15/10/2026. Dependências com `^` não devem ser descritas como versão efetiva sem consultar o lockfile. Tecnologias futuras continuam pendentes.

| Categoria | Tecnologia | Versão/estado | Uso | Evidência/decisão |
| --- | --- | --- | --- | --- |
| Linguagem | TypeScript | 5.9.3 | domínio, UI, API, CLI | Implementado |
| Runtime | Node.js | >=22.18 | CLI/build/test | Implementado |
| UI | React | 19.2.8 | PWA | Implementado |
| Fullstack shell | Next.js + Vinext | 16.3.8 / 1.1.0 | rotas e Worker | Implementado |
| Bundler | Vite | 8.3.4 | bundle PWA | Implementado |
| CSS | Tailwind CSS + CSS próprio | 4.2.1 | tokens e componentes | Implementado |
| Forms/schema | React Hook Form + Zod | ^7.85 / ^3.25 | validação de UI | Instalado; adoção por fluxo |
| API | REST JSON same-origin | atual `/api/cloud`; alvo `/api/v1` | contrato PWA/backend | Atual + contratado |
| Banco | Cloudflare D1 (SQLite) | gerenciado | persistência | Implementado; reavaliar antes beta paga |
| ORM/migration | Drizzle | 0.45.2 / kit 0.31.10 | schema e migrations | Implementado |
| Cache cliente | Cache Storage/local storage controlado | browser | shell e cópia confirmada | Implementado; sem API/SW |
| Object storage | Pendente | — | exportações e mídia futura | Seleção por story |
| Fila/jobs | Pendente | — | webhooks/sync/media | Seleção por plataforma |
| Identidade pública | Pendente | — | cadastro, recovery, MFA/passkey | SAAS-02 |
| Open Finance | Pendente | — | conexão comercial | SAAS-04 |
| Billing | Pendente | — | checkout e eventos | SAAS-05 |
| WhatsApp | Cloud API oficial ou BSP oficial | pendente | canal futuro | SAAS-08; configuração pendente |
| Testes unitários | `node:test` | runtime | domínio/API/adapters | Implementado |
| E2E/a11y | Playwright + axe | ^1.56 / ^4.11 | Chromium/WebKit e a11y | Implementado |
| Lint | ESLint | ^9.39 | qualidade | Implementado |
| Deploy/IaC | Sites/Wrangler | 4.149.0 | build/preview/deploy | Implementado; CI/CD público pendente |
| Observabilidade | logs e métricas da plataforma | parcial | operação | stack final pendente |

## 5. Modelos de dados conceituais

| Modelo | Responsabilidade | Propriedade/relacionamento |
| --- | --- | --- |
| `Account` | tenant individual e ciclo de vida | raiz de dados SaaS |
| `AuthIdentity` | `(provider, subject)` verificado | uma conta; unique por identidade |
| `AccountCurrent` | snapshot financeiro atual e revisão | exatamente uma conta |
| `AccountHistory` | revisões recuperáveis | conta + revisão |
| `AccountMutation` | receipt idempotente | conta + mutation ID |
| `MigrationLedger` | estado e hashes da migração | identidade legada + conta destino |
| `BankConnection` | consentimento/conexão externa | uma conta; ID externo server-side |
| `BankSyncRun` | job, cursor e resultado sanitizado | conexão + conta |
| `Entitlement` | direitos efetivos no servidor | conta; versão temporal |
| `BillingCustomer/Subscription/Event` | espelho do gateway | conta; IDs externos protegidos |
| `PrivacyRequest` | exportação/exclusão/correção | conta e estado |
| `AuditEvent` | ação administrativa/segurança | IDs pseudonimizados; sem conteúdo bruto |
| `ChannelLink/Inbound/Proposal` | WhatsApp e proposta | conta resolvida após vínculo |

O estado financeiro compartilhado preserva `State v1` com movimentos, dívidas, metas e conexões. Valores são centavos inteiros; datas civis usam `AAAA-MM-DD`. Uma evolução do schema de domínio exige versionamento e migração explícitos. *(FR-009–FR-017)*

```ts
type AccountContext = {
  accountId: string;
  status: 'active' | 'suspended' | 'deletion_pending';
  identityId: string;
  authenticatedAt?: string;
};

type MutationCommand = {
  expectedAccountId: string;
  baseRevision: number;
  mutationId: string;
};
```

Os tipos mostram contratos, não implementação concluída. Schema físico, índices e queries exigem revisão do Data Engineer na story correspondente.

## 6. Especificação de API

### 6.1 Princípios

- REST JSON UTF-8 e HTTPS; PWA usa mesma origem.
- Sessão e conta são verificadas no servidor.
- `account_id` não seleciona ownership em path, query, header ou body.
- Mutação valida origem, CSRF, content type, tamanho e schema.
- Resposta autenticada usa `private, no-store`, `Vary: Cookie` e correlation ID.
- Erros usam envelope estável e sanitizado.
- Rotas futuras só existem quando a story as implementar; não criar stubs que sugiram capacidade ativa.

### 6.2 Inventário

| Método/rota | Estado | Responsabilidade |
| --- | --- | --- |
| `GET/PUT /api/cloud/snapshot` | Implementado | snapshot legado por identidade Sites |
| `GET /api/cloud/history` | Implementado | histórico legado |
| `POST /api/cloud/restore` | Implementado | restore legado |
| `GET /api/cloud/health` | Implementado | saúde limitada |
| `GET /api/bank/status` | Implementado | configuração do reader pessoal |
| `POST /api/bank/sync` | Implementado | consulta pessoal owner-only |
| `GET /api/v1/account` | Contratado SAAS-01 | contexto interno de conta |
| `GET/PUT /api/v1/finance/snapshot` | Contratado SAAS-01 | snapshot por `account_id` |
| `GET /api/v1/finance/history` | Contratado SAAS-01 | histórico por conta |
| `POST /api/v1/finance/restore` | Contratado SAAS-01 | restore versionado |
| `/api/v1/identity/*` | Proposto SAAS-02 | cadastro, sessão, recovery e MFA |
| `/api/v1/privacy/*` | Proposto SAAS-03 | exportação, correção, exclusão |
| `/api/v1/banking/*` | Proposto SAAS-04 | connect, status, sync e revoke |
| `/api/v1/billing/*` | Proposto SAAS-05 | checkout, portal e estado |
| webhooks externos | Propostos | endpoints públicos isolados e autenticados |

### 6.3 Erro padrão

```json
{
  "error": {
    "code": "REVISION_CONFLICT",
    "message": "Existe uma versão mais recente.",
    "correlationId": "01J..."
  }
}
```

O cliente trata `400`, `401`, `403`, `404`, `409`, `413`, `415`, `429` e `503` conforme [SAAS-01-API-CONTRACT.md](./SAAS-01-API-CONTRACT.md). Dados internos e conteúdo financeiro não aparecem na resposta.

## 7. Componentes

| Componente | Responsabilidade | Interfaces | Dependências |
| --- | --- | --- | --- |
| PWA | jornada, estado visual, offline e confirmação | API v1 | browser, service worker |
| CLI | domínio e operação verificável | arquivos locais e comandos admin futuros | core, adapters |
| Finance Core | regras puras e validação | actions/state/summary/simulations | nenhuma infraestrutura |
| BFF/HTTP Edge | sessão, CSRF, schema, rate limit e resposta | REST | identity/account/services |
| Identity Adapter | verificar sessão externa | `VerifiedIdentity` | Sites atual; IdP futuro |
| Account Resolver | resolver/provisionar contexto | `AccountContext` | accounts/auth identities |
| Finance Repository | CAS, history e receipt por conta | port tipada | D1/store aprovado |
| Banking | consentimento, conexão, sync e revoke | port + jobs | provedor pendente |
| Entitlements | direito efetivo | consulta server-side | billing/admin autorizado |
| Billing | checkout e eventos normalizados | provider port + webhook | gateway pendente |
| Privacy | exportação, exclusão e retenção | jobs/objetos | store, fornecedores |
| Messaging | vínculo, webhook, mídia e proposta | jobs + core | Meta/BSP/processadores pendentes |
| Observability/Audit | métricas e eventos sanitizados | correlation ID | plataforma pendente |

```mermaid
flowchart TB
    HTTP[BFF] --> IAM[Identity + Account]
    HTTP --> FIN[Finance]
    HTTP --> PRIV[Privacy]
    HTTP --> ENT[Entitlements]
    IAM --> DATA[(Repositories)]
    FIN --> DATA
    PRIV --> DATA
    ENT --> DATA
    BANK[Banking] --> FIN
    BILL[Billing] --> ENT
    MSG[Messaging] --> FIN
    BANK --> JOBS[Jobs]
    BILL --> JOBS
    MSG --> JOBS
```

## 8. APIs externas

| Integração | Estado | Autenticação | Dados/riscos | Gate |
| --- | --- | --- | --- | --- |
| ChatGPT Sites identity | Implementada no piloto | sessão gerenciada | `subject` externo | substituição/continuidade na SAAS-02 |
| Meu Pluggy pessoal | Preparada, ativação real pendente | credenciais server-side + owner/item allowlist | dados bancários | não usar comercialmente *(CON-005)* |
| Open Finance comercial | Fornecedor pendente | contrato do provedor | consentimentos e movimentos | SAAS-04, contrato e teste autorizado |
| Billing | Gateway pendente | assinatura/webhook | cliente, assinatura, evento | SAAS-05, oferta/fiscal/suporte |
| WhatsApp | Conta/BSP/configuração pendentes | mecanismos oficiais | número, mensagem e mídia | SAAS-08, privacidade e segurança |
| OCR/transcrição | Pendente | credencial server-side | conteúdo financeiro | contrato, retenção e DPA aprovados |

Endpoints, rate limits, preço, região e retenção externos devem ser copiados da documentação/contrato vigente na story de implementação. Este documento não fixa valores voláteis.

## 9. Fluxos principais

### 9.1 Leitura e gravação financeira

```mermaid
sequenceDiagram
    participant P as PWA
    participant B as BFF
    participant I as Identity/Account
    participant F as Finance Service
    participant D as Repository
    P->>B: PUT snapshot + baseRevision + mutationId
    B->>I: verificar sessão e resolver AccountContext
    alt sessão/conta inválida
      I-->>B: erro fechado
      B-->>P: 401/403/503 sanitizado
    else válida
      B->>F: comando validado + AccountContext
      F->>D: transação CAS + history + receipt
      alt conflito
        D-->>F: revision conflict
        F-->>P: 409; pendência preservada
      else sucesso/retry idempotente
        D-->>F: revisão confirmada
        F-->>P: snapshot/revisão; cache local confirmado
      end
    end
```

### 9.2 Migração do piloto

```mermaid
sequenceDiagram
    participant U as Titular autenticado
    participant M as Migration service
    participant L as Legado
    participant V as Schema v2
    U->>M: confirmar associação
    M->>L: ler apenas subject autenticado
    M->>V: criar conta/identity e copiar em transação
    M->>M: comparar contagens e hashes
    alt divergência/falha
      M-->>U: interromper; origem preservada
    else verificado
      M->>V: ledger=verified
      M-->>U: resultado sanitizado
    end
```

### 9.3 Webhook futuro

```mermaid
sequenceDiagram
    participant X as Provedor externo
    participant W as Webhook edge
    participant E as Event store/fila
    participant J as Job
    participant S as Módulo de domínio
    X->>W: evento assinado
    W->>W: corpo bruto, assinatura, schema, replay
    W->>E: persistir ID idempotente
    W-->>X: 2xx após persistência
    E->>J: processar com retry limitado
    J->>S: comando normalizado e owner server-side
    S-->>J: resultado/auditoria
```

## 10. Schema e persistência

### 10.1 Estado atual

`cloud_current`, `cloud_history` e `cloud_mutations` usam `user_id`. O snapshot tem limite de 1 MiB, CAS por revisão, receipts idempotentes e retenção das últimas 50 versões. Esse schema é legado válido para o piloto, mas não é o alvo SaaS.

### 10.2 Alvo SAAS-01

O schema aditivo inclui `accounts`, `auth_identities`, `account_current`, `account_history`, `account_mutations` e `migration_ledger`. Foreign keys apontam para `accounts.id`; índices financeiros começam por `account_id`; `(provider, subject)` é único. A migration `0000` não é reescrita.

### 10.3 Extensões futuras

SAAS-02 a SAAS-05 podem acrescentar sessões/fatores, solicitações de privacidade, conexões/sync runs e clientes/assinaturas/eventos. O desenho físico, índices, constraints de exclusão e retenção serão fechados com Data Engineer nas respectivas stories. Nenhum token, secret, senha bancária ou dado completo de cartão entra no banco de domínio.

### 10.4 Consistência e backup

- operação financeira confirma snapshot, history e receipt em consistência transacional equivalente;
- evento externo é deduplicado antes de efeito;
- object storage futuro usa owner, expiração e criptografia aprovados;
- backup externo ao banco operacional e restore exercitado são gate da beta;
- RPO/RTO e retenção permanecem pendentes e não recebem números inventados.

## 11. Arquitetura frontend

### 11.1 Organização

```text
src/
├── core.ts          # domínio compartilhado
├── cli.ts           # operações locais
├── cloud.ts         # client cloud
├── main.ts          # PWA e composição
├── style.css
└── tokens.css
app/
├── route.ts         # shell
├── layout.tsx
├── chatgpt-auth.ts  # adapter atual
└── api/             # rotas server-side
```

O brownfield não usa um store global externo como fonte de verdade. Estado financeiro validado, cópia confirmada, pendência, demo e estado visual devem continuar distintos. Uma biblioteca de estado só entra se resolver complexidade medida e receber story.

### 11.2 Estado e cache

- servidor/revisão confirmados são a referência sincronizada;
- mutation pendente contém owner esperado, base revision e ID;
- troca de conta bloqueia envio de pendência antiga;
- demo usa namespace isolado;
- service worker armazena somente shell/assets aprovados;
- `/api`, sessão, exportações e conteúdo financeiro usam `no-store`.

### 11.3 Rotas e proteção

O edge verifica sessão antes de dados. A UI pode redirecionar ou ocultar controles para experiência, mas autorização ocorre novamente no servidor. A PWA futura não recebe secrets e não persiste tokens acessíveis a JavaScript quando a estratégia puder usar cookies seguros.

### 11.4 Acessibilidade e mobile

Viewports de 320, 390 e 1440 px, teclado, foco visível, nomes acessíveis, contraste, ausência de scroll horizontal e estados de loading/offline/conflito fazem parte da regressão. App nativo continua fora até evidência e arquitetura próprias. *(FR-031–FR-034, NFR-014–NFR-017)*

## 12. Arquitetura backend

### 12.1 Organização serverless

```text
app/api/             # adapters HTTP finos
server/              # serviços e integrações
db/ + drizzle/       # persistência e migrations
src/core.ts          # regras puras
src/*-cli.ts         # smokes/operações CLI
```

Handlers seguem: parse de borda → identidade verificada → conta resolvida → autorização/policy → serviço de domínio → repository/port → resposta normalizada. Um handler não consulta tabela de outro módulo nem interpreta identidade por conta própria.

### 12.2 Autenticação e autorização

```mermaid
sequenceDiagram
    participant C as Cliente
    participant H as HTTP Edge
    participant P as Identity Provider
    participant A as Account Resolver
    participant R as Repository
    C->>H: sessão
    H->>P: verificar
    P-->>H: VerifiedIdentity
    H->>A: provider + subject
    A-->>H: AccountContext
    H->>R: operação(accountId, ...)
    R-->>H: recurso da própria conta
```

SAAS-01 mantém Sites como adapter. SAAS-02 seleciona e introduz autenticação pública; nenhuma rota financeira suporta fallback por header do cliente.

### 12.3 Assíncrono

Requests interativos não aguardam sincronização bancária, OCR/transcrição, conciliação de cobrança ou exportação longa. Cada job registra estado, conta server-side, tentativa, próximo retry, erro sanitizado e dead-letter/estado terminal inspecionável. Tecnologia de fila permanece pendente.

## 13. Estrutura unificada alvo

O alvo preserva os diretórios atuais e acrescenta módulos apenas quando a story correspondente existir:

```text
outputs/financas-pessoais/
├── app/
│   └── api/
│       ├── cloud/            # adapter legado temporário
│       └── v1/               # API contratada por story
├── src/
│   ├── core.ts
│   └── *-cli.ts
├── server/
│   ├── identity/             # adapters e account resolver
│   ├── finance/
│   ├── privacy/              # SAAS-03
│   ├── banking/              # SAAS-04
│   ├── billing/              # SAAS-05
│   ├── messaging/            # SAAS-08
│   └── observability/
├── db/
├── drizzle/
├── tests/
├── qa/
└── docs/
```

É uma direção, não uma file list autorizada. Cada story decide arquivos efetivos e atualiza sua própria File List.

## 14. Workflow de desenvolvimento

### 14.1 Pré-requisitos e setup atual

```bash
cd outputs/financas-pessoais
npm run install:ci
npm run build
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0000_brainy_falcon.sql
```

Migrations são aplicadas em ordem e nunca reescritas depois de aplicadas. Dados reais não entram no ambiente local ou fixtures.

### 14.2 Comandos

```bash
npm run cli -- help
npm run cli:cloud -- smoke
npm run cli:bank -- smoke
npm run dev
npm run lint
npm run typecheck
npm test
npm run build
npm run test:ui
npm run test:cloud-ui
```

### 14.3 Configuração

Secrets atuais e futuros ficam em runtime server-side. Arquivos `.env.*` reais não são documentados, commitados ou copiados para chat. Variáveis públicas `VITE_*` nunca recebem credenciais. Cada ambiente tem bindings, chaves e provedores separados. *(NFR-004, NFR-024)*

## 15. Arquitetura de deployment

| Ambiente | Frontend/API | Dados | Finalidade | Gate |
| --- | --- | --- | --- | --- |
| Local | preview Vinext/Worker | D1 local + fixtures | desenvolvimento | disponível |
| Staging | pendente/isolado | store e credenciais próprios | migrations, integrações e smoke | autorização + DevOps |
| Produção piloto | Site privado atual | D1 do piloto | uso privado preservado | nenhuma mudança por estes docs |
| Produção SaaS | pendente | dados/segredos próprios | beta/lançamento | fases 2–5 do PRD |

Build do pacote é `npm run build`. Publicação, domínio, CI/CD remoto, migrations hospedadas e rollout pertencem ao DevOps e exigem autorização aplicável. A implantação usa migration aditiva, feature flags fail-closed, observação e rollback; nenhum documento aqui publica ou muda tráfego.

## 16. Segurança e desempenho

### 16.1 Segurança

- CSP sem `unsafe-eval` em produção, escape padrão e conteúdo externo tratado como não confiável;
- HTTPS/HSTS no domínio público; cookies `Secure`, `HttpOnly`, `SameSite` quando houver sessão própria;
- CSRF/origin/content-type/schema/size em toda mutação;
- rate limit por IP, identidade, conta e operação conforme ambiente;
- secrets com privilégio mínimo, rotação e redaction;
- tenant scoping em rota, repository, job, cache, exportação e objeto;
- ações sensíveis exigem autenticação recente conforme threat model;
- dependências e advisories são gates de release, não garantias permanentes;
- suporte e auditoria não expõem snapshots, descrições, saldos ou payload externo bruto.

### 16.2 Desempenho

O limite implementado de snapshot é 1 MiB. Os demais budgets de bundle, latência, volume, fila, throughput e storage serão medidos e aprovados antes da beta externa. *(NFR-018–NFR-020, CON-014)*

O desenho evita bloqueio interativo por integrações externas, pagina dados, limita corpo e tempo, e mantém índices iniciados por `account_id`. Cache server-side só será introduzido com regra de invalidação e isolamento provada; conteúdo financeiro autenticado não usa CDN compartilhado.

## 17. Estratégia de testes

```text
          E2E / dispositivo / integração autorizada
                   Integração HTTP + D1
         Unidade frontend       Unidade backend/core
```

| Camada | Cobertura exigida |
| --- | --- |
| Core | centavos, datas, movimentos, dívidas, metas, validação e simulações |
| Repository | CAS, idempotência, history, restore, tenant scope e fault injection |
| HTTP | sessão, CSRF, schema, size, status, headers e erro sanitizado |
| Migração | vazio, preenchido, concorrente, reexecução, divergência e rollback |
| PWA | 320/390/1440, teclado, foco, offline, conflito, instalação e troca de conta |
| Webhooks/jobs | assinatura, replay, fora de ordem, retry, dead letter e efeito único |
| Segurança | matriz T01–T20 e extensões específicas por integração |
| Externo | sandbox/ambiente autorizado e evidência separada de fixture/local |

`npm run lint`, `npm run typecheck`, `npm test` e `npm run build` são gates mínimos. Suites Playwright relevantes rodam em Chromium e WebKit. Teste local não prova staging, produção, banco conectado, billing, entrega de mensagem ou dispositivo físico.

## 18. Padrões de código críticos

- **CLI first:** contrato e operação verificável precedem controles de UI. *(CON-011)*
- **Story binding:** nenhuma implementação SaaS sem story e critérios. *(CON-012)*
- **Type sharing:** request/response e domínio têm uma definição canônica compartilhada.
- **HTTP adapter fino:** rota não contém regra financeira ou autorização duplicada.
- **Conta obrigatória:** repository SaaS não aceita `account_id` opcional.
- **Money/date:** centavos inteiros e `AAAA-MM-DD` no domínio.
- **No direct provider calls from UI:** browser usa BFF; secrets nunca chegam ao cliente.
- **Error allowlist:** códigos estáveis e mensagem segura; stack e payload ficam fora.
- **Environment access:** configuração é validada em módulo server-side; ausência falha fechado.
- **Migration immutability:** migration aplicada não é editada.
- **Observability privacy:** logs por allowlist, nunca por serialização indiscriminada.

| Elemento | Convenção | Exemplo |
| --- | --- | --- |
| Tipos/componentes | PascalCase | `AccountContext`, `FinanceSummary` |
| Funções/variáveis | camelCase | `resolveAccount` |
| Rotas REST | minúsculas, substantivos | `/api/v1/finance/history` |
| Tabelas/colunas | snake_case | `account_mutations` |
| IDs idempotentes | UUID/ID externo validado | `mutationId`, `eventId` |
| Códigos de erro | SCREAMING_SNAKE_CASE | `REVISION_CONFLICT` |

## 19. Tratamento de erros

```mermaid
sequenceDiagram
    participant C as Cliente
    participant H as Handler
    participant S as Service
    participant O as Observability
    C->>H: request + correlation ID opcional
    H->>H: validar borda e gerar/substituir ID
    H->>S: comando tipado
    alt erro esperado
      S-->>H: DomainError(code,status)
    else erro inesperado
      S-->>H: exceção interna
      H->>O: evento sanitizado
    end
    H-->>C: envelope seguro + correlation ID
```

O frontend mapeia códigos para estados acionáveis, preserva tentativa local quando aplicável e nunca substitui dados por vazio após falha. Retry automático só ocorre quando a operação é idempotente e respeita `Retry-After`/backoff. Circuit breaker ou degradação entram apenas onde a integração e telemetria justificarem.

## 20. Monitoramento e observabilidade

### 20.1 Stack

- **Frontend:** erros JS, Core Web Vitals e estados de sync sem conteúdo financeiro; ferramenta pendente.
- **Backend:** logs estruturados, métricas por rota/job e correlation ID; stack gerenciada final pendente.
- **Error tracking:** ferramenta pendente, com redaction e região/retention aprovadas.
- **Audit:** trilha de segurança/admin separada de logs de diagnóstico.

### 20.2 Métricas

- autenticação, recovery, MFA e sessões revogadas;
- request rate, status, latência e rate limit por rota normalizada;
- conflitos, retries idempotentes, divergências de migração e rollback;
- idade/profundidade de fila, tentativa e dead letters;
- solicitações de privacidade, exportação, exclusão e tombstones;
- conexão/sync/reconexão/revogação bancária;
- eventos billing recebidos, duplicados, falhos e divergentes;
- webhooks WhatsApp, mídia e propostas por estado;
- restores de backup e exercícios de recuperação.

Alertas, responsáveis, SLO, RTO/RPO e thresholds serão definidos antes da beta externa com baseline real. Logs permitidos incluem IDs internos pseudonimizados, etapa, duração, código e versão; conteúdo sensível permanece proibido. *(NFR-006, NFR-012, NFR-023, NFR-025)*

## 21. Gates e checklist arquitetural

| Gate | Evidência necessária | Situação |
| --- | --- | --- |
| Piloto preservado | acesso privado e origem intactos | Baseline; não alterado |
| SAAS-01 | conta v2, API, migration, rollback e isolamento | Story pronta; implementação não verificada |
| SAAS-02 | IdP, recovery, MFA/passkey, sessões e suporte | Arquitetura criada; fornecedor pendente |
| SAAS-03 | inventário, direitos, retenção, backups e jurídico | Arquitetura criada; decisões humanas pendentes |
| SAAS-04 | contrato comercial, consentimento, sandbox e revogação | Arquitetura criada; fornecedor pendente |
| SAAS-05 | oferta, gateway, fiscal, conciliação e suporte | Arquitetura criada; tudo comercial pendente |
| SAAS-06/07 | SLO, alertas, backup, incidente e operação beta | Pendente |
| SAAS-08 | Meta/BSP, mídia, privacidade, confirmação e reversão | Arquitetura revisada; configuração pendente |

Checklist do template: introdução, alto nível, stack, modelos, API, componentes, APIs externas, workflows, persistência, frontend, backend, estrutura, desenvolvimento, deployment, segurança/desempenho, testes, padrões, erros e observabilidade estão cobertos. O resultado é **aprovado como baseline documental com pendências**, não como production readiness.

### 21.1 Resultado do Architect Solution Validation Checklist

Projeto avaliado: full stack com PWA. Nenhuma seção frontend foi omitida. Veredito: **CONCERNS para a arquitetura SaaS completa; suficiente como baseline e para decompor stories, sem autorizar produção**.

| Seção do checklist | Resultado | Evidência e lacuna material |
| --- | --- | --- |
| 1. Requirements alignment | PASS com pendências externas | FR-001–FR-066, NFR-001–NFR-036 e CON-001–CON-018 estão mapeados; metas de desempenho e decisões legais permanecem deliberadamente abertas |
| 2. Architecture fundamentals | PASS | diagramas, módulos, ports/adapters, BFF, account context e fluxos definidos |
| 3. Stack and decisions | CONCERNS | stack brownfield possui versões; IdP, fila, storage, Open Finance, billing e observabilidade final não estão selecionados |
| 4. Frontend design | CONCERNS | PWA, estado, cache, API, acessibilidade e estrutura cobertos; catálogo de componentes, rotas de páginas e budgets de frontend dependem da story/UX |
| 5. Resilience and operations | CONCERNS | retry, idempotência, fail-closed, rollback e ambientes definidos; thresholds, sizing, SLO/RTO/RPO, CI/CD/IaC e stack de alertas estão pendentes |
| 6. Security and compliance | CONCERNS | threat model, tenant scope, sessão, CSRF, redaction e secrets definidos; IdP, RBAC admin, retenção e contratos/DPA dependem de seleção/revisão |
| 7. Implementation guidance | PASS para planejamento | estrutura, padrões, testes e comandos definidos; cada implementação ainda exige story e File List próprias |
| 8. Dependencies and integrations | CONCERNS | integrações e fallbacks mapeados; licenças, quotas, versões externas, custos e contratos devem ser confirmados na story |
| 9. AI agent suitability | PASS com gate | interfaces e limites explícitos, estados separados e anti-invenção; agentes não podem preencher pendências de fornecedor/policy |
| 10. Accessibility | CONCERNS | teclado, foco, contraste, nomes acessíveis, viewports e axe cobertos; alvo WCAG e teste manual de screen reader precisam de decisão/roteiro |

Riscos prioritários: acesso horizontal por conta; migração/restauração que reatribui dados; tomada de conta/recovery; webhook/job duplicando efeitos; exclusão ou revogação parcial apresentada como concluída. As respostas são, respectivamente, `AccountContext` server-side e matriz A/B; ledger/hash/rollback/tombstone; IdP/reauth/MFA e sessão revogável; inbox + ID idempotente + máquina de estados; e orquestração por etapas com estado parcial observável.

Itens obrigatórios antes de qualquer beta externa: SAAS-01 verificada, IdP e recovery aprovados, SAAS-03 operacional, ambientes separados, backup/restore testado, SLO/RTO/RPO e alertas definidos, suporte/incidente ensaiados e revisão Security/Privacy/Legal/QA. Itens específicos de SAAS-04/05/08 só se tornam implementáveis após fornecedor, contrato, custo e policy aprovados.

## 22. Decisões pendentes e trade-offs

| Decisão | Opções/critério | Consequência de adiar |
| --- | --- | --- |
| IdP público | recovery, MFA/passkey, sessões, exportação de identidade, custo e região | bloqueia beta externa |
| Host público | manter plataforma ou operar Cloudflare/outro host | bloqueia desenho final de sessão e observabilidade |
| D1 ou PostgreSQL | carga, migração, transação, backup, tooling, custo | aceitável até medição; não bloquear SAAS-01 |
| Fila/object storage | suporte da plataforma, durabilidade, TTL, região e custo | bloqueia webhooks/media/exportações em produção |
| Retenção/base legal | inventário e parecer jurídico por categoria | bloqueia beta externa e exclusão definitiva |
| Open Finance | contrato, cobertura, sandbox, webhooks, consentimento e suporte | bloqueia SAAS-04 real |
| Billing | checkout, Pix/cartão, eventos, fiscal, estorno, portal e custo | bloqueia beta paga |
| WhatsApp/BSP | conta, número, template, preço, região e suporte | bloqueia SAAS-08 real |
| OCR/transcrição | precisão medida, retenção, treinamento, suboperadores e custo | canal pode começar somente por texto |
| Retenção/RPO/RTO/SLO | risco, jurídico, capacidade e baseline | bloqueia beta externa |
| Planos/preço/limites | pesquisa e validação de oferta | bloqueia entitlement comercial |

Cada escolha envolve compatibilidade com o piloto, migração reversível, segurança por conta e custo operacional. Uma decisão futura não reclassifica automaticamente o estado atual nem autoriza contratação, publicação ou tratamento de dados reais.
