# Story SAAS-01 — Conta interna, identidade neutra e isolamento multiusuário

## Status

In Progress

Implementação local iniciada em 20/10/2026 pelo goal autorizado nesta conversa.
Baseline, política de agentes e evidências estão em
`outputs/financas-pessoais/qa/IMPLEMENTATION-GOAL-TRACKER.md`.
O status não representa aceite de QA, migração real ou autorização de publicação.

O Product Owner validou o `PRD-SAAS.md` e esta story para desenvolvimento da fundação. A entrega técnica termina em ambiente local e, somente quando houver ambiente separado e autorização aplicável, em staging com dados sintéticos. Publicação, migração de dados pessoais, abertura pública, ativação de integrações externas e alteração do piloto privado exigem gates posteriores.

## Executor Assignment

```yaml
executor: "@dev"
quality_gate: "@architect"
quality_gate_tools:
  - schema-and-migration-review
  - api-v1-contract-tests
  - tenant-isolation-negative-tests
  - rollback-and-compatibility-rehearsal
  - pwa-web-mobile-regression
  - npm-quality-gates
```

O trabalho de schema/migration requer revisão do `@data-engineer`; o `@architect` verifica aderência aos contratos como quality gate da matriz dinâmica, e o parecer final de qualidade permanece com `@qa` conforme a Constitution.

## Story

**Como** pessoa física convidada para usar o Fôlego,
**quero** que minha identidade autenticada seja vinculada a uma conta interna e que toda operação financeira seja autorizada por essa conta,
**para** acessar meus próprios dados com segurança no computador e no celular sem risco de mistura com os dados de outra pessoa.

## Contexto e valor

O piloto privado já possui PWA, núcleo financeiro, persistência local, API cloud, D1, CAS, histórico, restauração e isolamento pelo `userId` do ChatGPT Sites. A fundação SaaS precisa retirar esse identificador externo do domínio financeiro, introduzir `account_id` canônico e preservar o comportamento validado enquanto a migração é ensaiada de forma aditiva e reversível.

SAAS-01 é a primeira entrega da fundação. Ela não cria cadastro público, cobrança, Open Finance comercial ou aplicativo nativo. Seu resultado é uma fronteira de identidade neutra, API `/api/v1`, persistência por conta, compatibilidade temporária com `/api/cloud/*`, CLI operacional, observabilidade sanitizada e evidência de isolamento entre duas contas.

[Source: `outputs/financas-pessoais/docs/PRD-SAAS.md#fundação-técnica--saas-01`]  
[Source: `outputs/financas-pessoais/docs/SAAS-ARCHITECTURE.md#fases-e-gates`]  
[Source: `outputs/financas-pessoais/docs/ADR-011-IDENTITY-SESSIONS.md#contexto`]

## Rastreabilidade de requisitos

| Requisito | Cobertura nesta story |
|---|---|
| FR-001–FR-005, FR-008 | Conta interna, identidade `(provider, subject)`, `AccountContext` server-side e autorização obrigatória por `account_id`. |
| FR-009–FR-016 | Regressão do núcleo existente: movimentos, resumo mensal, dívidas, metas, vínculos e centavos inteiros permanecem inalterados. |
| FR-017–FR-020, FR-024 | Validação do snapshot, current/history por conta, CAS, idempotência e restore como nova revisão. |
| FR-021–FR-023, FR-025 | Cópia confirmada, pendências, conflito, offline e backup/importação continuam separados por conta e preservam a origem. |
| FR-026–FR-030 | Migração aditiva, confirmação explícita, ledger verificável, rollback e proibição de merge por email. |
| FR-031–FR-034 | Regressão da PWA desktop/mobile e API independente da interface; cliente nativo permanece fora de escopo. |
| FR-038 | Auditoria sanitizada de provisionamento, migração e falhas de autorização. |
| FR-052–FR-055 | Operação da fundação por CLI antes da UI; domínio e autorização permanecem no servidor. |
| NFR-001–NFR-010 | Isolamento negativo, sessão, borda HTTP, secrets, logs, abuso, consistência e migration recuperável. |
| NFR-014–NFR-016 | Regressão responsiva, acessível e estados honestos de sync/conflito. |
| NFR-021–NFR-024 | Gates, testes de autorização/migração/rollback, correlation ID e ambientes separados. |
| CON-001–CON-004 | Piloto preservado, nenhuma migração real sem confirmação, conta interna canônica e nenhum merge por email. |
| CON-008–CON-009 | PWA em pt-BR/BRL e conta individual; aplicativo nativo fora desta story. |
| CON-011–CON-014 | CLI first, story válida, monólito modular e ausência de metas/capacidade inventadas. |

Requisitos de recuperação pública/MFA (FR-006–FR-007), privacidade completa (FR-035–FR-039, exceto auditoria-base), Open Finance (FR-040–FR-046), billing (FR-047–FR-051) e WhatsApp (FR-056–FR-066, NFR-030–NFR-036 e CON-015–CON-018) permanecem para stories próprias.

## Acceptance Criteria

1. **CLI first e contrato operacional.** Antes de qualquer adaptação visual, existe uma CLI da fundação capaz de: executar preflight; provisionar uma conta para identidade verificada; inspecionar vínculo de identidade sem revelar `subject`, email ou conteúdo financeiro na saída padrão; verificar a migration; e executar/ensaiar rollback. Cada comando retorna código de saída determinístico, suporta saída JSON sanitizada e tem teste automatizado de sucesso e falha. A interface final e os nomes dos comandos ficam documentados no README do pacote. *(FR-052–FR-055, NFR-006, NFR-023, CON-011)*

2. **Schema v2 aditivo.** Uma migration Drizzle nova, sem editar `drizzle/0000_brainy_falcon.sql`, cria `accounts`, `auth_identities`, `account_current`, `account_history`, `account_mutations` e `migration_ledger`, com foreign keys para `accounts.id`, índices iniciados por `account_id`, unicidade de `(provider, subject)` e constraints equivalentes de revisão, motivo e idempotência. O nome lógico registrado no ledger é `saas-account-identity-v1`; o nome físico gerado pelo Drizzle é registrado na File List. Aplicar a migration duas vezes pelo mecanismo oficial não duplica estrutura nem dados. *(FR-001–FR-003, FR-018–FR-020, FR-026, NFR-009–NFR-010, CON-003–CON-004)*

3. **Identidade e provisionamento no servidor.** O adapter do ChatGPT Sites produz `VerifiedIdentity`; um `AccountResolver` resolve ou cria `accounts` + `auth_identities` na mesma transação e entrega somente `AccountContext` ao domínio/repositórios. Sessão ausente/inválida retorna 401 sem provisionar; identidade válida sem autorização de provisionamento retorna 403; conta suspensa retorna 403; provider indisponível retorna 503 sem fallback para headers do browser. Dois logins concorrentes do mesmo `(provider, subject)` convergem para uma conta. Mesmo email com subjects/providers diferentes produz contas distintas. *(FR-001–FR-004, FR-008, FR-030, NFR-002, NFR-007, CON-003–CON-004)*

4. **API v1 independente da interface.** São implementados os contratos `GET /api/v1/account`, `GET|PUT /api/v1/finance/snapshot`, `GET /api/v1/finance/history`, `POST /api/v1/finance/restore` e `GET /api/v1/health`, com formatos e estados HTTP definidos no contrato. `account_id` não é aceito como seletor de ownership em path, query, header ou body; `expectedAccountId` é somente precondição e incompatibilidade retorna 409 antes da escrita. Respostas autenticadas usam `Cache-Control: private, no-store`, `Vary: Cookie` e `X-Correlation-Id`; erros seguem o envelope padrão e não expõem stack, SQL, token, identidade externa ou dados financeiros. *(FR-004–FR-005, FR-008, FR-033, NFR-003, NFR-006–NFR-007, NFR-023)*

5. **Persistência financeira por conta.** Snapshot, histórico e recibos de mutação usam `account_id` obrigatório em todas as queries. CAS recusa revisão desatualizada; retry com o mesmo mutation ID e mesmo conteúdo retorna o resultado já aceito sem nova revisão enquanto essa revisão estiver retida; após sua poda, retorna 409 `MUTATION_RESULT_PRUNED` preservando o receipt e sem novo efeito, conforme o contrato API e a semântica legada; reutilização do ID com conteúdo diferente retorna 409; restore só aceita revisão da própria conta e cria nova revisão. Snapshot inválido ou maior que 1 MiB retorna 400/413 sem alterar current, history ou receipts. A retenção continua limitada às 50 revisões mais recentes por conta, sem permitir repetição de mutação antiga podada do histórico. *(FR-005, FR-017–FR-020, FR-024, NFR-001, NFR-003, NFR-009, NFR-019)*

6. **Migração aditiva, confirmada e verificável.** O processo M0–M4 só considera a identidade autenticada atual, exige confirmação explícita antes de copiar dados do piloto e copia current, history e mutation receipts preservando revisões, timestamps, motivos, hashes e IDs. `migration_ledger` só recebe `verified` após igualdade de contagens e hashes canônicos. Reexecução, execução concorrente, conta vazia, snapshot legado inválido e falha injetada em cada etapa preservam a origem e não produzem duplicação, merge ou estado vazio. Nenhuma associação usa email. *(FR-026–FR-030, NFR-010, NFR-022, CON-001–CON-004)*

7. **Compatibilidade legada controlada.** `/api/cloud/*` continua funcional por adapter e mantém a semântica atual de CAS durante toda a SAAS-01. As flags `FOLEGO_SAAS_V2_READ_ENABLED`, `FOLEGO_SAAS_V2_WRITE_ENABLED` e `FOLEGO_SAAS_V2_SHADOW_WRITE_ENABLED` têm default `false` e valor inválido falha fechado. A janela de compatibilidade começa no primeiro ensaio M3 em staging e permanece aberta ao fim desta story: não há corte nem remoção de tabela/rota legada. Qualquer corte requer story própria após ledger `verified` para todas as identidades esperadas, duas verificações completas consecutivas sem divergência, rollback exercitado e aprovação QA/DevOps. *(FR-018–FR-020, FR-028–FR-029, NFR-009–NFR-010, CON-001–CON-002)*

8. **Rollback sem perda.** O rollback desliga leitura/escrita v2, mantém tabelas v2 para diagnóstico e retorna ao adapter legado somente quando não houve mutação exclusiva v2 ou quando a sombra foi comprovadamente consistente. Se houver divergência, o comando interrompe com erro, preserva ambos os estados e exige reconciliação; nunca aplica “última escrita vence”. O ensaio local/staging prova retorno exato ao estado anterior ao corte e registra responsável, motivo, correlation ID e resultado sem conteúdo financeiro. *(FR-023, FR-028–FR-029, NFR-010, NFR-022–NFR-023)*

9. **Isolamento e controles negativos.** Com contas A e B, testes de rota e repositório provam que A não lê, grava, restaura, enumera, usa mutation receipt nem cache de B. Headers forjados, sessão ausente/trocada/revogada, origem cross-site, CSRF ausente, content type/método inválido, corpo excessivo e IDs enviados pelo cliente são recusados conforme contrato. Logs e métricas são inspecionados para garantir ausência de email, subject, cookies, tokens, descrições, saldos, snapshots e payloads brutos. Todos os cenários T01–T18 aplicáveis recebem teste ou justificativa explícita; T19 cobre falha de identidade/D1 e rollback; T20 é verificado no contrato da API. *(FR-004–FR-005, FR-008, NFR-001–NFR-008, NFR-022–NFR-023)*

10. **Núcleo, PWA web/mobile e offline preservados.** A suíte existente continua provando movimentos, resumo mensal, dívidas, metas, vínculos, centavos inteiros, backup e importação JSON. A PWA usa `/api/v1` sem reimplementar autorização no cliente. Cache e pendências v2 são separados por `account_id` somente depois de resolução autenticada; cache legado não é atribuído ao primeiro login, troca A→B bloqueia envio pendente de A e o service worker não armazena `/api`, sessão, exportação ou resposta financeira. Regressão Chromium e WebKit valida 320, 390 e 1440 px, teclado, foco visível, ausência de scroll horizontal, instalação/manifest, estado offline honesto, conflito e atualização sem descarte de mutações pendentes. *(FR-009–FR-016, FR-021–FR-025, FR-031–FR-034, NFR-014–NFR-016, CON-008–CON-009)*

11. **Observabilidade e gates.** Provisionamento, resolução, migração, divergência, 401/403/409/429/503 e rollback emitem métricas agregadas e eventos com correlation ID, etapa, duração, código e IDs internos pseudonimizados. A entrega passa, dentro de `outputs/financas-pessoais`, por `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` e suites Playwright relevantes em Chromium/WebKit. O relatório separa unitário, integração D1 local, staging e dispositivo físico; nenhuma evidência local é apresentada como produção. *(FR-038, NFR-006, NFR-021–NFR-024)*

12. **Limites da entrega preservados.** Nenhum código desta story publica o Site, migra dados pessoais reais, abre cadastro público, muda o acesso privado, conecta banco, contrata provedor, ativa cobrança ou inicia app nativo. A futura integração oficial do WhatsApp — recebimento de texto, áudio, foto ou documento para atualizar o Fôlego — fica fora de escopo e exige contrato técnico, threat model e story próprios. A SAAS-01 não cria tabela, endpoint ou processamento de canal; apenas entrega os contratos de `account_id`, autorização e idempotência que a integração futura deverá reutilizar. *(CON-001–CON-010, CON-015–CON-018)*

## Scope

### Inclui

- conta interna e vínculo de identidade neutro;
- adapter inicial do ChatGPT Sites;
- schema v2 e migration aditiva;
- API `/api/v1` de conta, snapshot, histórico, restore e health;
- CLI de provisionamento, inspeção, preflight, verificação e rollback;
- compatibilidade com `/api/cloud/*`, flags e ledger;
- namespace local por conta e regressão PWA web/mobile;
- observabilidade sanitizada e matriz de testes negativos.

### Fora de escopo

- cadastro público, recuperação, MFA/passkey e provedor de identidade público (SAAS-02);
- exportação/exclusão completas, retenção jurídica e canal do titular (SAAS-03);
- Open Finance comercial, migração do Meu Pluggy ou conexão bancária multiusuário (SAAS-04);
- planos, checkout, cobrança e entitlement comercial (SAAS-05);
- publicação, produção, abertura do piloto ou migração de dados pessoais reais;
- aplicativo nativo, App Store e Play Store;
- integração com WhatsApp, vínculo de telefone, ingestão ou processamento de texto, áudio, foto e documento; isso exige pesquisa, contrato oficial, consentimento, threat model e story futura.

## Tasks / Subtasks

- [ ] **Task 1 — Fechar preflight e contratos executáveis da fundação** (AC: 1, 4, 7, 11)
  - [x] Registrar no README a CLI, os códigos de saída, os comandos de preflight/verificação/rollback, as três flags e seus defaults.
  - [x] Criar testes contratuais da API v1 e fixtures sanitizadas antes de alterar a UI.
  - [x] Confirmar no emulador local a disponibilidade de D1, bindings e migration `0000` sem tocar dados pessoais; registrar staging como não executado até existir ambiente separado e autorização aplicável.
  - [x] Documentar o relatório de baseline e o plano de evidência por ambiente.

- [ ] **Task 2 — Implementar conta, identidade e autorização central** (AC: 2, 3, 9)
  - [x] Modelar `accounts`, `auth_identities` e `AccountContext` conforme ADR-011.
  - [x] Implementar porta `IdentityProvider`, adapter ChatGPT Sites e `AccountResolver` server-side.
  - [x] Fazer provisionamento transacional/convergente e estados 401/403/503.
  - [x] Garantir que repositórios recebam `account_id` obrigatório e não aceitem ownership do cliente.
  - [x] Testar concorrência, provider indisponível, conta suspensa, headers forjados e email repetido.

- [ ] **Task 3 — Implementar schema v2 e migration aditiva** (AC: 2, 6, 7, 8)
  - [x] Gerar migration Drizzle nova para as seis tabelas e revisar constraints/índices/FKs com `@data-engineer`.
  - [x] Implementar M0–M4 e ledger `saas-account-identity-v1`, sem alterar ou apagar schema legado.
  - [x] Implementar hashes/contagens canônicos, confirmação explícita e retomada segura.
  - [x] Implementar flags fail-closed e adapter de compatibilidade; não executar M5/corte.
  - [x] Implementar e ensaiar rollback/fault injection com dados sintéticos.

- [ ] **Task 4 — Implementar CLI e observabilidade** (AC: 1, 6, 8, 11)
  - [x] Expor comandos de account provision, identity inspect, migration preflight, verify e rollback.
  - [x] Sanitizar saída e impedir impressão de identidade externa, email ou snapshot.
  - [x] Emitir correlation ID, métricas por etapa e códigos estáveis de falha.
  - [x] Testar códigos de saída, JSON e redaction dos comandos.

- [ ] **Task 5 — Implementar API `/api/v1` e persistência por conta** (AC: 4, 5, 7, 9)
  - [x] Criar rotas account, finance/snapshot, finance/history, finance/restore e health.
  - [x] Preservar validação de domínio, CAS, idempotência, retenção de 50 versões e limite de 1 MiB.
  - [x] Manter `/api/cloud/*` via adapter sem adicionar funcionalidade SaaS nova às rotas legadas.
  - [x] Aplicar origem/CSRF/content type/tamanho/rate limit e headers de cache/correlation.
  - [x] Executar testes de equivalência v1/legado durante a janela de compatibilidade.

- [ ] **Task 6 — Adaptar cliente e namespace PWA** (AC: 10)
  - [x] Migrar o client para contratos v1 mantendo cópia confirmada, pendências e conflitos separados.
  - [x] Criar namespace v2 somente após `account_id` autenticado e bloquear troca de conta com pendência.
  - [x] Verificar que o service worker exclui APIs, sessão e dados financeiros (SW real local em Chromium/WebKit; compatibilidade hospedada pendente).
  - [x] Preservar, com a suíte existente, movimentos, resumos, dívidas, metas, vínculos, centavos inteiros, demo, backup/importação e estado bancário atual sem ampliar escopo (46 UI local no checkpoint anterior; 31 jornadas legacy em Worker/D1 descartáveis neste incremento; banco usa fixtures declaradas).

- [ ] **Task 7 — Executar matriz de segurança e regressão** (AC: 5, 6, 8–11)
  - [ ] Cobrir duas contas A/B em cada recurso/rota e cenários T01–T20 aplicáveis.
  - [x] Cobrir migração vazia/preenchida, reexecução, concorrência, 51 revisões, retry podado, falha parcial e rollback.
  - [ ] Concluir regressão Chromium/WebKit em 320/390/1440 px, teclado, foco, offline e conflito (matrizes DOM/SW locais aprovadas; H5 ampliado/WebKit e instalação física/ambiente publicado ainda não comprovados).
  - [x] Rodar lint, typecheck, testes e build do pacote (checkpoint local 365 testes; build hospedado isolado com fontes equivalentes e flag pública explícita; no transporte QA final, independente runtime 9/9 H0 + 33/33 v1 e legacy 31/31; não encerra ameaças e dependências pendentes).
  - [x] Concluir capacidade H6 P0–P3 no recorte local sintético com revisão independente e cleanup (não encerra H5 nem obrigações companion).
  - [ ] Registrar riscos residuais, evidências por ambiente, Dev Agent Record e File List efetiva.

- [ ] **Task 8 — Handoff e bloqueio de ações externas** (AC: 11, 12)
  - [ ] Obter revisão arquitetural do contrato/migration e parecer do QA.
  - [ ] Manter flags v2 desligadas fora do ensaio autorizado e não publicar/deployar.
  - [ ] Não migrar dados reais; preparar plano de staging para autorização separada.
  - [ ] Manter WhatsApp, banco, billing, cadastro público e app nativo em backlog/documentação futura.

## Dev Notes

### Arquitetura e limites

- A arquitetura é monólito modular no edge/BFF. Conta, identidade, finanças, migração e observabilidade permanecem módulos internos; esta story não extrai microserviços. [Source: `outputs/financas-pessoais/docs/SAAS-ARCHITECTURE.md#recomendação-arquitetural`]
- O proprietário canônico é `account_id` UUID aleatório gerado no servidor. `(provider, subject)` identifica uma identidade externa; email e headers do browser nunca autorizam ou fundem contas. [Source: `outputs/financas-pessoais/docs/ADR-011-IDENTITY-SESSIONS.md#decisão`]
- ChatGPT Sites continua como adapter inicial e responsável pela sessão nesta story. Cadastro público, recovery, cookie próprio e MFA/passkey pertencem à SAAS-02. [Source: `outputs/financas-pessoais/docs/ADR-011-IDENTITY-SESSIONS.md#sessões`]
- O piloto privado e seus dados permanecem intactos. Produção, publicação e migração real não são consequências desta story. [Source: `outputs/financas-pessoais/docs/PRD-SAAS.md#restrições`]

### Modelos e migration

- O destino contém `accounts`, `auth_identities`, `account_current`, `account_history`, `account_mutations` e `migration_ledger`; todas as linhas financeiras pertencem exatamente a uma conta e os índices começam por `account_id`. [Source: `outputs/financas-pessoais/docs/SAAS-01-DATA-MIGRATION.md#estado-de-destino`]
- O fluxo M0–M4 faz preflight, schema aditivo, provisionamento após login comprovado, leitura preferencial v2 para ledger verificado e escrita compatível. M5/corte permanece fora do escopo. [Source: `outputs/financas-pessoais/docs/SAAS-01-DATA-MIGRATION.md#estratégia`]
- A migração não varre identidades, não associa por email e só marca `verified` após comparar contagens e hashes. Falha parcial preserva a origem. [Source: `outputs/financas-pessoais/docs/SAAS-01-DATA-MIGRATION.md#invariantes`]
- Cache e pendência usam namespace v2 por conta somente após resolução autenticada; a troca de conta não move a pendência. [Source: `outputs/financas-pessoais/docs/SAAS-01-DATA-MIGRATION.md#cache-e-pendências-do-navegador`]

### API e segurança

- A base nova é `/api/v1`; `/api/cloud/*` é adapter temporário. A sessão é verificada no servidor, `account_id` não seleciona ownership no cliente e toda resposta usa correlation ID. [Source: `outputs/financas-pessoais/docs/SAAS-01-API-CONTRACT.md#princípios`]
- O erro padrão usa `error.code`, `error.message` e `error.correlationId`; mensagens são sanitizadas. Estados previstos: 200, 400, 401, 403, 404, 409, 413, 415, 429 e 503. [Source: `outputs/financas-pessoais/docs/SAAS-01-API-CONTRACT.md#erro-padrão`] [Source: `outputs/financas-pessoais/docs/SAAS-01-API-CONTRACT.md#status-http`]
- A matriz negativa cobre IDOR, identidade forjada, merge por email, troca de sessão, replay, CSRF, XSS, sessão, enumeração, logs, cache, backup, migração, snapshot, dependência, secrets, operador e restore. [Source: `outputs/financas-pessoais/docs/SAAS-THREAT-MODEL.md#ameaças-e-controles`]
- Logs permitem apenas correlation ID, rota normalizada, status, duração, account ID pseudonimizado, código de erro e versão; conteúdo financeiro e identidade externa são proibidos. [Source: `outputs/financas-pessoais/docs/SAAS-THREAT-MODEL.md#privacidade-nos-logs`]

### Web e mobile

- Mobile nesta fase é PWA responsiva/instalável, testada em navegadores e aparelho físico; app nativo exige decisão posterior. [Source: `outputs/financas-pessoais/docs/WEB-MOBILE-STRATEGY.md#decisão`]
- O domínio e validações ficam no servidor/core; a UI não decide ownership, plano, consentimento ou resultado financeiro autoritativo. [Source: `outputs/financas-pessoais/docs/WEB-MOBILE-STRATEGY.md#arquitetura-dos-clientes`]
- O shell pode funcionar offline, mas `/api`, sessão, respostas financeiras e exportações ficam fora do service worker. [Source: `outputs/financas-pessoais/docs/WEB-MOBILE-STRATEGY.md#requisitos-da-pwa-saas`]

### Contexto das stories anteriores

- FIN-PESSOAL-1 mantém implementação local em andamento e a conexão bancária real pendente; SAAS-01 não reclassifica esse aceite. [Source: `docs/stories/FIN-PESSOAL-1.story.md#status`]
- FIN-PESSOAL-2 publicou a PWA privada, mas a confirmação em iPhone físico permanece pendente. [Source: `docs/stories/FIN-PESSOAL-2.story.md#status`]
- FIN-PESSOAL-3 validou localmente D1, CAS, histórico, recovery e isolamento por identidade; o smoke de gravação hospedada e iPhone físico não foram exercitados. [Source: `docs/stories/FIN-PESSOAL-3.story.md#status`]
- FIN-PESSOAL-4 mantém o reader bancário hospedado restrito ao proprietário; a conexão real não foi concluída e o modelo pessoal não será migrado nesta story. [Source: `docs/stories/FIN-PESSOAL-4.story.md#status`]

### Dependências

- Validação do PRD e desta story pelo Product Owner.
- Revisão do schema/migration pelo Data Engineer.
- Ambiente local D1 e staging separados, com apenas fixtures sintéticas.
- Backup restaurável do ensaio antes de habilitar M3/M4.
- Aprovação do Architect sobre aderência ao ADR-011/API/threat model e parecer do QA sobre isolamento/rollback.
- A integração futura do WhatsApp depende de pesquisa de produto, contrato oficial, consentimento, mapeamento seguro de número/canal, processamento de mídia, privacidade, antiabuso e story específica; nenhum desses itens é pré-requisito para concluir SAAS-01.

### Riscos e respostas

| Risco | Resposta obrigatória |
|---|---|
| Acesso horizontal | `account_id` da sessão, queries escopadas e testes A/B por rota/recurso. |
| Merge por email ou futuro telefone | Unicidade por identidade verificada; nenhum merge automático por atributo de contato. |
| Migration parcial/divergente | Ledger, transação, hashes, flags, fault injection e rollback sem apagar origem. |
| Dupla escrita inconsistente | Operação v2 autoritativa, sombra observada e corte bloqueado em divergência. |
| Cache cruzado | Namespace por conta, troca de conta bloqueada e SW sem API. |
| Vazamento em telemetria | Allowlist de campos, redaction e teste de logs/fixtures. |
| Regressão do piloto | Rotas legadas compatíveis, flags default off e suite existente preservada. |
| Escopo excessivo | Banco, billing, WhatsApp, autenticação pública e app nativo permanecem fora desta story. |

### Project Structure Notes

- O pacote afetado é `outputs/financas-pessoais/`; caminhos de app/API seguem o App Router existente e persistência D1 fica em `db/`, `drizzle/` e módulos server-side.
- Os arquivos gerais configurados em `devLoadAlwaysFiles` não existem nos caminhos primários `docs/framework/*`; esta story usa os documentos específicos do Fôlego listados em Fontes, além das implementações e stories existentes.
- O repositório possui alterações não relacionadas. O executor deve restringir a mudança aos arquivos efetivos da story e não limpar, resetar ou reformatar trabalho alheio.

## Testing

1. **Unitário:** `VerifiedIdentity`, `AccountContext`, validações UUID/revisão/hash, flags fail-closed, sanitização e códigos CLI.
2. **Integração D1:** schema aditivo, FK/unique/checks, provisionamento concorrente, current/history/receipts por conta, CAS, idempotência, retenção e restore.
3. **Migration:** M0–M4 com conta vazia/preenchida, duas identidades, mesmo email, reexecução, snapshot inválido, falha por etapa, 51 versões, retry antigo e rollback.
4. **Contrato HTTP:** todos os endpoints v1, estados 200/400/401/403/404/409/413/415/429/503, envelope, headers e equivalência das rotas legadas.
5. **Segurança:** contas A/B por recurso, header/body/query forjados, sessão ausente/trocada/revogada, CSRF/origem, enumeração, logs e bundle sem secrets.
6. **Cliente/PWA:** Chromium e WebKit em 320/390/1440 px, teclado/foco, manifest, offline, pending/conflict, troca A/B e service worker.
7. **Falhas:** provider e D1 indisponíveis, sombra divergente, rollback bloqueado e preservação da cópia local.
8. **Gates:** no pacote, `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, `npm run test:ui` e `npm run test:cloud-ui` quando o ambiente local exigido estiver disponível.
9. **Evidência:** separar unitário, D1 local, staging e aparelho físico; não usar dados reais nem declarar produção/publicação.

## 🤖 CodeRabbit Integration

> **CodeRabbit Integration**: Enabled — checkpoint rate/CLI sem findings; adapter PWA em implementação
>
> Revalidado em 20/10/2026: `.aiox-core/core/quality-gates/quality-gate-config.yaml`
> habilita CodeRabbit na camada 2, e a CLI 0.6.1 está disponível. A ausência de
> `coderabbit_integration.enabled` em `core-config.yaml` não desabilita essa
> configuração. Revisão independente e testes complementam o gate; indisponibilidade
> do serviço não conta como aprovação.

**Story Type Analysis:** Database + API + Security + Architecture; complexidade alta.

**Specialized Agent Assignment:** `@dev` executa; `@data-engineer` revisa schema/migration; `@architect` valida contratos e padrões; `@qa` emite o parecer de qualidade; `@devops` só participa de um futuro PR/deploy autorizado.

**Manual Quality Focus:** isolamento por conta, migration reversível, API contract, redaction, compatibilidade legada e regressão PWA.

## Checklist da Story

- [x] Objetivo, valor, escopo e limites estão explícitos.
- [x] Rastreabilidade FR/NFR/CON está registrada.
- [x] Conta, identidade, schema, API, CLI e migration têm critérios mensuráveis.
- [x] Compatibilidade, flags, janela, rollback e corte posterior estão definidos.
- [x] Isolamento A/B e threat model possuem testes negativos.
- [x] PWA desktop/mobile e offline possuem regressão definida.
- [x] Dependências, riscos e trabalho futuro de WhatsApp estão separados.
- [x] File List planejada foi incluída.
- [x] Configuração efetiva e disponibilidade da CLI CodeRabbit foram revalidadas.
- [ ] CodeRabbit revisou a implementação sem achado bloqueante aberto.
- [x] Story-draft-checklist foi executado em modo YOLO.
- [x] Product Owner validou o PRD e esta story.
- [ ] Implementação e File List efetiva foram concluídas pelo executor.
- [ ] Architect e QA registraram seus pareceres.
- [x] Tentativa 2 do Worker sink foi consumida uma vez e reconciliada como
  `RED`, exit `1`, com cleanup externo confirmado.
- [x] Tentativa 3 explicitamente autorizada foi consumida uma vez em 23/10/2026;
  `RED / RED_COMMITTED`, shell exit `1`, QA `APPROVED_RED_RECONCILIATION`
  restrito à reconciliação; zero retry, sem nova tentativa autorizada.
- [ ] Fechar AC11/T10: ambos `OPEN_NEEDS_WORK`; as tentativas 2/3 não os
  aprovaram e não admitem reexecução automática.
- [x] Registrar equivalência material prospectiva de B0b-1b-a/b pela nova
  cadeia `GB-SDK-REBASE-20261202-01` (SDK 27.2), com Architecture, PO e QA;
  preservar `B0B1B_REJECTED` e R1 incompleta como históricos.
- [ ] Fechar B0b-2 e o Gate B integral: exigem plano, fechamento de fontes e
  headers, contenção operacional e QA próprios; equivalência material da
  cadeia de inventário/hash não os aprova.

## Story Draft Validation

| Categoria | Resultado | Evidência / limite |
|---|---|---|
| 1. Goal & Context Clarity | PASS | Fundação, valor, sequência SaaS, dependências e ações externas bloqueadas estão claros. |
| 2. Technical Implementation Guidance | PASS | Schema, identidade, API, CLI, flags, migration, rollback e caminhos planejados estão definidos. |
| 3. Reference Effectiveness | PASS | Toda orientação crítica possui fonte e o contexto anterior está resumido. |
| 4. Self-Containment Assessment | PASS | Termos, invariantes, estados de erro, riscos e itens fora de escopo estão na story. |
| 5. Testing Guidance | PASS | Testes unitários, D1, contrato, segurança, migration, rollback e PWA são mensuráveis. |
| 6. CodeRabbit Integration | Pendente na implementação | Configuração revalidada em 20/10/2026: habilitada; execução e resolução de achados ainda necessárias. |

**Assessment do draft:** READY para revisão do PO; clareza 10/10. A validação PO abaixo substitui o bloqueio anterior e libera apenas o desenvolvimento local da fundação, preservando as revisões especializadas indicadas.

## Product Owner Validation

Data: 15/10/2026. Responsável: Pax / AIOX Product Owner.

| Categoria | Resultado | Evidência / limite |
|---|---|---|
| Template e estrutura | PASS | Status, story, ACs, tarefas, Dev Notes, Testing, Change Log, Dev Agent Record, QA Results e fontes estão presentes; não há placeholder de especificação pendente. |
| Executor assignment | PASS | `@dev` executa e `@architect` atua como quality gate independente; `@data-engineer` revisa schema/migration e `@qa` conserva o veredito final de qualidade. |
| Escopo e rastreabilidade | PASS | Fundação cobre conta, identidade, API, migração, rollback, CLI, isolamento e regressão; WhatsApp, Open Finance, billing, cadastro público e app nativo estão fora da SAAS-01. |
| Acceptance Criteria e tarefas | PASS | Doze ACs testáveis possuem tarefas correspondentes; regressão do núcleo e backup/importação foram explicitados. |
| Segurança e dados | PASS | T01–T20, duas contas A/B, sessão, CSRF, replay, logs, cache, snapshot, migração parcial e rollback têm evidência exigida. |
| Web e mobile | PASS | A entrega preserva PWA desktop/mobile; cliente nativo e lojas permanecem fora de escopo. |
| Anti-hallucination | PASS | Decisões críticas rastreiam para PRD, ADR-011, contrato API, especificação de migração, threat model e estratégia web/mobile. |
| CodeRabbit | N/A | Integração ausente/desabilitada em `core-config.yaml`; revisão manual e gates da story permanecem obrigatórios. |
| Code intelligence | N/A | Provider indisponível nesta validação; nenhum resultado foi usado para aprovar a story. |

**Veredito: GO — Ready for Development. Readiness: 9/10. Confiança: alta.** A story pode ser implementada localmente com dados sintéticos sem nova decisão de produto. Staging, dados pessoais, publicação e integrações externas continuam sujeitos aos gates e autorizações registrados. O `SAAS-DOCUMENTATION-READINESS.md` foi regenerado, registra o mesmo GO local limitado ao escopo desta story e está consistente com os contratos validados.

## Planned File List

Arquivos prováveis; o executor deve atualizar esta seção com a File List efetiva e remover itens não usados.

### Criar

- `outputs/financas-pessoais/server/identity.ts`
- `outputs/financas-pessoais/server/accounts.ts`
- `outputs/financas-pessoais/server/account-cloud.ts`
- `outputs/financas-pessoais/src/saas-cli.ts`
- `outputs/financas-pessoais/app/api/v1/account/route.ts`
- `outputs/financas-pessoais/app/api/v1/finance/snapshot/route.ts`
- `outputs/financas-pessoais/app/api/v1/finance/history/route.ts`
- `outputs/financas-pessoais/app/api/v1/finance/restore/route.ts`
- `outputs/financas-pessoais/app/api/v1/health/route.ts`
- `outputs/financas-pessoais/drizzle/<generated>_saas_account_identity.sql`
- `outputs/financas-pessoais/tests/identity.test.ts`
- `outputs/financas-pessoais/tests/saas-migration.test.ts`
- `outputs/financas-pessoais/tests/api-v1.test.ts`
- `outputs/financas-pessoais/tests/saas-cli.test.ts`

### Modificar quando necessário

- `outputs/financas-pessoais/app/chatgpt-auth.ts`
- `outputs/financas-pessoais/db/schema.ts`
- `outputs/financas-pessoais/drizzle/meta/_journal.json`
- `outputs/financas-pessoais/drizzle/meta/<generated>_snapshot.json`
- `outputs/financas-pessoais/server/cloud.ts`
- `outputs/financas-pessoais/src/cloud.ts`
- `outputs/financas-pessoais/src/main.ts`
- `outputs/financas-pessoais/public/sw.js`
- `outputs/financas-pessoais/cloudflare-env.d.ts`
- `outputs/financas-pessoais/package.json`
- `outputs/financas-pessoais/README.md`
- `outputs/financas-pessoais/docs/CLOUD.md`
- `outputs/financas-pessoais/tests/cloud.test.ts`
- `outputs/financas-pessoais/tests/cloud-client.test.ts`
- `outputs/financas-pessoais/tests/cloud-ui.spec.ts`
- `outputs/financas-pessoais/playwright.cloud.config.ts`
- `docs/stories/SAAS-01.story.md`

## Change Log

| Date | Version | Description | Author |
|---|---|---|---|
| 2026-10-15 | 0.1 | Story inicial derivada do PRD, arquitetura, contratos, threat model e stories FIN-PESSOAL-1–4; inclui limite para futura integração WhatsApp. | River / AIOX Scrum Master |
| 2026-10-15 | 0.2.0 | Validated GO (9/10) — Status: Draft → Ready for Development; rastreabilidade, regressão e limites de staging/WhatsApp ajustados. | Pax / AIOX Product Owner |
| 2026-10-20 | 0.3 | Goal de implementação iniciado; baseline preservado; revisão prévia de dados/QA/arquitetura; CodeRabbit revalidado como habilitado; implementação local em progresso. | Orion / coordenação |
| 2026-10-20 | 0.4 | Shadow atômica, proveniência de receipts, rollback/re-migração, observabilidade e backup ampliados; 154 testes locais e gates integrados aprovados; QA mantém NEEDS_WORK para a story integral. | Orion / coordenação |
| 2026-10-20 | 0.5 | Correções de rate limit e caminhos da CLI; QA independente aprovou recorte local; 171 testes e gates PASS; CodeRabbit sem findings no checkpoint; início do adapter PWA. | Orion / coordenação |
| 2026-10-20 | 0.6 | Adapter PWA e ponte bancária local; 250 testes e gates PASS; 18 cenários Chromium/WebKit PASS; QA aprova recorte e mantém SW/runtime/dispositivo pendentes. | Orion / coordenação |
| 2026-10-20 | 0.7 | Rollback com preflight antes da fence e recuperação limitada por destino; QA independente, 299 testes e 30 casos de navegador PASS; CodeRabbit com um minor em correção; story permanece In Progress. | Orion / coordenação |
| 2026-10-20 | 0.8 | Import preflight e SW/cache/update corrigidos; compatibilidade e contraste UI corrigidos sem alterar suíte original; 337 testes e 142 casos de navegador PASS; dependências e compatibilidade hospedada seguem abertas. | Orion / coordenação |
| 2026-10-20 | 0.9 | Runtime hospedado b43, H5 parcial e observador H6 limitado consolidados; 383 testes npm e gates verdes no freeze atual; H5 completo, volume H6, dependências e provas externas seguem abertos. D-01 registrada como parcial para Lahai e canal de privacidade. | Orion / coordenação |
| 2026-10-21 | 0.10 | Capacidade H6 P0–P3 PASS no recorte local sintético, com retenção/replay/concorrência e recursos revisados; NO-GO v1 e remediação v2 preservados. SAAS-01 segue In Progress / NEEDS_WORK; H5/WebKit, companion, dependências e provas externas continuam abertos. | Dex / executor, sob coordenação |
| 2026-10-21 | 0.11 | CSP hospedada/standalone versionada e validada; T07-XSS-02 Chromium 4/4 PASS, WebKit RED por falha indeterminada do observador local de recursos, sem resultado durável nem defeito de produto estabelecido. Gates atuais lint/typecheck e 398/398 npm PASS; T07 e SAAS-01 permanecem NEEDS_WORK. | Dex / executor e Quinn / QA, sob coordenação |
| 2026-10-21 | 0.12 | Companion H6 C0/C0F/C1/C2 aprovado no recorte local sintético e mitigação `braces` v2 promovida localmente; T15 continua aberto pelo advisory upstream. | Dex / executor, revisões independentes de arquitetura, dados e QA |
| 2026-10-21 | 0.13 | AC1–12 e T01–T20 reconciliados por hash; gates atuais 398/398 verdes; AC9/T16 mantidos parciais após revisão QA; H5/WebKit e T15 continuam abertos. | Orion / coordenação e Quinn / QA |
| 2026-10-23 | 0.14 | Tentativa 3 Worker sink executada uma única vez: RED/RED_COMMITTED, shell exit 1, EGRESS_CANARY seq15, WORKLOAD_TIMEOUT e CHECKPOINT_CLEANUP_FAILED; QA aprova somente reconciliação RED. Defeito de observabilidade do runner confirmado; causa do stall/produto UNCONFIRMED. AC11/T10 OPEN_NEEDS_WORK, zero retry e nenhuma nova execução autorizada. | Dex / reconciliação documental, parecer independente de Quinn / QA |
| 2026-10-25 | 0.15 | Tentativa 4 Worker sink executada uma única vez sobre freeze/reviews selados: RED/RED_COMMITTED, shell exit 1, BOOT_DB/ASSERTION, sem timeout/interrupção. QA aprova somente reconciliação RED. Arquitetura confirma entrypoint estático incorreto, sem provar causalidade. AC11/T10 seguem OPEN_NEEDS_WORK; tentativa 4 consumida e sem retry. | Dex / executor, Quinn / QA e Aria / Architect, sob coordenação |
| 2026-10-25 | 0.16 | Base pura test-first da tentativa 5 preparada em identidade nova: wrapper primeiro, suboperações de boot e cleanup honesto; executor e QA 19/19, lint/typecheck e global 483/483 PASS. Estado PREPARED_PARTIAL_NOT_EXECUTABLE; sem runner/seal/lock ou autorização. | Dex / executor e Quinn / QA, sob coordenação |
| 2026-10-25 | 0.17 | Contratos puros de integração v5 implementados. QA encontrou três HIGH apesar de 35/35 verde; correções test-first fecharam finalização precoce, falso PASS e cleanup inválido, com 29/29 e revalidação estática aprovada. Conversor/fixture/runtime/runner/freeze continuam pendentes; sem execução ou autorização. | Dex / executor, Quinn / QA e Aria / Architect, sob coordenação |
| 2026-10-25 | 0.18 | Checker, fixture e bridge de runtime v5 preparados estaticamente. Dois ciclos NEEDS_WORK preservados; remediações fecharam capacidade one-shot, canonicalização, cleanup, relatório de variantes e lifecycle/cutoff. QA final 63/63 e gates globais 559/559 verdes. Runner/conversor real/freeze/seal continuam pendentes; sem execução ou autorização. | Dex / executor e Quinn / QA, sob coordenação |
| 2026-10-25 | 0.19 | Owner/runner v5 inerte implementado test-first. Três revisões NEEDS_WORK preservadas; R3 fechou falso PASS, fd3/fd4, root, lifecycle e ledger causal. QA estática aprovada, focal 17/17 e global 576/576. Conversor real, baseline/preflight/freeze/seal seguem pendentes e não autorizados. | Dex / executor, Quinn / QA e Aria / Architect, sob coordenação |
| 2026-10-25 | 0.20 | Adapter de confinamento Darwin/Seatbelt implementado apenas como contrato inerte. Quatro NEEDS_WORK preservados; R4 removeu autoatestação e mantém qualquer plano não autorizante. QA 22/22 e global 598/598 verdes. Preflight real, conversor e tentativa 5 não executados. | Dex / executor, Quinn / QA e Aria / Architect, sob coordenação |
| 2026-10-25 | 0.21 | Checker integrado estaticamente à preflight bloqueada. Dois NEEDS_WORK preservados; loader externo removido, adapter real literal e schemas profundos fechados. QA 60/60 e global 604/604 verdes. Nenhuma preflight ou conversão executada. | Dex / executor e Quinn / QA, sob coordenação |
| 2026-10-25 | 0.22 | Helper/authority contracts da preflight implementados sem host ops. QA fechou wire nominal permissivo após 49 mutações; focal 11/11 e global 615/615 verdes. Parent runner, authority real, receipt e proof continuam ausentes. | Dex / executor, Quinn / QA e Aria / Architect, sob coordenação |
| 2026-10-25 | 0.23 | Parent runner estático da preflight implementado. QA preservou NEEDS_WORK para replay/race one-shot e cleanup sem quiescência; a remediação fechou ambos, passou focal 25/25 e global 629/629. Host ops, authority real, proof e qualquer execução continuam ausentes e não autorizados. | Dex / executor e Quinn / QA, sob coordenação |
| 2026-10-25 | 0.24 | Gate A dos contratos estáticos de host ops implementado. QA bloqueou bytes de authority desvinculados e verifier autocertificado; remediação fechou a seam em AUTHENTICITY_SEAM_ABSENT, com 44/44 focais/regressões e global 648/648. Capabilities Darwin reais permanecem Gate B separado e NO-GO. | Dex / executor, Quinn / QA e Aria / Architect, sob coordenação |
| 2026-10-25 | 0.25 | Gate B parcial desconectado implementou parser canônico e cores de recursos/profile, spawn, supervisão e child apenas por doubles. QA fechou policy root-dependent, timeline impossível, transporte não provado e sequência recuperável; 63/63 focais/regressões e global 667/667 verdes. D-B1/B2/B3 e Gate B integral seguem pendentes. | Dex / executor, Quinn / QA e Aria / Architect, sob coordenação |
| 2026-10-30 | 0.26 | Owner decidiu D-B1/B2/B3. O recorte autorizado implementou somente contratos desconectados de Ed25519, trust root, identidade de arquivo, receipt/cleanup e fonte nativa estática. QA independente aprovou 107/107 focais/regressões; gates globais lint/typecheck, 694/694 testes e build passaram. Gate B operacional, wiring, instalação, compilação, preflight e tentativa 5 continuam NO-GO. | Dex / executor, Quinn / QA e Aria / Architect, sob coordenação |
| 2026-10-31 | 0.27 | Gate C auditado e desenhado somente no plano documental. QA confirmou NO-GO e preservou 11 blockers; spawn real latente e adapter legado com cleanup recursivo foram excluídos do futuro grafo. Pacote owner-only separa B-build dos gates B/C/D/E/F e não autoriza toolchain. | Aria / Architect (Astra), Pax / PO, Quinn / QA e Orion / coordenação |
| 2026-10-31 | 0.28 | GC-READINESS-01 remediado de forma source-only: caminho real de spawn removido, wrapper fail-closed e cinco regressões adversariais preparadas, sem execução. Arquitetura e migração reconciliadas para tabelas `account_*` e preservação inicial de 51+ versões. QA deu `STATIC_APPROVED / NO BEHAVIORAL PASS`; SAAS-01, AC11/T10 e gates operacionais seguem abertos. | Dex / executor, Data Engineer, Quinn / QA e Orion / coordenação |
| 2026-10-31 | 0.29 | GC-READINESS-02 remediado source-only: adapter legado e dispatch operacional removidos, export preservado como rejeição constante e dez regressões preparadas. Architect e QA deram aprovação estática, sem executar o checker; módulo completo, Gate B/C/D/E/F, AC11/T10 e SAAS-01 continuam abertos. | Dex / executor, Aria / Architect, Quinn / QA e Orion / coordenação |
| 2026-10-31 | 0.30 | Boundary de file identity endurecido source-only: `complete` exige `true` literal e `runInput`/13 flags não podem ser sobrescritos por facts. Seis regressões preparadas; Architect e QA aprovaram somente estaticamente. Gates e SAAS-01 permanecem abertos. | Dex / executor, Aria / Architect, Quinn / QA e Orion / coordenação |
| 2026-10-31 | 0.31 | Owner escolheu a opção textual 1 do B-NEXT vinculada ao pacote `5acbcec9…20b`; isso autorizou somente o plano documental B-build. Architect separou B0a discovery, B0b pinning e B1 build. QA bloqueou ambiente implícito, a remediação tornou 12/12 comandos B0a autocontidos e o parecer final aprovou apenas apresentação ao owner. Nenhum discovery ou build foi executado; AC11/T10 e B/C/D/E/F seguem abertos. | Pedro / owner, Aria / Architect, Quinn / QA e Orion / coordenação |
| 2026-11-03 | 0.32 | B0a autorizado e executado uma vez: 12/12 discovery exit 0, Darwin arm64, Apple Clang 21.0.0 e SDK 26.5 observados, sem hashes operacionais ou build. QA aceitou somente como input documental. O plano B0b passou por dois ciclos NEEDS_WORK e separou inventory de cadeia (B0b-1a), hashes (1b) e closure via Clang (2); QA R2 aprovou apenas apresentar B0b-1a ao owner. | Pedro / owner, Aria / Architect, Quinn / QA e Orion / coordenação |
| 2026-11-03 | 0.33 | B0b-1a autorizado e executado uma vez: 16/16 `stat` exit 0 identificaram `nm→llvm-nm`, `otool→llvm-otool` e `MacOSX.sdk→MacOSX26.5.sdk`, sem hashes. QA aceitou somente como input. O plano 1b passou por dois ciclos NEEDS_WORK, passou a reobservar origins e 16 targets/cadeias em 19 `stat`; QA R2 aprovou somente apresentação ao owner. | Pedro / owner, Aria / Architect, Quinn / QA e Orion / coordenação |
| 2026-12-01 | 0.34 | B0b-1b-b teve seis leituras SHA-256 executadas uma vez após resposta `autorizo` à pergunta delimitada; captura técnica 6/6, mas QA `NEEDS_WORK / B0B1B_REJECTED` para promoção por não cumprir a fórmula literal de autorização do plano. Evidência preservada, zero reexecução e gates posteriores NO-GO. | Pedro / owner, Codex / executor, Quinn / QA |

## Dev Agent Record

### Agent Model Used

`gpt-6.1-sol`, raciocínio alto, nos executores de fundação/API e revisores de
arquitetura, dados e QA. Contexto delimitado e ownership separados; sem
subdelegação ou loops autônomos de modelos externos. Inventário mecânico
somente leitura da PWA feito por `gpt-6-luna / medium`; CodeRabbit é um gate
separado em cópia isolada.

### Debug Log References

- `outputs/financas-pessoais/qa/IMPLEMENTATION-GOAL-TRACKER.md`
- `outputs/financas-pessoais/qa/saas-01-baseline/results.json`
- `outputs/financas-pessoais/qa/SAAS-01-DATA-REVIEW.md`
- `outputs/financas-pessoais/qa/SAAS-01-ARCH-REVIEW.md`
- `outputs/financas-pessoais/qa/SAAS-01-TEST-PLAN.md`
- `outputs/financas-pessoais/qa/saas-01-checkpoint/results.json`
- `outputs/financas-pessoais/qa/saas01-independent-focused.log`
- `outputs/financas-pessoais/qa/SAAS-01-API-IMPLEMENTATION.md`
- `outputs/financas-pessoais/qa/SAAS-01-INDEPENDENT-REVIEW.md`
- `outputs/financas-pessoais/qa/saas-01-checkpoint/cli-process-smoke.json`
- `outputs/financas-pessoais/qa/SAAS-01-SHADOW-INDEPENDENT.md`
- `outputs/financas-pessoais/qa/SAAS-01-SHADOW-DATA-REVIEW.md`
- `outputs/financas-pessoais/qa/saas-01-shadow-checkpoint/results.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/post-run-attempt-2.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/POST-RUN-ATTEMPT-2.md`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/post-run-attempt-3.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/POST-RUN-ATTEMPT-3.md`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-3-independent-qa.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-4-execution-seal.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/POST-RUN-ATTEMPT-4.md`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/post-run-attempt-4.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-4-independent-qa.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/ATTEMPT-4-BOOT-DB-ARCHITECTURE-REVIEW.md`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt5-bootstrap-contract.mjs`
- `outputs/financas-pessoais/tests/saas-worker-sink-attempt5-bootstrap.test.ts`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-PREPARATION.md`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-5-bootstrap-qa-review.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-5-bootstrap-global-gates.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-INTEGRATION-ARCHITECTURE.md`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt5-options.mjs`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt5-entry-source.mjs`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt5-private-request.mjs`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt5-manifest-contract.mjs`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt5-supervisor.mjs`
- `outputs/financas-pessoais/tests/saas-worker-sink-attempt5-options.test.ts`
- `outputs/financas-pessoais/tests/saas-worker-sink-attempt5-private-request.test.ts`
- `outputs/financas-pessoais/tests/saas-worker-sink-attempt5-supervisor.test.ts`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-INTEGRATION-PREPARATION.md`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-5-pure-integration-qa-review.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-5-pure-integration-remediation-qa-review.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/check-attempt-5-manifest.mjs`
- `outputs/financas-pessoais/tests/helpers/saas-worker-sink-attempt5-fixture.mjs`
- `outputs/financas-pessoais/tests/saas-worker-sink-attempt5.runtime.ts`
- `outputs/financas-pessoais/tests/saas-worker-sink-attempt5-wiring.test.ts`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-STATIC-WIRING-PREPARATION.md`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-5-static-wiring-qa-review.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-5-static-wiring-remediation-qa-review.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-5-static-wiring-final-qa-review.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-5-static-wiring-global-gates.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-RUNNER-ARCHITECTURE.md`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/run-attempt-5.mjs`
- `outputs/financas-pessoais/tests/saas-worker-sink-attempt5-runner.test.ts`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-RUNNER-PREPARATION.md`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-5-runner-static-qa-review.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-5-runner-static-remediation-qa-review.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-5-runner-static-r2-qa-review.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-5-runner-static-r3-qa-review.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-5-runner-static-global-gates.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-CONVERTER-CONFINEMENT-ARCHITECTURE.md`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt5-converter-enforcement.mjs`
- `outputs/financas-pessoais/tests/saas-worker-sink-attempt5-confinement.test.ts`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-CONVERTER-CONFINEMENT-PREPARATION.md`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-5-converter-confinement-static-qa-review.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-5-converter-confinement-remediation-qa-review.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-5-converter-confinement-r2-qa-review.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-5-converter-confinement-r3-qa-review.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-5-converter-confinement-r4-qa-review.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-5-converter-confinement-static-global-gates.json`
- `outputs/financas-pessoais/tests/saas-worker-sink-attempt5-confinement-integration.test.ts`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-CONVERTER-PREFLIGHT-INTEGRATION.md`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-5-converter-preflight-integration-qa-review.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-5-converter-preflight-integration-remediation-qa-review.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-5-converter-preflight-integration-final-qa-review.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-5-converter-preflight-integration-global-gates.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-CONVERTER-PREFLIGHT-HELPER-ARCHITECTURE.md`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt5-converter-preflight-helper.mjs`
- `outputs/financas-pessoais/tests/saas-worker-sink-attempt5-preflight-helper.test.ts`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-CONVERTER-PREFLIGHT-HELPER-PREPARATION.md`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-5-converter-preflight-helper-qa-review.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-5-converter-preflight-helper-remediation-qa-review.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-5-converter-preflight-helper-global-gates.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt5-converter-preflight-runner.mjs`
- `outputs/financas-pessoais/tests/saas-worker-sink-attempt5-preflight-runner.test.ts`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-CONVERTER-PREFLIGHT-RUNNER-PREPARATION.md`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-5-converter-preflight-runner-qa-review.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-5-converter-preflight-runner-remediation-qa-review.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-5-converter-preflight-runner-global-gates.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-CONVERTER-PREFLIGHT-HOST-OPS-ARCHITECTURE.md`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt5-converter-preflight-authority-seam.mjs`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt5-converter-preflight-parent-ops.mjs`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt5-converter-preflight-child-ops.mjs`
- `outputs/financas-pessoais/tests/saas-worker-sink-attempt5-preflight-authority-seam.test.ts`
- `outputs/financas-pessoais/tests/saas-worker-sink-attempt5-preflight-parent-ops.test.ts`
- `outputs/financas-pessoais/tests/saas-worker-sink-attempt5-preflight-child-ops.test.ts`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-CONVERTER-PREFLIGHT-HOST-OPS-PREPARATION.md`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-5-converter-preflight-host-ops-static-qa-review.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-5-converter-preflight-host-ops-remediation-qa-review.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-5-converter-preflight-host-ops-global-gates.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-CONVERTER-PREFLIGHT-DARWIN-CAPABILITIES-ARCHITECTURE.md`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt5-preflight-darwin-authority-bytes.mjs`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt5-preflight-darwin-owned-resources.mjs`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt5-preflight-darwin-spawn.mjs`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt5-preflight-darwin-supervision.mjs`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt5-preflight-darwin-child-capabilities.mjs`
- `outputs/financas-pessoais/tests/saas-worker-sink-attempt5-preflight-darwin-authority-bytes.test.ts`
- `outputs/financas-pessoais/tests/saas-worker-sink-attempt5-preflight-darwin-owned-resources.test.ts`
- `outputs/financas-pessoais/tests/saas-worker-sink-attempt5-preflight-darwin-spawn.test.ts`
- `outputs/financas-pessoais/tests/saas-worker-sink-attempt5-preflight-darwin-supervision.test.ts`
- `outputs/financas-pessoais/tests/saas-worker-sink-attempt5-preflight-darwin-child-capabilities.test.ts`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-CONVERTER-PREFLIGHT-DARWIN-CAPABILITIES-PARTIAL-PREPARATION.md`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-5-preflight-darwin-capabilities-partial-qa-review.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-5-preflight-darwin-capabilities-partial-remediation-qa-review.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-5-preflight-darwin-capabilities-partial-global-gates.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-HUMAN-DECISION-PACKET.md`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-AUTHORIZED-DISCONNECTED-ARCHITECTURE.md`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-5-gate-b-authorized-disconnected-architecture-qa-review.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-AUTHORIZED-DISCONNECTED-PREPARATION.md`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-5-gate-b-authorized-disconnected-implementation-qa-review.json`
- `outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-5-gate-b-authorized-disconnected-global-gates.json`

### Completion Notes List

Revisão estática final de escopo G1 R4: o manifesto Playwright agora cobre exatamente os arquivos instalados nas três raízes de `@playwright/test`, `playwright` e `playwright-core`, incluindo os vínculos de dependência declarados. O probe limita aprovação de fonte, assinatura e receipts/QA P1/P1b a nomes/raízes do checkpoint, arquivo regular canônico e exclusão pré-leitura de Gate B/autorização; P1b aplica a mesma contenção ao P1 receipt/QA. O vínculo de SHA da própria fonte P1/P1b **antes** do spawn ainda precisa de aprovação externa assinada ou executor imutável: um hash literal dentro do mesmo arquivo é autorreferente. O plano R4 também precisa alinhar o modelo textual da decisão P1b ao SHA de `sandbox-exec` já exigido pelo código. Novos bytes requerem QA; **P1/P1b/P2/G1 seguem NO-GO**, sem execução operacional.

Revisão estática adicional do G1 R4: o supervisor agora preserva o primeiro `firstFailure` entre frame FD e evidência do worker e retorna falha se a rechecagem final da guarda não produzir `guardAfter`; o wrapper compara os peers de FD3/FD4 com `--parent-pid` e `os.getppid()`. Os manifestos de fechamento Python e Playwright têm caminho literal e raízes permitidas por função antes de ler entradas, com exclusão de caminhos Gate B/autorização. Os hashes da fonte R4 e wrapper mudaram; QA e freeze anteriores não cobrem estes bytes. **P1/P1b/P2/G1 seguem NO-GO**; nenhuma execução operacional foi feita.

Fechamento da preparação R4 source-only: a fonte do probe, o verificador P1 e o auditor P1b usam saída forçada no deadline absoluto após TERM→KILL, com `hard-deadline.json` sanitizado se a limpeza não terminar; recibos normais registram frame/digest, argv real, exits e hashes. O probe também exige manifesto congelado de fechamento do pacote Playwright e confere fonte/plano/stdlib/P1/P1b antes e depois. O plano R4 ainda requer ajuste documental do modelo de decisão P1b para citar literalmente o SHA de `sandbox-exec`, já exigido pela fonte/receipt. Sem freeze e novo QA, esses caminhos permanecem bloqueados e não executados.

Preparação R4 source-only após QA dos planos/fontes G1: cinco arquivos novos e versionados foram adicionados sem alterar os candidatos R2/R3/R3b. O wrapper Python R4 exige `-I -S`, AF_UNIX/SOCK_STREAM, `LOCAL_PEERPID` em FD3/FD4 igual ao supervisor, ausência de socket FD5+, emite frame canônico `FD_PEER_ATTESTED` limitado no FD4 e só então usa `execve` do Node. O protocolo JS valida bytes/ordem/digest; o supervisor do probe R4 só envia recibo FD3 com `fdPeerAttestationDigest` após validar frame/PID e o Node coteja o digest antes de browser. O verificador de política R4 aplica a mesma ordem a filho/neto, mantém controles 5297/5298 e endereços alternativos, escreve PHASE2 sem fechar FD3 e fecha apenas após PHASE3; saídas de filho/neto têm deadline. Um auditor P1b R4 separado prepara prova local de FD em 5 s + 5 s sem browser, servidor ou conexão. Freeze R4 exige Python/stdlib, wrapper, protocolo, Node, sandbox, plano, P1/P1b/QA, bundle/sessão e aprovação assinada da fonte; valores de ambiente/recibos ainda `null`. Sintaxe e lint focado passaram, mas não são prova operacional. **P1/P1b/P2/G1 seguem NO-GO**, dependem de novo QA, freeze e decisões específicas do owner. Nenhum wrapper, auditor, verificador, probe, rede, navegador, H5, build ou teste operacional foi executado.

Revisão de fonte R3b para FD peer, ainda source-only: `g1-fd-peer-exec-wrapper.py` novo é lançado após Seatbelt e antes do Node. Em cópias de FD3/FD4 exige AF_UNIX/SOCK_STREAM e `getsockopt(SOL_LOCAL=0, LOCAL_PEERPID=2)` igual ao PID pai supervisor; fecha somente as cópias, recusa sockets extras FD5+ e usa `os.execve` para preservar PID/FDs. Probe R3 e verificador P1 agora congelam caminho/hash do wrapper e caminho de `/usr/bin/python3` (SHA Python ainda `null`), e exigem marca de prova emitida pelo wrapper mais inventário FD antes de browser/controles; o neto P1 também passa pelo wrapper. A revisão QA anterior do candidato R3 permanece histórica por SHA e não cobre estes bytes. O comportamento sob Seatbelt, herança, parser, peer de ambos FDs e limpeza ainda exige novo QA e prova local autorizada; **P1/P2/G1 continuam NO-GO**. Nenhum wrapper, verificador, probe, rede ou navegador foi executado.

Correção source-only após QA R3: o verificador P1 ganhou terceira fase; após fechar os listeners em `127.0.0.2:5297` e `[::1]:5297`, filho e neto exigem `EPERM`/`EACCES` ao tentar bind nesses endereços, sem aceitar `EADDRINUSE` como prova. `addressSpecificity` deriva dos negativos de conexão e bind observados. O probe R3 passou a exigir manifesto de aprovação assinado Ed25519 que vincule SHA dos bytes de `SELF`, SHA literal do plano e identidades Node/launcher antes do browser e confira a fonte outra vez ao fim; chave, manifesto e assinatura seguem `null`, sem credencial inventada. **FD3/FD4 ainda não têm peer atribuível no macOS por `lsof`/Node:** o manual local documenta endpoints Unix do `lsof -E` apenas para Linux. A fonte remove a afirmação `supervisor-local`, marca peer não comprovado e impede P1/P2 PASS até mecanismo nativo revisado ou novo protocolo/QA. Nenhum verificador, probe ou navegador foi executado.

Preparação source-only G1 network R3 em 02/12/2026: nova fonte `saas-hosted-h5-r3-g1-focus-probe.mjs`, perfil candidato `g1-webkit-5297.sb` e verificador local `g1-local-policy-verifier.mjs` foram criados; a fonte R2 ficou preservada. R3 fixa `127.0.0.1:5297`, lança worker/WebKit via `/usr/bin/sandbox-exec -f` sem shell, exige hashes/realpath/owner/mode de perfil, Node, launcher e lsof, recibo P1 PASS e QA P1 aprovador congelados, e audita FDs antes do browser. O verificador P1 prepara controle positivo 5297 e negativos 5298, `127.0.0.2:5297` e `[::1]:5297`, inclusive um neto, em duas fases para distinguir bind negado de porta ocupada. Campos de Node, launcher, lsof, saída, P1 e QA seguem `null`, e a semântica Seatbelt/endereços, herança, cleanup e compatibilidade aguardam QA e prova local. Nenhuma prova P1, probe P2, navegador, rede, H5, build ou teste foi executado; **P1/P2/G1 permanecem NO-GO** e dependem de decisões distintas do owner.

Complemento de evidência G1: rejeições de pré-condição futuras gravam `rejection.json` sanitizado em subdiretório privado e exclusivo do checkpoint fixo, com primeira falha allowlisted, comando, exit 1 e hashes de fonte/plano, sem usar nem criar a saída de execução ainda não congelada. Falhas do worker após recibo FD 3 válido e saída privada recebem `firstFailure.code` allowlisted em `probe.json`, inclusive bind, lançamento, rota, navegação, amostragem, bundle e cleanup. Falha de escrita de evidência permanece NO-GO. Nenhum probe foi executado nesta alteração.

Complemento G1: o worker sinaliza pelo FD 4 ao concluir a amostragem. O supervisor só envia TERM por falta desse sinal após 1 s de margem dentro dos 30 s de cleanup; o ack e o horário são registrados para distinguir término normal sem foco de timeout. Fonte ainda não executada.

Preparação source-only do G1 H5/WebKit R2 em 02/12/2026: `tests/helpers/saas-hosted-h5-r2-g1-focus-probe.mjs` foi adicionado como probe isolado. A fonte define freeze literal obrigatório de modo, executável/bundle WebKit, identidade de host/usuário/sessão/display e diretório privado exato de saída, com campos ainda `null` para bloquear a execução; não aceita seleção desses valores por CLI. O caminho de saída do child deve corresponder ao recibo FD 3 do supervisor e ao freeze, com checagem de propriedade, modo e realpath. O mesmo recibo transmite o deadline absoluto de 60 s contado desde o spawn; startup e amostragem do worker compartilham essa janela, e o limite global de cleanup é mais 30 s, sem ampliar budget. Quando houver freeze atribuível e autorização G1 futura, o fluxo proposto usa uma invocação supervisionada, um servidor exclusivo `127.0.0.1` com duas páginas HTML constantes, um WebKit e duas páginas, sensor passivo no documento original, `bringToFront`, zero retry. A evidência proposta limita-se a estados/eventos de foco, bind e limpeza, PIDs e hashes, sem trace bruto, dados de conta, Worker ou D1. O supervisor inventaria descendentes; se restarem após a saída do child, envia TERM/KILL dentro do budget de limpeza, verifica novamente, registra sinais/checagens e mantém verdict de falha mesmo se removidos. O worker tenta fechar browser, listener, porta e temporário; qualquer falha impede resultado positivo. **G1 permanece NO-GO**: rotas Playwright bloqueiam requests de página, mas não provam ausência de egress dos processos WebKit. A fonte bloqueia explicitamente supervisor e child até haver guarda de egress loopback para toda a árvore, implementada e revisada; o freeze do bundle/sessão e parecer QA também faltam. **G1 não foi executado**; nenhum navegador, H5, preflight, `--list` ou build foi iniciado neste incremento. Um probe positivo futuro provaria apenas capacidade ambiental, sem aceitar AC10 ou a matriz H5.

Preparação G0 H5/WebKit R2 em 02/12/2026: cinco arquivos novos e versionados de freeze, runner, fixture, spec e config foram criados em estado source-only. Os 16 corpos da spec e o `afterEach` foram copiados sem alteração de assertions; apenas imports apontam à fixture R2. O manifesto e o caminho da release permanecem `null` no módulo de freeze, bloqueando qualquer comando antes de fixture ou saída com `H5_R2_RELEASE_NOT_FROZEN`. O runner prevê exatamente um preflight por invocação e passa às fases Playwright um recibo de uso único por pipe herdado FD 3; a config o consome antes de descoberta/`--list`, sem confiar em variável de ambiente para dispensar preflight. A verificação limita erro e formato, manifesto, PID do processo pai e pipe, mas não afirma proteção criptográfica contra processo malicioso do mesmo usuário. `sources.json` inclui `src/core.ts` e os cinco arquivos novos. O mecanismo ainda requer revisão QA e validação estática/operacional futura; nenhum H5, navegador, Worker/D1, preflight, `--list`, build ou gate npm foi executado neste incremento. G0 também precisa de release/build PASS, hashes de fontes e WebKit e sessão gráfica antes de qualquer `GO_PREP` de saída.

A checagem do FD 3 aceita FIFO ou socket herdado, pois uma prova isolada da API `child_process` neste macOS observou `isSocket()=true` para `stdio[3]`. Descritor ausente ou de outro tipo continua rejeitado. Essa prova de tipo de FD não executou o harness nem comprova o fluxo G0 completo.

Checkpoint de 01/12/2026: revisão focada de segurança/observabilidade sem defeito local demonstrado (34/34 testes); gates atuais lint, typecheck, 744/744 testes e build PASS após correções de tipagem/assertions registradas em `qa/IN-PROGRESS-GOAL-CHECKPOINT-2026-12-01.md`. O teste GC-READINESS-02 mudou de hash e requer novo parecer formal; AC11/T10, H5/WebKit e gates operacionais continuam abertos. Nenhuma autorização de B0b-1b-b foi inferida.

Captura B0b-1b-b de 01/12/2026: resposta direta `autorizo` à pergunta integral foi tratada pelo executor como autorização para os seis `shasum` literais; 6/6 exits zero, sem retry. QA independente deu `NEEDS_WORK / B0B1B_REJECTED` para promover o subgate porque a resposta não repetiu identificador, filenames e SHA-256 exigidos pelo plano. A evidência é histórica, não será reexecutada automaticamente nem retroativamente promovida. B0b-2 e gates posteriores seguem NO-GO; AC11/T10 permanecem abertos. O parecer independente das quatro correções de qualidade foi `APPROVED` somente para esse recorte.

Arquitetura preparou plano prospectivo R1/R2 para novo inventário e hashes; QA aprovou somente sua apresentação ao owner para decisão R1. Plano SHA-256 `c3939424367278b9aef2f0971d26ce60dcbece73bada553d664f733de12840e7`; QA SHA-256 `3e92a0e3c27ee0c33b677cefac123f0c585e50c709e8c179efcbca1363ed7935`. Nenhum R1/R2 autorizado ou executado; R2 e B0b-2+ seguem NO-GO.

Incremento em progresso, sem aceite final. Identidade/schema/CLI/migração e API
foram implementados localmente após baseline e revisão dos contratos. O primeiro
marco passou 96 testes. O marco de sombra/observabilidade passou lint, typecheck,
154 testes (zero fail/skip/todo) e build, incluindo 23 casos adversariais anteriores
e 36 novos casos independentes em D1 local.

Shadow usa batch atômico e correspondência imutável entre hashes dos protocolos;
rollback/re-migração preservam receipts. Cópia pura legada conserva 51+ versões,
e somente novas operações aplicam retenção de 50. Repetição não poda nem incrementa
geração. Foram corrigidas leitura após suspensão concorrente e poda em replay.
A CLI compara também o sidecar no backup, com teste negativo de adulteração.

Logs técnicos sanitizados e contadores limitados estão conectados ao runtime
local de API, identidade, migração e CLI. Isso não comprova exporter remoto,
alertas ou retenção operacional. PWA v1, E2E, CodeRabbit, capacidade do Worker
e evidências externas permanecem abertos.

Ensaio adicional do coordenador executou a CLI em sete processos separados:
provision, inspect, preflight, migrate sem confirmação (exit 3 esperado),
migrate confirmado, verify e rollback. Códigos e redaction passaram; backup
separado foi aberto/verificado. Fixture SQLite sintética, sem dados reais.

IDS: reutilizados CloudDatabase, validação de domínio e migrator Drizzle;
adaptados schema e fixture SQLite; criados os módulos de identidade/migração/API
sem equivalente no piloto. A autocrítica inicial examinou contas órfãs,
proveniência de hashes, races de fence e casos de zero/51 versões, crash e
manifesto desatualizado. Isso não substitui a revisão independente.

Reconciliação pós-run do Worker sink: a tentativa 2 foi consumida uma vez e
encerrou `RED`, exit `1`, antes de produzir resultado, falha interna ou manifesto
do runtime. O cleanup externo ficou `true/true`; o cleanup interno e a causa raiz
permanecem desconhecidos. A proximidade do limite pai de 45 segundos sustenta
somente uma hipótese forte de deadline. AC11/T10 seguem abertos, sem reexecução
automática, e SAAS-01 permanece In Progress / NEEDS_WORK.

Em 23/10/2026, a tentativa 3 explicitamente autorizada também foi consumida uma
única vez: `RED / RED_COMMITTED`, shell exit `1`, `EGRESS_CANARY seq15`, com
`WORKLOAD_TIMEOUT` e `CHECKPOINT_CLEANUP_FAILED`. Journal 15/38, SINK-01
concluído e SINK-02..09 não alcançados; nenhum PASS/result/evidence/runtime
candidate. QA aprovou somente a reconciliação RED e confirmou defeito de
observabilidade do runner: `timedOut:false`, `exit:null` e `signal:null` não
provam ausência de timeout, de exit ou de sinal. Causa raiz do stall e defeito
funcional do produto continuam UNCONFIRMED; cleanup interno UNKNOWN e externo
registrado true/true. AC11/T10 OPEN_NEEDS_WORK; zero retry e nenhuma nova
tentativa autorizada. Reconciliação documental, sem execução de gates.

Em 25/10/2026, a tentativa 4 foi selada nos hashes aprovados e consumida por
uma única execução do comando autorizado, sem retry. Resultado:
`RED / RED_COMMITTED`, shell exit `1`, `BOOT_DB seq9`,
`RUNTIME_STAGE_FAILURE / ASSERTION`. O runtime saiu `1`, sem signal, timeout ou
interrupção; o owner observou coordenador quiescente e parada natural do grupo
em 1111 ms. Cleanup externo `REMOVE_TEMP` passou; nenhum oráculo SINK, migration
ou cleanup interno da fixture foi alcançado. Não há resultado, manifesto ou
receipt de PASS.

QA aprovou somente `RED_RECONCILIATION_ONLY`, após conferir 738 hashes e 722
resoluções. A causa raiz continua UNCONFIRMED porque `BOOT_DB` agrega
`getWorker` e `getD1Database`, e `ASSERTION` é catch-all sanitizado. Arquitetura
confirmou um defeito estático separado: o helper privado foi listado antes do
wrapper e virou o entrypoint do Miniflare. Esse defeito deve ser corrigido em
identidade nova antes de novo checkpoint, mas não prova causalidade deste RED.
AC11/T10 continuam OPEN_NEEDS_WORK; a tentativa 4 e sua autorização estão
consumidas e não há tentativa 5 autorizada.

Ainda em 25/10/2026, a preparação da tentativa 5 avançou somente nos contratos
puros. A arquitetura vetou import/conversão/runtime nesta fase. O primeiro
recorte teve 35/35 testes verdes, mas QA confirmou três HIGH por contraexemplo;
o parecer NEEDS_WORK foi preservado. A correção test-first obteve 21/29 RED,
27/29 intermediário e 29/29 PASS final, com lint/typecheck verdes e revalidação
`APPROVED_STATIC_REMEDIATION_H1_H2_H3`. Esse aceite cobre somente H1/H2/H3 nos
hashes revisados; não existe manifest real, fixture/runtime/runner, freeze,
seal, lock ou autorização. AC11/T10 seguem OPEN_NEEDS_WORK.

No recorte estático seguinte, checker, fixture e bridge v5 foram preparados sem
carregar o conversor/Miniflare. QA preservou dois `NEEDS_WORK`: cinco HIGH
iniciais e um residual de factory/cutoff antes do lifecycle. As remediações
fecharam capacidade one-shot em descritor, canonicalização do root, relatório
exato de três variantes, resumo negativo de cleanup e lifecycle durável para
rejeição imediata/deadline. O parecer final aprovou somente esses bytes
estáticos, com 63/63 testes focais; os gates globais passaram lint, typecheck e
559/559 testes. A primeira saída de `npm test` foi truncada e a repetição
controlada, sem alteração de fonte e com lock ausente, foi registrada. Ainda
não existem runner, gate do conversor real, baseline, preflight, freeze, seal,
lock ou autorização; AC11/T10 seguem OPEN_NEEDS_WORK.

O owner/runner v5 foi então criado somente como contrato inerte, com `main`
bloqueado em `PREPARATION_ONLY`. Três reviews `NEEDS_WORK` ficaram preservados:
eles demonstram que gates verdes ainda aceitavam finalização forjada, gaps de
fd4/root/lifecycle e bytes/reservas impossíveis. A R3 derivou o veredito no
runner e vinculou 56 frames filhos + seis local/owner, 62 eventos, 8408 bytes,
ACKs/seq e releases causais. QA aprovou apenas o recorte estático; focal 17/17,
lint/typecheck e global 576/576 passaram. Isso não executa processo, filesystem,
conversor ou runtime. Baseline/preflight/freeze/seal/lock permanecem ausentes e
o gate do conversor continua sujeito a autorização separada.

O recorte seguinte preparou somente o contrato estático de confinamento
Darwin/Seatbelt. Quatro reviews `NEEDS_WORK` impediram que root/profile amplo,
closure incompleta, paths truncáveis ou um trust anchor autogerado fossem
tratados como prova. Na R4, nenhum builder de autoridade é exportado e até uma
authority autoafirmada permanece `PREPARATION_ONLY`, com `runnable`, `verified`
e `executionEligible` falsos. QA aprovou apenas os bytes estáticos: focal 22/22,
lint/typecheck e global 598/598. Nenhuma preflight, sandbox, conversão, proof,
baseline, freeze, seal, lock ou tentativa 5 foi executada/criada.

O checker foi integrado estaticamente ao ramo `--preflight-confinement`, ainda
bloqueado no CLI real. Dois reviews `NEEDS_WORK` preservaram falhas em schemas,
erros crus e factory sintética. A solução final removeu qualquer loader externo,
carrega apenas o adapter real por literal interno e mantém todos os resultados
como `PREPARATION_ONLY/BLOCKED`. QA aprovou 60/60 focais e os gates globais
passaram 604/604. Nenhuma preflight, sandbox, proof ou conversão ocorreu.

O helper estático seguinte modelou 13 probes e authority data-only, sem host
ops. QA preservou `NEEDS_WORK` ao demonstrar que o wire nominal aceitava probe
incompleto/timeout e fatos não provados. A remediação tornou todos os probes e
facts obrigatórios, recusou 49 mutações e passou focal 11/11 e global 615/615.
Authority real, receipt materializado e proof continuam ausentes.

O parent runner estático seguinte separou authority e trust anchor, consumiu o
latch one-shot antes de qualquer recurso, limitou a execução a um spawn e
derivou proof internamente a partir do wire completo do helper. QA preservou um
`NEEDS_WORK` ao reproduzir `PASS/PASS` sequencial e concorrente com a mesma
authority e cleanup com `quiescent=false` (`39f8f8b8…8198`). A remediação
manteve o latch no escopo da factory, fechou reentrada/race e proibiu cleanup
antes de quiescência completa. Parecer final
`APPROVED_STATIC_PREFLIGHT_RUNNER_REMEDIATION`, SHA-256
`1774e73b9333b6a6545030f979b5790573414cde8f8cec3a3f4f0ca0707fa000`;
focal runner+helper 25/25 e global 629/629. Nenhum host op, Seatbelt, processo,
fd real, authority, receipt, proof ou preflight foi executado/materializado.

O Gate A seguinte criou apenas três contratos import-inert: seam de authority,
parent ops e child ops. O parecer `NEEDS_WORK` (`53b937b1…b26fe`) demonstrou que
bytes autenticados não estavam vinculados ao objeto projetado e que o caller
podia escolher trust root/verifier, inclusive com `sign`. Como parser canônico
e pinning/verifier externos reais não existem neste gate, a remediação removeu
o caminho nominal: qualquer configuração ou envelope resulta em
`BLOCKED/AUTHENTICITY_SEAM_ABSENT`, `runInput=null` e zero ports. QA aprovou
`APPROVED_STATIC_HOST_OPS_GATE_A_REMEDIATION`, SHA-256
`b28bb6f71e0a97f0b6c89a3b098d62224f2e4a0826184e44102306a461521e2f`.
Parent/child permaneceram contratos sintéticos, e os gates globais passaram
648/648. Nenhuma capability Darwin real, wiring, authority, receipt, proof,
Seatbelt, conversor ou tentativa foi criada/executada.

O Gate B parcial seguinte criou cinco módulos desconectados, testados somente
por doubles: parser canônico de authority bytes e cores de recursos/profile,
spawn literal, supervisão e child capabilities. O primeiro corte passou 59/59,
mas QA preservou `NEEDS_WORK` (`b832aead…24111`) para policy digest dependente
do root, timeline regressiva aceita, transporte sem prova de UTF-8/wire e child
recuperável após violação de ordem. A remediação separou policy/instância,
fechou causalidade e transporte e tornou order/replay irreversíveis com closure
type+identity no bypass. Parecer final
`APPROVED_PARTIAL_DISCONNECTED_DARWIN_CAPABILITIES_REMEDIATION`, SHA-256
`6fd260c00660cbfb0c3fc6051b7415b0a7dd07467e8172b87e113f3f49729693`;
focal/regressões 63/63 e global 667/667. Trust-root/verifier, file identity,
receipt/cleanup descriptor-relative e FD inventory completo continuam ausentes,
aguardando D-B1/D-B2/D-B3.

Em 30/10, o owner aprovou as direções D-B1/D-B2/D-B3, sem autorizar operação.
O incremento desconectado passou 27 testes novos, 80 regressões focais e QA
independente `APPROVED_AUTHORIZED_DISCONNECTED_GATE_B_IMPLEMENTATION`
(`b8d51280…21ccf`). Os gates globais passaram com lint, typecheck, **694/694**
testes e build. A fonte nativa continua parcial e não foi compilada; instalação,
antirollback, writer exclusion, FD inventory completo, wiring, smoke, preflight,
conversor e tentativa 5 continuam sem prova e sem autorização.

### Preparação source-only G0 R7 (02/12/2026)

- [x] Limitar o ramo estrito de `scripts/braces-entry.mjs` a `build` e
  `build:hosted` com `FOLEGO_R7_ISOLATED_BUILD=1`; recusar flag em outros
  comandos, root não literal, alias, symlink, owner/mode incorretos e binding
  divergente antes do filho.
- [x] Validar sem criar ou reparar `.sanitized-home`, `npm-cache`, `config`,
  `cache`, `tmp`, `npmrc` e `global-npmrc`; atribuir `HOME`, `TMPDIR`,
  `npm_config_cache`, XDG e configs privados ao filho. Binding local fixo
  `.folego-r7-isolation-binding.json` é arquivo 0600, com chaves exatas
  `schemaVersion`, `planVersion`, `sourceRoot`, `isolatedRoot`, `tmpDir`.
- [x] Executar somente `node --test tests/braces-isolated-home.test.mjs`:
  7/7 testes sintéticos PASS; `node --check scripts/braces-entry.mjs` PASS.
- [ ] Preparar copiador/allowlist/binding R7, congelar SHA do binding no
  supervisor, obter QA independente de fonte/escopo, P0 e decisão P1+P2.
  **P0/P1/P2/G0 permanecem NO-GO**; o binding local não autentica a decisão
  do owner. Teste sintético não prova Seatbelt, cadeia npm inicial,
  dependências Vite/vinext ou build real.

### File List Efetiva

Fontes sintéticas e inventário atual (02/12/2026): em
`qa/saas-01-hosted-h5-checkpoint/g0-quality-20261202-01/scope/` foram
adicionados `quality-q0-copy-r4.py`, `quality-q0-pre-read-verifier-r4.mjs`,
`quality-isolated-union-r4.json`, `generate-quality-union-r4.py`,
`quality-q0-copy-r5.py`, `quality-q0-supervisor-r5.py`,
`quality-q0-pre-read-verifier-r5.mjs`, `quality-q0-copy-r6.py`,
`quality-q0-supervisor-r6.py`, `quality-q0-pre-read-verifier-r6.mjs`,
os status `Q0-QUALITY-ISOLATION-R4/R5/R6-SOURCE-STATUS.md` e os testes
focados R4/R5 em `tests/` e R6 em `scope/tests/`. Pareceres:
`qa/SAAS-01-AC10-H5-G0-Q0-R4-UNION-COPIER-AUTHORITY-QA-REVIEW-2026-12-02.md`,
`qa/SAAS-01-AC10-H5-G0-Q0-R5-INTEGRATED-TRANSACTION-QA-REVIEW-2026-12-02.md`
e `qa/SAAS-01-AC10-H5-G0-Q0-R6-FD-BINDING-QA-REVIEW-2026-12-02.md`.
O inventário Q0 R7 acrescentou `allowed-source-paths-R7.json`,
`gate-b-name-candidates-R7.json`, `test-selection-candidate-R7.json`,
`adjacent-name-candidates-R7.json`, `operation-profile-R7.json`,
`quality-isolated-union-r7.json` e `Q0-R7-NAME-METADATA-UNION-STATUS.md`;
parecer `qa/SAAS-01-AC10-H5-G0-Q0-R7-NAME-METADATA-UNION-QA-REVIEW-2026-12-02.md`.
No guard G1 foram acrescentados `g1-independent-watchdog-r12/r13.py`,
`g1-external-verifier-r12/r13.mjs`, `g1-authority-executor-r12/r13.mjs`,
`g1-supervisor-r12/r13.mjs`, os status R12/R13 e seus testes sintéticos
(R12 em `tests/`, R13 em `guard/tests/`), além dos pareceres
`qa/SAAS-01-AC10-H5-G1-R12-AUTHORITY-CHAIN-SOURCE-QA-REVIEW-2026-12-02.md`
e `qa/SAAS-01-AC10-H5-G1-R13-AUTHORITY-CHAIN-SOURCE-QA-REVIEW-2026-12-02.md`.
Todos permanecem preparação; a união R7 ainda aguarda QA.

Execução local adicional de 02/12/2026: `qa/IN-PROGRESS-GOAL-GLOBAL-GATES-2026-12-02.md`
e seu parecer QA registram lint/typecheck/test; em
`qa/saas-01-hosted-h5-checkpoint/g0-build-authorized-20261202-01/`,
`copy_r7_once.py`, `supervise_copy_r7_once.py`, `build_prerequisites_r7.py`,
`P0-ONE-ATTEMPT-PREFLIGHT-2026-12-02.json`, a observação e os recibos em
`copy-attempt-20261202-01/` formam a evidência da cópia, com parecer
`qa/SAAS-01-AC10-H5-G0-R7-P0-COPY-EVIDENCE-QA-REVIEW-2026-12-02.md`.
Em `qa/saas-01-worker-sink-checkpoint/`, os planos, manifests e pareceres
`ATTEMPT-5-GATE-B-SDK-REBASE-B0A-*` e
`ATTEMPT-5-GATE-B-SDK-REBASE-B0B-*` registram o discovery, a cadeia e
os hashes SDK 27.2. São artefatos de evidência, sem aceite de build ou Gate B.

Q0 R3 e provas ambientais Q1 (02/12/2026): em
`qa/saas-01-hosted-h5-checkpoint/g0-quality-20261202-01/scope/`,
`generate-quality-union-r3.py`, `quality-isolated-union-r3.json`,
`quality-q0-copy-r3.py`, `quality-q0-pre-read-verifier-r3.mjs` e
`Q0-QUALITY-ISOLATION-R3-SOURCE-STATUS.md`; testes
`tests/quality_q0_copy_r3_synthetic_test.py` e
`tests/quality-q0-pre-read-r3.synthetic.test.mjs`; QA
`qa/SAAS-01-AC10-H5-G0-Q0-R3-UNION-COPIER-AUTHORITY-QA-REVIEW-2026-12-02.md`.
Em `qa/saas-01-hosted-h5-checkpoint/g0-quality-20261202-01/policy-probe/`
ficam `run_synthetic_probe.py`, `synthetic_child.py`, os quatro
`synthetic-policy-evidence-*.json` e
`Q1-SYNTHETIC-SEATBELT-CAPABILITY-2026-12-02.md`, com QA
`qa/SAAS-01-AC10-H5-G0-Q1-SYNTHETIC-SEATBELT-CAPABILITY-QA-REVIEW-2026-12-02.md`.
Em `qa/saas-01-hosted-h5-checkpoint/g0-quality-20261202-01/container-probe/`
ficam `replay-container-q1-fixture.py`,
`CONTAINER-Q1-ISOLATION-EVIDENCE-2026-12-02.json` e
`CONTAINER-Q1-ISOLATION-FEASIBILITY-2026-12-02.md`, com QA
`qa/SAAS-01-AC10-H5-G0-Q1-CONTAINER-FEASIBILITY-QA-AMENDMENT-R2-2026-12-02.md`.
São apenas candidatos/provas sintéticas; Q0/Q1 não foram executados.

Qualidade isolada e emendas (02/12/2026):
`qa/SAAS-01-AC10-H5-G0-QUALITY-ISOLATION-ADDENDUM-R2-2026-12-02.md`,
`qa/SAAS-01-AC10-H5-G0-QUALITY-ISOLATION-ADDENDUM-R2-QA-REVIEW-2026-12-02.md`,
`qa/SAAS-01-AC10-H5-G0-BUILD-ONLY-GATE-PLAN-R8-2026-12-02.md`,
`qa/SAAS-01-AC10-H5-G0-BUILD-ONLY-GATE-PLAN-R8A-2026-12-02.md`,
`qa/SAAS-01-AC10-H5-G1-NETWORK-RECOVERY-PLAN-R6-2026-12-02.md`,
`qa/SAAS-01-AC10-H5-G1-NETWORK-RECOVERY-PLAN-R6A-2026-12-02.md` e
`qa/SAAS-01-AC10-H5-G0-R8A-G1-R6A-ERRATA-QA-REVIEW-2026-12-02.md`.
Em `qa/saas-01-hosted-h5-checkpoint/g0-quality-20261202-01/scope/`:
`generate-quality-union-r2.py`, `quality-isolated-union-r2.json`,
`quality-q0-copy-r2.py`, `quality-q0-supervisor-r2.py` e
`Q0-QUALITY-ISOLATION-R2-SOURCE-STATUS.md`; teste
`tests/quality_q0_copy_r2_synthetic_test.py` e parecer
`qa/SAAS-01-AC10-H5-G0-Q0-QUALITY-ISOLATION-R2-SOURCE-QA-REVIEW-2026-12-02.md`.
Todos são preparação; Q0/Q1/G0 continuam NO-GO.

Inventário source-only do quality gate Q0 (02/12/2026): em
`qa/saas-01-hosted-h5-checkpoint/g0-quality-20261202-01/scope/` foram
adicionados candidatos versionados `allowed-source-paths-R3/R4/R5.json`,
`test-selection-candidate-R3/R4/R5.json`,
`operation-profile-R3/R4/R5.json`, os status/rationale Q0 R3–R5 e
`gate-b-name-candidates-R4/R5.json`. Parecer
`qa/SAAS-01-AC10-H5-G0-Q0-R5-NAME-METADATA-QA-REVIEW-2026-12-02.md`.
Análise e QA de contenção:
`qa/SAAS-01-AC10-H5-PROCESS-CONTAINMENT-FEASIBILITY-2026-12-02.md` e
`qa/SAAS-01-AC10-H5-PROCESS-CONTAINMENT-FEASIBILITY-QA-REVIEW-2026-12-02.md`.
O inventário Q0 é candidato NO-GO, sem leitura de conteúdo Gate B.

Preparação source-only dos watchdogs (02/12/2026), arquivos novos relativos a
`outputs/financas-pessoais/`: G0
`qa/saas-01-hosted-h5-checkpoint/g0-build-isolated-r6-20261202-01/scope/copy-r7-p0-candidate-v2.py`,
`p0-watchdog-r7-v2.py`, `COPIER-R7-V2-SOURCE-STATUS.md` no mesmo diretório e
`tests/p0_watchdog_r7_v2_test.py`; G1
`qa/saas-01-hosted-h5-checkpoint/g1-network-r3-20261202-01/guard/g1-independent-watchdog-r10.py`,
`g1-independent-watchdog-r11.py`, `g1-r11-authority-topology.mjs`,
`G1-R10-WATCHDOG-SOURCE-STATUS.md` e
`G1-R11-WATCHDOG-TOPOLOGY-SOURCE-STATUS.md` no mesmo diretório,
`tests/g1-independent-watchdog-r10.synthetic.test.mjs`,
`tests/g1-independent-watchdog-r11.synthetic.test.mjs` e
`tests/g1-r11-authority-topology.synthetic.test.mjs`. Pareceres
`qa/SAAS-01-AC10-H5-G0-R7-P0-COPIER-V2-WATCHDOG-QA-REVIEW-2026-12-02.md`,
`qa/SAAS-01-AC10-H5-G1-R10-WATCHDOG-SOURCE-QA-REVIEW-2026-12-02.md` e
`qa/SAAS-01-AC10-H5-G1-R11-WATCHDOG-TOPOLOGY-SOURCE-QA-REVIEW-2026-12-02.md`.
São candidatos sintéticos; P0 e G1 reais continuam NO-GO.

Preparação source-only G0 P0 R7 (02/12/2026), arquivos novos relativos a
`outputs/financas-pessoais/` em
`qa/saas-01-hosted-h5-checkpoint/g0-build-isolated-r6-20261202-01/scope/`:
`copy-allowlist-r7.json`, `dependency-allowlist-r7.json`,
`excluded-basename-audit-r7.json`, `setup-outputs-r7.json`,
`scope-audit-r7.json`, `SCOPE-R7-CANDIDATE-RATIONALE.md`,
`copy-r7-p0-candidate-v1.py` e `COPIER-R7-V1-SOURCE-STATUS.md`.
Pareceres novos: `qa/SAAS-01-AC10-H5-G0-R7-P0-SCOPE-MANIFESTS-QA-REVIEW-2026-12-02.md`
e `qa/SAAS-01-AC10-H5-G0-R7-P0-COPIER-V1-QA-SOURCE-REVIEW-2026-12-02.md`.
Ambos registram `NEEDS_WORK` para decisão P0; nenhuma cópia ocorreu.

Preparação source-only G1 R5 (02/12/2026), arquivos novos relativos a
`outputs/financas-pessoais/` em
`qa/saas-01-hosted-h5-checkpoint/g1-network-r3-20261202-01/guard/`:
`g1-pre-spawn-link-r5.mjs`, `g1-signed-decision-r5.mjs`,
`g1-external-verifier-r5.mjs`, `g1-authority-executor-r5.mjs`,
`g1-local-policy-verifier-r5.mjs`, `g1-fd-peer-auditor-r5.mjs` e
`G1-R5-AUTHORITY-SOURCE-STATUS.md`; parecer
`qa/SAAS-01-AC10-H5-G1-R5-AUTHORITY-SOURCE-QA-REVIEW-2026-12-02.md`.
A fonte permanece bloqueada por pins ausentes e o QA identificou guardas
insuficientes de caminhos e árvore de processos; P1/P1b/P2/G1 não foram
executados.

Correções source-only G1 R6–R9 (02/12/2026): para cada sufixo `r6`, `r7`,
`r8` e `r9`, foram criadas versões dos mesmos seis módulos G1 acima no mesmo
diretório `guard/`, com o sufixo substituído, e um
`G1-R<versão>-AUTHORITY-SOURCE-STATUS.md` correspondente. Pareceres históricos
`qa/SAAS-01-AC10-H5-G1-R6-AUTHORITY-SOURCE-QA-REVIEW-2026-12-02.md`,
`qa/SAAS-01-AC10-H5-G1-R7-AUTHORITY-SOURCE-QA-REVIEW-2026-12-02.md`,
`qa/SAAS-01-AC10-H5-G1-R8-AUTHORITY-SOURCE-QA-REVIEW-2026-12-02.md` e
`qa/SAAS-01-AC10-H5-G1-R9-AUTHORITY-SOURCE-QA-REVIEW-2026-12-02.md`.
R9 é o candidato atual; R5–R8 ficam preservados como histórico. Nenhum
supervisor G1 foi executado.

Preparação source-only G0 R7 (02/12/2026), arquivos relativos a
`outputs/financas-pessoais/`: `scripts/braces-entry.mjs` (ramo estrito R7),
`tests/braces-isolated-home.test.mjs` (novo teste sintético) e
`qa/SAAS-01-AC10-H5-G0-R7-BRACES-SOURCE-QA-REVIEW-2026-12-02.md` (QA estática
independente). O teste fica fora da cópia de build e pertence ao quality gate
próprio. Binding R7 e diretórios privados ainda não foram criados no pacote
ativo; o parecer aprova apenas fonte e teste sintético, sem liberar P0/P1/P2/G0.

Preparação source-only G1 R4 (02/12/2026), arquivos novos relativos a `outputs/financas-pessoais/`: `tests/helpers/saas-hosted-h5-r4-g1-focus-probe.mjs`, `qa/saas-01-hosted-h5-checkpoint/g1-network-r3-20261202-01/guard/g1-fd-peer-exec-wrapper-r4.py`, `qa/saas-01-hosted-h5-checkpoint/g1-network-r3-20261202-01/guard/g1-fd-peer-protocol-r4.mjs`, `qa/saas-01-hosted-h5-checkpoint/g1-network-r3-20261202-01/guard/g1-local-policy-verifier-r4.mjs`, `qa/saas-01-hosted-h5-checkpoint/g1-network-r3-20261202-01/guard/g1-fd-peer-auditor-r4.mjs`. Perfil R3 literal reaproveitado sem alteração; fontes R2/R3/R3b preservadas.

Revisão source-only R3b (02/12/2026): novo `qa/saas-01-hosted-h5-checkpoint/g1-network-r3-20261202-01/guard/g1-fd-peer-exec-wrapper.py`; atualizados `tests/helpers/saas-hosted-h5-r3-g1-focus-probe.mjs` e `qa/saas-01-hosted-h5-checkpoint/g1-network-r3-20261202-01/guard/g1-local-policy-verifier.mjs`. Bytes do parecer QA do candidato R3 anterior são históricos; novo QA pendente.

Preparação G1 network R3 source-only (02/12/2026), arquivos novos relativos a `outputs/financas-pessoais/`: `tests/helpers/saas-hosted-h5-r3-g1-focus-probe.mjs`, `qa/saas-01-hosted-h5-checkpoint/g1-network-r3-20261202-01/guard/g1-webkit-5297.sb`, `qa/saas-01-hosted-h5-checkpoint/g1-network-r3-20261202-01/guard/g1-local-policy-verifier.mjs`. Fonte R2 preservada; QA R3 de fonte, P1 e P2 pendentes.

Preparação G0/G1 H5/WebKit R2 (02/12/2026), arquivos novos relativos a `outputs/financas-pessoais/`: `tests/helpers/saas-hosted-h5-r2-freeze.mjs`, `tests/helpers/saas-hosted-h5-r2-runner.mjs`, `tests/helpers/saas-hosted-h5-r2-fixture.ts`, `tests/helpers/saas-hosted-h5-r2-g1-focus-probe.mjs`, `tests/saas-hosted-h5-r2.spec.ts`, `playwright.saas-hosted-h5-r2.config.ts`. Harness b43 original preservado; G0 e G1 incompletos.

Checkpoint adicional: `qa/IN-PROGRESS-GOAL-CHECKPOINT-2026-12-01.md`, `qa/IN-PROGRESS-GOAL-QA-REVIEW-2026-12-01.md`, `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-B0B-1B-B-HASH-EVIDENCE-2026-12-01.json`, `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-B0B-1B-B-HASH-QA-REVIEW-2026-12-01.md`, `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-B0B-1B-B-PROCEDURAL-ARCH-RECONCILIATION-2026-12-01.md`, `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-RECOVERY-R1-R2-LITERAL-PLAN-2026-12-01.md` e `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-RECOVERY-R1-R2-PLAN-QA-REVIEW-2026-12-01.md` (novos); `tests/saas-worker-sink-attempt5-legacy-adapter-disabled.test.ts` (corrigido, já listado abaixo). Os hashes históricos desse teste não atestam seus bytes atuais.

Arquivos materializados nos incrementos de 20–21/10/2026; lista sujeita ao fechamento
dos achados e à próxima etapa de cliente. Todos os caminhos abaixo, exceto a
story, são relativos a `outputs/financas-pessoais/`.

- `db/schema.ts`
- `drizzle/0001_keen_bug.sql`
- `drizzle/meta/0001_snapshot.json`
- `drizzle/meta/_journal.json`
- `drizzle/0002_last_gauntlet.sql`
- `drizzle/meta/0002_snapshot.json`
- `server/saas/types.ts`
- `server/saas/storage.ts`
- `server/saas/identity.ts`
- `server/saas/flags.ts`
- `server/saas/migration.ts`
- `server/saas/finance.ts`
- `server/saas/api.ts`
- `server/saas/rate-limit.ts`
- `server/saas/observability.ts`
- `server/saas/shadow.ts`
- `server/cloud.ts`
- `app/api/v1/service.ts`
- `app/api/v1/account/route.ts`
- `app/api/v1/finance/snapshot/route.ts`
- `app/api/v1/finance/history/route.ts`
- `app/api/v1/finance/restore/route.ts`
- `app/api/v1/health/route.ts`
- `app/api/cloud/snapshot/route.ts`
- `app/api/cloud/history/route.ts`
- `app/api/cloud/restore/route.ts`
- `app/api/cloud/health/route.ts`
- `src/saas-cli.ts`
- `tests/saas-foundation.test.ts`
- `tests/saas-api.test.ts`
- `tests/saas-adversarial.test.ts`
- `tests/saas-shadow.test.ts`
- `tests/saas-shadow-adversarial.test.ts`
- `tests/saas-observability.test.ts`
- `tests/saas-cli-backup.test.ts`
- `tests/helpers/saas01-d1.ts`
- `package.json` (script `cli:saas` e overrides restritos de dependências)
- `package-lock.json`
- `README.md`
- `docs/SAAS-01-API-CONTRACT.md`
- `docs/SAAS-01-DATA-MIGRATION.md`
- `qa/IMPLEMENTATION-GOAL-TRACKER.md`
- `qa/SAAS-01-DATA-REVIEW.md`
- `qa/SAAS-01-ARCH-REVIEW.md`
- `qa/SAAS-01-TEST-PLAN.md`
- `qa/SAAS-01-API-IMPLEMENTATION.md`
- `qa/SAAS-01-INDEPENDENT-REVIEW.md`
- `plan/self-critique-SAAS-01-api.json`
- `plan/self-critique-SAAS-01-shadow.json`
- `qa/SAAS-01-SHADOW-DESIGN.md`
- `qa/SAAS-01-PWA-ADAPTER-DESIGN.md`
- `qa/SAAS-01-OBSERVABILITY.md`
- `qa/SAAS-01-SHADOW-IMPLEMENTATION.md`
- `qa/SAAS-01-SHADOW-DATA-REVIEW.md`
- `qa/SAAS-01-SHADOW-INDEPENDENT.md`
- `qa/saas-01-baseline/` (logs e resultados)
- `qa/saas-01-checkpoint/` (logs e resultados integrados)
- `qa/saas01-independent-focused.log`
- `qa/saas-01-shadow-checkpoint/` (gates, tentativas preservadas e revisão isolada)
- `qa/saas01-shadow-*.log` (evidência focada independente)
- `tests/saas-cli-paths.test.ts`
- `tests/saas-rate-adversarial.test.ts`
- `qa/SAAS-01-RATE-LIMIT-DESIGN.md`
- `qa/SAAS-01-PWA-ADAPTER-DESIGN.md`
- `plan/self-critique-SAAS-01-rate.json`
- `qa/SAAS-01-RATE-INDEPENDENT.md`
- `qa/saas-01-rate-checkpoint/results.json`
- `qa/saas-01-rate-checkpoint/review-source-manifest.json`
- `qa/saas-01-rate-checkpoint/coderabbit-review.txt`
- `server/saas/capabilities.ts`
- `app/api/capabilities/route.ts`
- `app/api/bank/service.ts`
- `server/personal-bank.ts`
- `tests/saas-capabilities.test.ts`
- `tests/saas-bank-bridge.test.ts`
- `tests/saas-cloud-client.test.ts`
- `tests/saas-pwa-adversarial.test.ts`
- `tests/saas-pwa-ui.spec.ts`
- `tests/helpers/saas-pwa-vite.config.ts`
- `playwright.saas-qa.config.ts`
- `plan/self-critique-SAAS-01-pwa-client.json`
- `qa/SAAS-01-PWA-INDEPENDENT.md`
- `qa/saas-01-pwa-checkpoint/results.json`
- `qa/saas-01-pwa-checkpoint/review-source-manifest.json`
- `qa/saas-01-pwa-checkpoint/source-integrity.json`
- `qa/saas01-pwa-browser-results.json`
- `tests/saas-rollback-rejection.test.ts`
- `tests/saas-review-regressions.test.ts`
- `qa/SAAS-01-ROLLBACK-REJECTION-DESIGN.md`
- `qa/SAAS-01-PWA-REVIEW-FIXES.md`
- `qa/SAAS-01-IMPORT-PREFLIGHT-REVIEW.md`
- `qa/SAAS-01-SERVICE-WORKER-VALIDATION-PLAN.md`
- `qa/SAAS-01-DEPENDENCY-BUILD-AUDIT.md`
- `qa/SAAS-01-DEPENDENCY-REMEDIATION-DESIGN.md`
- `qa/SAAS-01-HOSTED-RUNTIME-PLAN.md`
- `qa/SAAS-01-DEPENDENCY-INDEPENDENT.md`
- `qa/SAAS-01-HOSTED-RUNTIME-IMPLEMENTATION.md`
- `qa/SAAS-01-HOSTED-INDEPENDENT.md`
- `qa/SAAS-01-HOSTED-V1-PLAN.md`
- `qa/SAAS-01-HOSTED-V1-IMPLEMENTATION.md`
- `qa/SAAS-01-HOSTED-V1-INDEPENDENT.md`
- `qa/saas-01-hosted-v1-checkpoint/`
- `qa/saas01-hosted-v1-scan/`
- `tests/helpers/saas-hosted-v1-fixtures.mjs`
- `tests/helpers/saas-hosted-provider-fixture.mjs`
- `tests/saas-hosted-v1-smoke.runtime.ts`
- `tests/saas-hosted-v1-independent.runtime.ts`
- `tests/personal-bank-redirect.test.ts`
- `plan/self-critique-SAAS-01-hosted-v1.json`
- `tests/saas-dependency-compat.test.ts`
- `tests/saas-dependency-independent.test.ts`
- `plan/self-critique-SAAS-01-dependencies.json`
- `qa/saas-01-dependency-checkpoint/`
- `qa/saas-01-dependency-independent/`
- `qa/saas01-dependency-promoted-scan/`
- `tests/helpers/saas-hosted-runtime.mjs`
- `tests/helpers/saas-hosted-control.ts`
- `tests/helpers/saas-hosted-global-setup.ts`
- `tests/helpers/saas-hosted-browser-preflight.mjs`
- `tests/saas-hosted-smoke.runtime.ts`
- `tests/saas-hosted-independent.runtime.ts`
- `tests/cloud-ui.spec.ts`
- `tests/bank-ui.spec.ts`
- `playwright.saas-hosted.config.ts`
- `plan/self-critique-SAAS-01-hosted.json`
- `qa/saas-01-hosted-runtime-checkpoint/`
- `qa/saas01-dependency-audit/`
- `qa/saas-01-import-preflight-checkpoint/`
- `qa/saas-01-review-fixes-checkpoint/`
- `qa/saas01-review-independent-sources.json`
- `qa/saas01-review-browser-results.json`
- `src/cloud.ts`
- `src/main.ts`
- `src/style.css`
- `public/sw.js`
- `app/content-security-policy.ts`
- `app/route.ts`
- `scripts/precache.mjs`
- `scripts/build-hosted.mjs`
- `server/server.ts`
- `tests/saas-csp.test.ts`
- `tests/saas-sw-build.test.ts`
- `tests/saas-service-worker.spec.ts`
- `tests/helpers/saas-sw-server.mjs`
- `playwright.saas-sw.config.ts`
- `playwright.saas-local-regression.config.ts`
- `tests/helpers/saas-local-regression-server.mjs`
- `plan/self-critique-SAAS-01-sw.json`
- `qa/SAAS-01-SERVICE-WORKER-INDEPENDENT.md`
- `qa/SAAS-01-LOCAL-REGRESSION.md`
- `qa/saas-01-sw-checkpoint/`
- `qa/saas-local-regression/`
- `tests/saas-ui-compat.spec.ts`
- `playwright.saas-ui-compat.config.ts`
- `tests/saas-t07-v3.spec.ts`
- `playwright.saas-t07-v3.config.ts`
- `tests/helpers/saas-hosted-release-v3-preflight.mjs`
- `qa/saas-01-csp-checkpoint/`
- `qa/saas-01-t07-checkpoint/` (tentativa histórica XSS-01 preservada)
- `qa/saas-01-t07-v3-checkpoint/`
- `qa/saas-ui-compat/`
- `qa/saas01-sw-final-build-scan/`
- `qa/saas01-sw-matrix-results.json`
- `qa/saas01-sw-canonical-results.json`
- `qa/saas01-sw-browser-results.json`
- `qa/saas-01-hosted-v1-checkpoint/astra-diagnosis/`
- `qa/saas-01-hosted-v1-checkpoint/raw-isolation-current/`
- `qa/saas-01-hosted-v1-checkpoint/transport-repair/`
- `qa/saas01-hosted-transport-scan/`
- `qa/saas-01-braces-candidate/`
- `qa/SAAS-01-BRACES-REMEDIATION-PLAN.md`
- `qa/SAAS-01-HOSTED-H5-PLAN.md` (plano; execução parcial)
- `qa/SAAS-01-HOSTED-H5-INDEPENDENT.md`
- `qa/saas-01-hosted-h5-checkpoint/`
- `qa/SAAS-01-H6-OBSERVER-DESIGN.md`
- `qa/SAAS-01-H6-VOLUME-PLAN.md` (P0–P3 executados no recorte local sintético)
- `qa/saas-01-h6-observer-checkpoint/`
- `tests/saas-hosted-h6-observer.runtime.ts`
- `tests/saas-hosted-h6-capacity.runtime.ts`
- `tests/saas-hosted-h6-maximum.runtime.ts`
- `qa/saas-01-h6-capacity-checkpoint/dev/run-phase.mjs`
- `qa/saas-01-h6-capacity-checkpoint/dev/run-p3.mjs`
- `qa/saas-01-h6-capacity-checkpoint/dev/freeze-header-sensor-04.json`
- `qa/saas-01-h6-capacity-checkpoint/dev/freeze-p3-01.json`
- `qa/saas-01-h6-capacity-checkpoint/dev/freeze-p3-02.json`
- `qa/saas-01-h6-capacity-checkpoint/dev/p3-implementation-01/`
- `qa/saas-01-h6-capacity-checkpoint/dev/p3-implementation-02/`
- `qa/saas-01-h6-capacity-checkpoint/dev/runs/`
- `qa/saas-01-h6-capacity-checkpoint/p0-headerfix-04-result-review.json`
- `qa/saas-01-h6-capacity-checkpoint/p1-headerfix-04-result-review.json`
- `qa/saas-01-h6-capacity-checkpoint/p2-headerfix-04-result-review.json`
- `qa/saas-01-h6-capacity-checkpoint/g2-capacity-architecture-review.json`
- `qa/saas-01-h6-capacity-checkpoint/g2-budget-review.json`
- `qa/saas-01-h6-capacity-checkpoint/g3-p3-source-review-v1-no-go.json`
- `qa/saas-01-h6-capacity-checkpoint/g3-p3-source-review.json`
- `qa/saas-01-h6-capacity-checkpoint/g3-p3-review.json`
- `qa/saas-01-h6-capacity-checkpoint/g3-p3-gate-review.json`
- `qa/saas-01-h6-capacity-checkpoint/p3-capacity-01-result-review.json`
- `tests/helpers/saas-hosted-h5-fixture.ts`
- `tests/helpers/saas-hosted-h5-runner.mjs`
- `tests/saas-hosted-h5-smoke.runtime.ts`
- `tests/saas-hosted-h5-independent.runtime.ts`
- `tests/saas-hosted-h5.spec.ts`
- `tests/saas-lifecycle.test.ts`
- `tests/saas-hosted-response-observer.runtime.ts`
- `playwright.saas-hosted-h5.config.ts`
- `qa/saas01-h5-lifecycle-scan/`
- `qa/saas-01-braces-patch-checkpoint/` (candidata isolada, não promovida)
- `tsconfig.json`
- `tsconfig.worker.json`
- `tests/helpers/saas-hosted-h6-companion.worker.ts`
- `tests/helpers/saas-hosted-h6-companion.mjs`
- `tests/saas-hosted-h6-companion.runtime.ts`
- `qa/SAAS-01-H6-COMPANION-DESIGN.md`
- `qa/saas-01-h6-companion-checkpoint/`
- `BRACES-PATCH-README.md`
- `patches/braces-depth-v2/`
- `scripts/braces-install-ci.mjs`
- `scripts/braces-entry.mjs`
- `scripts/braces-patch.mjs`
- `scripts/braces-tests.mjs`
- `tests/braces-patch.test.mjs`
- `tests/braces-value-queue.test.mjs`
- `tests/braces-vinext-fixture.mjs`
- `qa/saas-01-braces-patch-v2-checkpoint/`
- `qa/saas-01-ac-threat-reconciliation/`
- `tests/helpers/saas-worker-sink-fixture.mjs`
- `tests/saas-worker-sink.runtime.ts`
- `qa/saas-01-worker-sink-checkpoint/run.mjs`
- `qa/saas-01-worker-sink-checkpoint/` (entrada
  abrangente: preflights históricos, locks, tentativa 1 bruta, tentativas 2/3 e reconciliações)
- `qa/saas-01-worker-sink-checkpoint/post-run-attempt-2.json`
- `qa/saas-01-worker-sink-checkpoint/POST-RUN-ATTEMPT-2.md`
- `qa/saas-01-worker-sink-checkpoint/.attempt-3.lock`
- `qa/saas-01-worker-sink-checkpoint/attempt-3/` (sete artefatos brutos preservados)
- `qa/saas-01-worker-sink-checkpoint/attempt-3-independent-qa.json` (parecer independente preservado)
- `qa/saas-01-worker-sink-checkpoint/POST-RUN-ATTEMPT-3.md`
- `qa/saas-01-worker-sink-checkpoint/post-run-attempt-3.json`
- `qa/SAAS-01-OBSERVABILITY.md` (reconciliação pós-run da tentativa 3)
- `qa/IMPLEMENTATION-GOAL-TRACKER.md` (onda 23, reconciliação da tentativa 3)
- `qa/saas-01-worker-sink-checkpoint/attempt-4-execution-seal.json` (autorização one-shot consumida)
- `qa/saas-01-worker-sink-checkpoint/.attempt-4.lock`
- `qa/saas-01-worker-sink-checkpoint/attempt-4/` (13 artefatos RED preservados)
- `qa/saas-01-worker-sink-checkpoint/attempt-4-independent-qa.json`
- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-4-BOOT-DB-ARCHITECTURE-REVIEW.md`
- `qa/saas-01-worker-sink-checkpoint/POST-RUN-ATTEMPT-4.md`
- `qa/saas-01-worker-sink-checkpoint/post-run-attempt-4.json`
- `qa/SAAS-01-OBSERVABILITY.md` (reconciliação pós-run da tentativa 4)
- `qa/IMPLEMENTATION-GOAL-TRACKER.md` (onda 24, reconciliação da tentativa 4)
- `qa/saas-01-worker-sink-checkpoint/attempt5-bootstrap-contract.mjs`
- `tests/saas-worker-sink-attempt5-bootstrap.test.ts`
- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-PREPARATION.md`
- `qa/saas-01-worker-sink-checkpoint/attempt-5-bootstrap-qa-review.json`
- `qa/saas-01-worker-sink-checkpoint/attempt-5-bootstrap-global-gates.json`
- `qa/saas-01-worker-sink-checkpoint/check-attempt-5-manifest.mjs`
- `tests/helpers/saas-worker-sink-attempt5-fixture.mjs`
- `tests/saas-worker-sink-attempt5.runtime.ts`
- `tests/saas-worker-sink-attempt5-wiring.test.ts`
- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-STATIC-WIRING-PREPARATION.md`
- `qa/saas-01-worker-sink-checkpoint/attempt-5-static-wiring-qa-review.json`
- `qa/saas-01-worker-sink-checkpoint/attempt-5-static-wiring-remediation-qa-review.json`
- `qa/saas-01-worker-sink-checkpoint/attempt-5-static-wiring-final-qa-review.json`
- `qa/saas-01-worker-sink-checkpoint/attempt-5-static-wiring-global-gates.json`
- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-RUNNER-ARCHITECTURE.md`
- `qa/saas-01-worker-sink-checkpoint/run-attempt-5.mjs`
- `tests/saas-worker-sink-attempt5-runner.test.ts`
- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-RUNNER-PREPARATION.md`
- `qa/saas-01-worker-sink-checkpoint/attempt-5-runner-static-qa-review.json`
- `qa/saas-01-worker-sink-checkpoint/attempt-5-runner-static-remediation-qa-review.json`
- `qa/saas-01-worker-sink-checkpoint/attempt-5-runner-static-r2-qa-review.json`
- `qa/saas-01-worker-sink-checkpoint/attempt-5-runner-static-r3-qa-review.json`
- `qa/saas-01-worker-sink-checkpoint/attempt-5-runner-static-global-gates.json`
- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-CONVERTER-CONFINEMENT-ARCHITECTURE.md`
- `qa/saas-01-worker-sink-checkpoint/attempt5-converter-enforcement.mjs`
- `tests/saas-worker-sink-attempt5-confinement.test.ts`
- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-CONVERTER-CONFINEMENT-PREPARATION.md`
- `qa/saas-01-worker-sink-checkpoint/attempt-5-converter-confinement-static-qa-review.json`
- `qa/saas-01-worker-sink-checkpoint/attempt-5-converter-confinement-remediation-qa-review.json`
- `qa/saas-01-worker-sink-checkpoint/attempt-5-converter-confinement-r2-qa-review.json`
- `qa/saas-01-worker-sink-checkpoint/attempt-5-converter-confinement-r3-qa-review.json`
- `qa/saas-01-worker-sink-checkpoint/attempt-5-converter-confinement-r4-qa-review.json`
- `qa/saas-01-worker-sink-checkpoint/attempt-5-converter-confinement-static-global-gates.json`
- `tests/saas-worker-sink-attempt5-confinement-integration.test.ts`
- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-CONVERTER-PREFLIGHT-INTEGRATION.md`
- `qa/saas-01-worker-sink-checkpoint/attempt-5-converter-preflight-integration-qa-review.json`
- `qa/saas-01-worker-sink-checkpoint/attempt-5-converter-preflight-integration-remediation-qa-review.json`
- `qa/saas-01-worker-sink-checkpoint/attempt-5-converter-preflight-integration-final-qa-review.json`
- `qa/saas-01-worker-sink-checkpoint/attempt-5-converter-preflight-integration-global-gates.json`
- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-CONVERTER-PREFLIGHT-HELPER-ARCHITECTURE.md`
- `qa/saas-01-worker-sink-checkpoint/attempt5-converter-preflight-helper.mjs`
- `tests/saas-worker-sink-attempt5-preflight-helper.test.ts`
- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-CONVERTER-PREFLIGHT-HELPER-PREPARATION.md`
- `qa/saas-01-worker-sink-checkpoint/attempt-5-converter-preflight-helper-qa-review.json`
- `qa/saas-01-worker-sink-checkpoint/attempt-5-converter-preflight-helper-remediation-qa-review.json`
- `qa/saas-01-worker-sink-checkpoint/attempt-5-converter-preflight-helper-global-gates.json`
- `qa/saas-01-worker-sink-checkpoint/attempt5-converter-preflight-runner.mjs`
- `tests/saas-worker-sink-attempt5-preflight-runner.test.ts`
- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-CONVERTER-PREFLIGHT-RUNNER-PREPARATION.md`
- `qa/saas-01-worker-sink-checkpoint/attempt-5-converter-preflight-runner-qa-review.json`
- `qa/saas-01-worker-sink-checkpoint/attempt-5-converter-preflight-runner-remediation-qa-review.json`
- `qa/saas-01-worker-sink-checkpoint/attempt-5-converter-preflight-runner-global-gates.json`
- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-CONVERTER-PREFLIGHT-HOST-OPS-ARCHITECTURE.md`
- `qa/saas-01-worker-sink-checkpoint/attempt5-converter-preflight-authority-seam.mjs`
- `qa/saas-01-worker-sink-checkpoint/attempt5-converter-preflight-parent-ops.mjs`
- `qa/saas-01-worker-sink-checkpoint/attempt5-converter-preflight-child-ops.mjs`
- `tests/saas-worker-sink-attempt5-preflight-authority-seam.test.ts`
- `tests/saas-worker-sink-attempt5-preflight-parent-ops.test.ts`
- `tests/saas-worker-sink-attempt5-preflight-child-ops.test.ts`
- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-CONVERTER-PREFLIGHT-HOST-OPS-PREPARATION.md`
- `qa/saas-01-worker-sink-checkpoint/attempt-5-converter-preflight-host-ops-static-qa-review.json`
- `qa/saas-01-worker-sink-checkpoint/attempt-5-converter-preflight-host-ops-remediation-qa-review.json`
- `qa/saas-01-worker-sink-checkpoint/attempt-5-converter-preflight-host-ops-global-gates.json`
- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-CONVERTER-PREFLIGHT-DARWIN-CAPABILITIES-ARCHITECTURE.md`
- `qa/saas-01-worker-sink-checkpoint/attempt5-preflight-darwin-authority-bytes.mjs`
- `qa/saas-01-worker-sink-checkpoint/attempt5-preflight-darwin-owned-resources.mjs`
- `qa/saas-01-worker-sink-checkpoint/attempt5-preflight-darwin-spawn.mjs`
- `qa/saas-01-worker-sink-checkpoint/attempt5-preflight-darwin-supervision.mjs`
- `qa/saas-01-worker-sink-checkpoint/attempt5-preflight-darwin-child-capabilities.mjs`
- `tests/saas-worker-sink-attempt5-preflight-darwin-authority-bytes.test.ts`
- `tests/saas-worker-sink-attempt5-preflight-darwin-owned-resources.test.ts`
- `tests/saas-worker-sink-attempt5-preflight-darwin-spawn.test.ts`
- `tests/saas-worker-sink-attempt5-preflight-darwin-supervision.test.ts`
- `tests/saas-worker-sink-attempt5-preflight-darwin-child-capabilities.test.ts`
- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-CONVERTER-PREFLIGHT-DARWIN-CAPABILITIES-PARTIAL-PREPARATION.md`
- `qa/saas-01-worker-sink-checkpoint/attempt-5-preflight-darwin-capabilities-partial-qa-review.json`
- `qa/saas-01-worker-sink-checkpoint/attempt-5-preflight-darwin-capabilities-partial-remediation-qa-review.json`
- `qa/saas-01-worker-sink-checkpoint/attempt-5-preflight-darwin-capabilities-partial-global-gates.json`
- `qa/saas-01-worker-sink-checkpoint/implementation-log.md` (documento evolutivo)
- `qa/saas-01-worker-sink-checkpoint/self-critique.json` (documento evolutivo)
- `docs/WEB-MOBILE-STRATEGY.md`
- `docs/OPEN-DECISIONS-REGISTER.md` (owner/desenvolvedor e D-01 parcial)
- `docs/BETA-PRIVACY-NOTICE-DRAFT.md`
- `docs/LGPD-PRIVACY-OPERATIONS.md`
- `docs/SUPPORT-PLAYBOOK.md`
- `docs/BETA-TERMS-DRAFT.md`
- `docs/stories/SAAS-01.story.md` (relativo à raiz do repositório)

## QA Results

Em 02/12/2026, após autorização ampla do titular para o trabalho local,
`npm run lint`, `npm run typecheck` e `npm test` terminaram com exit 0;
o teste reportou 744/744 casos. O checkpoint
`qa/IN-PROGRESS-GOAL-GLOBAL-GATES-2026-12-02.md` e seu parecer QA
`qa/IN-PROGRESS-GOAL-GLOBAL-GATES-QA-REVIEW-2026-12-02.md` aceitam apenas
essa observação local. Ainda faltam log integral durável, build isolado,
Q0/Q1, H5/WebKit e o fechamento AC11/T10; não há aceite da story.

No mesmo dia, o inventário R1 da toolchain anterior parou corretamente ao
encontrar `MacOSX.sdk -> MacOSX27.2.sdk` no lugar de 26.5. Uma nova identidade
de rebaseline registrou 12/12 descobertas, 19/19 itens da cadeia e seis
hashes SDK 27.2, cada fase com QA própria. Isso preserva
`B0B1B_REJECTED` da captura anterior; B0b-2 ainda aguarda mapeamento
Architecture/PO/QA. A cópia privada P0 R7 foi executada uma vez, sem retry,
e QA conferiu 46.944 itens de destino e 3.744 diretórios. Esse parecer
aprova a evidência da cópia, mas P0 formal e build continuam NEEDS_WORK por
reconciliação R8a e isolamento P1/P2. Referências completas no tracker da
implementação.

Após o achado do Q0 R3, o QA R4 confirmou 6/6 testes Python e 6/6 Node com
symlink no macOS, chaves distintas e parecer positivo no fixture. R5 passou
testes sintéticos, mas o QA encontrou quatro campos do FD sem vínculo ao
ARMED antes do efeito. O QA R6
`qa/SAAS-01-AC10-H5-G0-Q0-R6-FD-BINDING-QA-REVIEW-2026-12-02.md` confirmou
a correção em 14/14 Python e 6/6 Node. G1 R12 recebeu QA sintético com
achados de ordem/cleanup; o QA R13
`qa/SAAS-01-AC10-H5-G1-R13-AUTHORITY-CHAIN-SOURCE-QA-REVIEW-2026-12-02.md`
confirmou 9/9 testes focados. Ambos os resultados são source-only: Q0,
P1/P1b/P2, G0/G1 e os gates integrais permanecem NO-GO. O QA do inventário
Q0 R7 confirmou 47.116 entradas por nomes/metadados sem drift observado,
aprovando apenas o candidato literal; `GO_QUALITY_SCOPE` e Q0 real seguem
NO-GO.

Q0 R3 recebeu `NEEDS_WORK` em
`qa/SAAS-01-AC10-H5-G0-Q0-R3-UNION-COPIER-AUTHORITY-QA-REVIEW-2026-12-02.md`:
o replay de symlink falhou no macOS e o teste positivo exercitava a fonte R2;
as chaves owner/QA ainda não eram distintas e o parecer positivo não era
exigido. A prova Seatbelt Q1 confirmou que o perfil candidato permitiu
`0.0.0.0` em filho e neto, logo a barreira está NO-GO. A fixture Docker com
evidência bruta mostrou só `lo`/sem rota externa, mas também permitiu wildcard
bind e não comprovou a suíte Linux com dependências Darwin. Nenhum destes
resultados libera Q0/Q1 ou substitui os gates integrais.

O adendo de qualidade isolada R2 foi aprovado apenas para preparar fonte e
manifestos. A união de 47.112 caminhos preserva 57 testes; 7/7 testes
sintéticos do copiador Q0 passaram. O QA
`qa/SAAS-01-AC10-H5-G0-Q0-QUALITY-ISOLATION-R2-SOURCE-QA-REVIEW-2026-12-02.md`
deu `NEEDS_WORK` para Q0 real por falta de lista Gate B exata vinculada,
autoridade assinada pré-leitura, transação/source-after, write-set e supervisão.
As errata G0 R8a/G1 R6a também foram aprovadas somente para preparar fonte.
Nenhum gate integral foi repetido.

Q0 R5 foi revisado em
`qa/SAAS-01-AC10-H5-G0-Q0-R5-NAME-METADATA-QA-REVIEW-2026-12-02.md`:
360 caminhos candidatos sem drift de metadados, 57 testes selecionados e 65
nomes históricos Gate B. `GO_QUALITY_SCOPE` permanece NO-GO por closure
dinâmica, write-set e guarda pré-efeito não comprovados. A QA da análise de
contenção aceita `ARMED` antes do efeito e ausência de terminal como
`INDETERMINATE_NO_GO` somente como direção de emenda formal; nenhuma prova
operacional ou decisão anterior foi promovida.

Watchdogs sintéticos de 02/12/2026: o QA do P0 R7 v2 executou 8/8 testes
focados e manteve `NEEDS_WORK` para cópia real; o QA do G1 R10 executou 6/6
e o da topologia R11 executou 13/13, ambos com `OPERATIONAL NO-GO`.
Relatórios: `qa/SAAS-01-AC10-H5-G0-R7-P0-COPIER-V2-WATCHDOG-QA-REVIEW-2026-12-02.md`,
`qa/SAAS-01-AC10-H5-G1-R10-WATCHDOG-SOURCE-QA-REVIEW-2026-12-02.md` e
`qa/SAAS-01-AC10-H5-G1-R11-WATCHDOG-TOPOLOGY-SOURCE-QA-REVIEW-2026-12-02.md`.
Os testes não provam contenção de toda a árvore real, prazo rígido ou recibo
terminal após morte do watchdog. Os entrypoints operacionais continuam
bloqueados; P0/P1/P1b/P2/G0/G1 não foram executados.

A revisão R9 em
`qa/SAAS-01-AC10-H5-G1-R9-AUTHORITY-SOURCE-QA-REVIEW-2026-12-02.md`
fechou os dois achados de fonte R8: leitura de alvo por symlink antes da
guarda e par de evidências P1 não vinculado à decisão P1b. O parecer é
`SOURCE_ONLY`; watchdog integral, recibo terminal durável, freeze, decisão do
owner e P2/G1 permanecem pendentes. Os seis arquivos R9 passaram apenas em
`node --check`; nenhum gate operacional foi rodado.

A fonte de autoridade G1 R5 recebeu `NEEDS_WORK_SOURCE_ONLY` em
`qa/SAAS-01-AC10-H5-G1-R5-AUTHORITY-SOURCE-QA-REVIEW-2026-12-02.md`:
o filtro não exclui o caminho real do checkpoint Gate B antes da leitura e o
watchdog externo não comprova a limpeza do supervisor destacado. Uma correção
versionada está em preparação; P1/P1b/P2/G1 permanecem NO-GO.

O escopo R7 P0 e o copiador v1 receberam `NEEDS_WORK` nos pareceres
`qa/SAAS-01-AC10-H5-G0-R7-P0-SCOPE-MANIFESTS-QA-REVIEW-2026-12-02.md`
e `qa/SAAS-01-AC10-H5-G0-R7-P0-COPIER-V1-QA-SOURCE-REVIEW-2026-12-02.md`.
As listas de nomes/metadados são coerentes e o copiador recusa executar, mas
faltam classificação de caminhos, perfil `portable` confirmado, vínculo
autenticado do owner, watchdog e provas de prazo/bytes. P0 copy segue NO-GO.

Revisão R7 de 02/12/2026: `qa/SAAS-01-AC10-H5-G0-R7-BRACES-SOURCE-QA-REVIEW-2026-12-02.md`
deu `STATIC_APPROVED_SOURCE_ONLY`; o teste sintético focado passou 7/7.
Isso não revalida os gates integrais depois da edição R7 nem libera P0,
P1/P2 ou G0. A revisão do G1 R4 em
`qa/SAAS-01-AC10-H5-G1-R4-SOURCE-CANDIDATE-R2-QA-REVIEW-2026-12-02.md`
aprovou somente preparação estática; o adendo R5 de autoridade recebeu
`GO_SOURCE_PLAN_PREPARATION_ONLY` em
`qa/SAAS-01-AC10-H5-G1-SOURCE-FREEZE-ADDENDUM-R5-QA-REVIEW-2026-12-02.md`.
P1/P1b/P2/G1 continuam NO-GO.

Checkpoint de 02/12/2026: QA independente aprovou **somente a preparação
source-only** do harness H5 R2 e do probe G1 em
`qa/SAAS-01-AC10-H5-R2-G0-SOURCE-QA-REVIEW-R2-2026-12-02.md` e
`qa/SAAS-01-AC10-H5-R2-G1-PROBE-SOURCE-QA-REVIEW-2026-12-02.md`.
`npm run lint`, `npm run typecheck` e `npm test` (744/744) passaram após a
última edição da fonte. G0/G1 operacionais seguem **NO-GO**: o P0 do build
foi invalidado em `qa/saas-01-hosted-h5-checkpoint/g0-build-20261202-01/evidence/P0-STATUS.md`,
sem release congelada; a guarda de egress do probe permanece bloqueante.
Nenhum ensaio H5, browser, preflight ou build novo foi executado por este
checkpoint. O `npm test` integral inclui fixtures sintéticas locais de
Worker/D1 e loopback, sem equivaler à matriz H5.

Checkpoint de 20/10/2026, parecer de Quinn / QA independente:
**NEEDS_WORK para a story completa.** Os 23 testes adversariais independentes
passaram no D1 local, e o QA consultou os gates integrados de 96 testes,
lint/typecheck/build aprovados. Relatório:
`outputs/financas-pessoais/qa/SAAS-01-INDEPENDENT-REVIEW.md`.

Permanecem abertas PWA/offline por conta, sombra, telemetria operacional,
CodeRabbit, edge/sessões, capacidade do Worker e evidências externas aplicáveis.
O ensaio adicional de CLI pelo coordenador está registrado acima e não altera
o parecer independente nem representa aprovação final.

Segundo checkpoint, mesmo dia: `SAAS-01-SHADOW-INDEPENDENT.md` mantém
**NEEDS_WORK para a story integral**, com 36 novos casos e 23 históricos
independentes PASS em D1. O parecer de dados não identifica bloqueador aberto
no código revisado; SHA e limites estão em `SAAS-01-SHADOW-DATA-REVIEW.md`.
Sombra e observabilidade local foram implementadas nesta onda, superando essas
duas pendências do checkpoint anterior. O coordenador executou os gates
integrados atuais: 154/154 testes, lint, typecheck e build PASS.
Falhas e ajustes contratuais dos testes estão documentados e preservados,
inclusive a primeira tentativa em `qa/saas-01-shadow-checkpoint/attempt-1/`.

CodeRabbit concluiu a análise desse marco: três apontamentos major sobre o
mesmo limitador anônimo compartilhado e um minor sobre canonicalização de
caminhos da CLI. O relatório original permanece em
`qa/saas-01-shadow-checkpoint/coderabbit-review.txt`.

Terceiro checkpoint: achados corrigidos; QA aprovou o recorte rate/CLI com 12
casos independentes D1 novos e sete cenários CLI/backup. Gates integrados:
**171/171 testes PASS**, zero fail/skip/todo, lint, typecheck e build PASS.
CodeRabbit reexecutado sobre 86 fontes congelados terminou **sem findings**;
hashes e logs estão em `qa/saas-01-rate-checkpoint/`. Isso não aprova fontes
posteriores: o adapter PWA está em implementação e a story permanece In Progress.

Backend do adapter entregue pelo executor: bootstrap de capacidade sem
provisionamento/cópia e ponte bancária com precondição de conta e revalidação
antes de chamadas/retorno. 32 testes focados PASS, incluindo os dez testes
legados bancários preservados; lint focado e os dois projetos TypeScript PASS.
Esse resultado ainda aguarda QA independente D1, integração do cliente, testes
de navegador e gates globais dos novos fontes. Nenhum provedor real foi usado.

Quarto checkpoint, posterior ao handoff acima: cliente integrado, **250/250**
testes npm PASS, zero fail/skip/todo, lint, typecheck e build PASS. QA independente
aprovou 30 novos cenários (24 D1 e seis cliente Node), além de revisar as alterações
contratuais legítimas no teste de recuperação offline. A rodada final única do
navegador passou **18/18**, Chromium/WebKit em 320/390/1440, sem retries.
APIs são sintéticas e service workers ficaram bloqueados nesse ensaio de DOM.
As rodadas anteriores e correções de fixtures permanecem documentadas no relatório.
CodeRabbit deste incremento analisou 93 fontes com hashes e apontou dois major:
rollback rejeitado com fence permanente e cópias de recuperação sem limite no
localStorage. Correções com arquitetura e regressões independentes em andamento.
SW/cache, runtime hospedado, capacidade e iPhone físico continuam pendentes;
o veredito integral permanece NEEDS_WORK.

Quinto checkpoint: dois major corrigidos e revisão independente favorável ao
recorte local. **299/299 testes**, lint/typecheck/build e **30/30 casos de navegador**
PASS, sem skips ou retries. Rollback rejeitado antes da fence preserva autoridade;
falha posterior continua bloqueada. Backups usam slots fixos, com exportação,
verificação dos bytes e confirmação antes de remoção. CodeRabbit sobre 95 fontes
apontou um minor novo na ordem do preflight de importação; correção com QA em
andamento. Relatórios em `qa/saas-01-review-fixes-checkpoint/` e
`qa/SAAS-01-PWA-REVIEW-FIXES.md`. SW continuou bloqueado nos testes de DOM,
e ainda não está validado. Não há aceite integral nem evidência de produção.

Correção dirigida do minor: QA reproduziu três falhas e aprovou 28 regressões
focadas após o patch, com lint/typecheck. Executor passou 52 testes focados.
CodeRabbit sobre o diff de importação terminou sem findings; hashes e escopo
em `qa/saas-01-import-preflight-checkpoint/`. Backup/pending agora são preservados
somente após a pré-validação remota, e nunca apagados silenciosamente em catch.
Gates globais serão repetidos após o incremento SW, que está em implementação.

Auditoria T15/T16: três advisories raiz afetam 13 pacotes (6 high, 7 moderate,
incluindo propagação). Braces sem patch disponível; T15 permanece aberto. Scan
reproduzível de padrões não identificou segredo confirmado, com positivos/negativo
sintéticos e limites registrados. Build examinado é anterior ao patch SW;
novo build precisa de scan próprio. Evidência em `qa/SAAS-01-DEPENDENCY-BUILD-AUDIT.md`.

Sexto checkpoint local consolidado: **337/337 testes npm**, zero fail/skip/todo/
cancelled; lint, typecheck e build PASS. Browser final sobre fontes congelados:
**60/60 SW real**, **30/30 DOM conectado**, **46/46 UI original** e **6/6 negativas
independentes de compatibilidade**, sem skips/flaky/retries. A suíte original
`tests/ui.spec.ts` permanece byte a byte igual; a rodada 42/46 e diagnóstico ficam
preservados. Corrigidos produto/gerador, sem ignorar Axe ou reduzir asserts.

QA aprovou o recorte local em `qa/SAAS-01-SERVICE-WORKER-INDEPENDENT.md`.
CodeRabbit direcionado à canonicalização e depois à UI terminou sem findings;
o major anterior **continua OPEN para compatibilidade do root na borda hospedada**.
Hash do shell gerado local confere, mas não comprova resposta publicada. T15
continua aberto com três advisories raiz/13 pacotes sinalizados. Scan limitado
após build final não encontrou segredo confirmado; dois candidatos são fixtures,
mantidos na evidência. Não há PASS global de segurança ou produção.

Resultados reproduzíveis, hashes e limites em `qa/saas-01-sw-checkpoint/results.json`.
Pendências: jornadas hospedadas/edge/capacidade, fechamento integral T01–T20,
remediação de dependências, provas externas aplicáveis e demais stories. Story
permanece **In Progress**, goal ativo, sem publicação ou migração de dados reais.

Sétimo checkpoint local: **351/351 testes**, zero fail/skip/todo/cancelled;
lint e typecheck PASS. Após mudança exclusivamente no destino de screenshot,
lint focado e typecheck novamente PASS, com diff e hashes registrados. Build
hospedado PASS em cópia isolada, fontes/configs de produção equivalentes e
`VITE_HOSTED_BUILD=1` explícito; nenhum build padrão ativo leu `.env` pessoal.

Dois overrides restritos corrigem fflate/esbuild com revisão independente e
14 testes específicos. Audit promovido mantém **6 pacotes high da cadeia braces**,
sem alertas moderate: T15 ainda OPEN. CodeRabbit desses quatro arquivos terminou
**sem findings** após duas tentativas limitadas por quota. A revisão automática
do novo harness hospedado foi impedida por quota e continua **não executada**.
Não foi atribuída ausência de findings a esse último recorte.

Runtime local real (Worker compilado + D1 efêmero): smoke API **1/1**, QA
independente **8/8**, preflight do cliente hospedado e **31/31 jornadas legacy**
PASS, sem skips/retries. Testes de runtime têm comandos explícitos fora do glob
unitário, sem condicional que os transforme silenciosamente em arquivo vazio.
Adapters financeiros são reais; identidade e respostas bancárias de UI são
fixtures declaradas. Isso não prova sessão Sites nem transporte bancário real.

A primeira tentativa detectou cliente em modo local porque faltava a flag
pública no ambiente isolado. Foi preservada, corrigida no build e acrescentado
preflight de comportamento antes da suíte. Os dois ajustes contratuais de
recuperação/demo foram aprovados por QA antes da execução, mantendo bytes e
assertions financeiras. Dois screenshots QA históricos foram sobrescritos pelo
destino original da suíte; a perda está registrada e os destinos corrigidos,
sem alegar recuperação dos bytes antigos.

Scan limitado do novo artefato não identificou segredo confirmado; fixtures
continuam na evidência. Os oito arquivos do browser artifact são idênticos aos
do checkpoint SW anterior; essa comparação não é uma reexecução dos 142 casos.
Resultados e integridade dos 134 fontes em
`qa/saas-01-dependency-checkpoint/results.json`. H1 integral, H2/H3/H5/H6,
matriz completa, capacidade, braces, revisão automática do harness e gates
externos permanecem pendentes. Story **In Progress**, goal ativo.

Oitavo checkpoint local: **365/365 testes npm**, zero fail/skip/todo; lint e
typecheck finais PASS. Corrigido defeito real de transporte bancário:
workerd não suporta `redirect: 'error'`; agora usa `manual` e rejeita 300–399
antes de ler corpo/Location. Quatorze regressões verificam cancelamento,
ausência de follow e sanitização. A fixture CLI acompanha esse contrato.

Build isolado PASS, 95 inputs equivalentes e 121 outputs promovidos; frontend
continua idêntico nos oito arquivos do browser artifact. No Worker compilado
com D1 efêmero: smoke v1 **9/9**, H0 independente **8/8**, smoke legacy/preflight
e **31/31 jornadas legacy** PASS. A execução legacy anterior foi preservada e
restaurada; nova evidência está em `saas-01-hosted-v1-checkpoint/legacy-regression/`.
Esses resultados não compensam falhas da suíte independente.

**QA: NEEDS_WORK.** Última integral independente: **30/32 PASS, 2 FAIL**, sem
retry/skip. EPIPE na observação D1 após rejeição precoce permanece aberto. A outra
falha identificou Origin externo bloqueado pelo RPC Miniflare antes da aplicação;
o teste revisado separa essa camada e mantém os critérios JSON/isolamento da app.
A fonte atual tem **33 casos, ainda não executados**, aguardando transporte
aprovado. Dimensionamento da massa de quase 1MiB e anotação TypeScript foram
corrigidos com falhas originais preservadas, sem reduzir critérios.

Connection close não resolveu a integral. Content-Length calculado e gateway
experimental não foram promovidos: ainda houve ECONNRESET; no gateway,
MF-Route-Override alcançou o HTML raiz sem passar pelo token. Essa prova não
demonstra acesso autenticado à API nem vazamento financeiro. Nenhum experimento
foi convertido em aprovação ou usado para modificar o produto.

CodeRabbit: snapshot de 16 arquivos terminou sem findings; dois arquivos QA
mudaram depois e o delta não recebeu revisão automática. Scan delimitado sem
segredo confirmado, três candidatos sintéticos mantidos. Braces/T15, H5/H6,
matriz integral, revisão do transporte e evidências externas seguem abertos.
Story **In Progress**, goal **active**. Resultados/hashes:
`qa/saas-01-hosted-v1-checkpoint/results.json`.

Nono checkpoint local: transporte QA corrigido e **APPROVED** pelo QA
independente no helper `c5694c4a…04d8f`. A entrada raw é recusada antes do
produto; o RPC privado assíncrono usa Blob integralmente serializado e guards
403 determinísticos. Produto e artefato compilado não foram alterados. As
falhas anteriores, incluindo o bloqueio síncrono dos callbacks bancários e a
serialização de erro do probe privado, permanecem preservadas.

No hash final: **9/9 H0, 33/33 integração v1, 365/365 npm e 31/31 jornadas
legacy**, zero falhas/skip/todo/cancel/retry. Lint/typecheck PASS; API smoke e
preflight hospedado PASS; CodeRabbit do delta de quatro fontes sem findings.
O build anterior permanece aplicável: 135 de 139 arquivos inventariados
idênticos, quatro mudanças exclusivamente QA; manifesto compilado
`f4a39a97…e10eeafb` verificado pelo runtime. O checkpoint legacy anterior foi
restaurado integralmente, sem substituir sua evidência histórica.

A prova de isolamento anterior foi ampliada após descoberta de ingresso raw
indevido na fixture local; não representa incidente no site publicado.
O novo H0 exige 403 e invariância de tabelas, quotas e contadores. A expectativa
Origin agora verifica o guard JSON real do produto e exatamente quatro
incrementos de quota financeira, sem cobrança bancária adicional, conforme
parecer arquitetural. Não houve redução de invariantes para obter verde.

H5/H6, matriz T01–T20 integral, dependência braces/T15 e evidências reais de
borda/dispositivo continuam pendentes. Story **In Progress / NEEDS_WORK**,
goal **active**. Consolidação e fontes congeladas:
`qa/saas-01-hosted-v1-checkpoint/transport-repair/results.json`.

Décimo checkpoint, H5 ainda em andamento: infraestrutura de barreiras e fixture
aprovada independentemente com **6/6**, regressões H0 **9/9** e v1 **33/33**,
no helper `66c2ab13…09852d`. Inventário **78 casos únicos** em seis combinações
Chromium/WebKit × 320/390/1440; inventário não equivale a execução.
Primeiro piloto Chromium390: preflight 1 PASS, jornadas 5 PASS/7 FAIL.
Segundo piloto, após correções de ensaio revisadas: preflight 1 PASS,
jornadas 8 PASS/4 FAIL. Zero retry/skip; ambas as execuções preservadas.
As quatro falhas restantes impedem o aceite H5: perda de ACK não reproduzida,
corpo de resposta 403 indisponível no CDP e ausência de evento real de retorno
visível nas duas jornadas de operação em andamento. Não foram classificadas
como defeito de produto nas etapas não alcançadas. Matriz completa pendente;
nenhum requisito dispensado. Evidências e parecer em
`outputs/financas-pessoais/qa/saas-01-hosted-h5-checkpoint/` e
`outputs/financas-pessoais/qa/SAAS-01-HOSTED-H5-INDEPENDENT.md`.

Complemento do décimo checkpoint: diagnóstico comprovou reenvio HTTP automático
após drop. H5-05 passou em execução focal Chromium390 com interrupção real da
aba depois do commit, preservação dos namespaces A/B e replay exato sem
duplicação (1/1 PASS, zero retry/skip; spec `b25406fb…c3cdc`). Lint/typecheck
passaram no delta; suíte npm do checkpoint **365/365**, zero fail/skip/todo/
cancelled. Não houve mudança de produto/build. H5-08 suspensão e 09/10
continuam pendentes; prova focal com browsers visíveis também não gerou o
evento real exigido. Não foi declarada aprovação da matriz.

Décimo primeiro checkpoint — correção de lifecycle e novo artefato local:

- [x] Diagnosticar foco emulado do Playwright e comprovar evento real Chromium
  trusted+visible, mantendo vivo o documento original.
- [x] Preservar H5-09 inicialmente FAIL e H5-10 interrompido, sem convertê-los
  em aprovação.
- [x] Corrigir consulta de identidade durante busy/modal, preservar o editor da
  mesma conta e descartar efeitos de respostas obsoletas sobre a nova conta.
- [x] Reproduzir em teste a perda de um evento durante a segunda consulta e
  corrigir a coalescência com uma consulta ativa e um sinal pendente.
- [x] Revisão independente de código, lint/typecheck, **383/383 npm** sem
  fail/cancel/skip/todo e build sanitizado PASS; 95 inputs preservados.
- [x] Promover somente outputs locais com backup e hashes conferidos pelo QA;
  release `b43c80cc735d67ce1bdc7a806b450d8db36b0e8fc935152eb7f9b20633e2a338`.
- [x] Reexecutar H5-09 e H5-10 separadamente no Chromium390 visível: ambos
  **1/1 PASS**, preflight obrigatório, sem retry, sem processos próprios restantes.
- [x] CodeRabbit nativo: exit 0, **NO_FINDINGS**, 11 fontes do freeze conferidas.
- [x] Executar piloto integral Chromium390 no novo build: **13/13 PASS**,
  client1 + journeys12, dois preflights, IDs únicos, zero fail/skip/retry.
- [x] Revisão independente do piloto integral Chromium390: APPROVED neste recorte;
  hashes, 13 attachments, isolamento, eventos e ausência de egress conferidos.
- [ ] Concluir WebKit, toda a matriz H5, obrigações companion e demais gates ainda abertos.
- [x] Concluir capacidade H6 P0–P3 no recorte local sintético (checkpoint de 21/10 abaixo).

Evidências em `qa/saas-01-hosted-h5-checkpoint/lifecycle-diagnosis/`,
`lifecycle-gates/`, `lifecycle-build/` e `lifecycle-review/`. A revisão de
proveniência aprovou os 121 outputs e backups. O scan limitado dos artefatos
não encontrou novo candidato de segredo; três fixtures sintéticas anteriores
permanecem byte a byte iguais.

O observador bancário teve 52 testes de integração e focal H5-08 2/2 aprovados
no release anterior; esses resultados não aprovam automaticamente o novo build.
A candidata separada de braces teve gates próprios, mas QA encontrou uma lacuna
em ASTs com valores/filas externos. A regressão nova registrou 1 PASS e 17 FAIL;
a continuidade do agente foi bloqueada pela revisão automática de segurança
por possível risco de cibersegurança. Não houve repetição/reformulação dessa
execução pelo coordenador ou QA. Ela não foi promovida. Auditoria atual ainda
registra 6 high no conjunto e zero em dependências de produção; T15 segue OPEN.
**Story e goal continuam em andamento.**

Décimo segundo checkpoint — H5 corrente, observador H6 e documentação D-01:

- O inventário H5 contém 96 casos executáveis. As jornadas same-owner 11/12/13
  e o controle contemporâneo H5-09 ficaram RED antes dos asserts financeiros:
  o ambiente Chromium local manteve as duas páginas com foco e não entregou o
  evento real exigido. O resultado não foi convertido em defeito do produto.
- O diagnóstico WebKit final aceitou os comandos privados, mas ficou com as
  duas páginas sem foco nativo nas 117 amostras anteriores ao sensor. O ensaio
  local permanece impedido, sem terceira tentativa ou remoção da engine.
- O observador limitado H6 e a equivalência pequena foram aprovados: execução
  independente **4/4 PASS**, sem fail/cancel/skip/todo/retry. Gates atuais do
  pacote: lint e typecheck PASS; `npm test` **383/383 PASS**.
- A carga H6 não foi executada. O plano separa P0/P1, piloto P2 de três saves e
  orçamento numérico revisado antes da carga máxima P3 de 51 saves.
- D-01 permanece parcial: Lahai foi indicada como responsável formal e
  `pedro.guts@gmail.com` como canal de privacidade. Razão social/CNPJ, endereço,
  papéis jurídicos e revisão Jurídico/Privacidade continuam pendentes; nenhuma
  beta, mensagem, contrato ou coleta real foi liberada.

Evidências em `qa/saas-01-hosted-h5-checkpoint/same-owner/`,
`qa/saas-01-hosted-h5-checkpoint/lifecycle-diagnosis/webkit-native-20261020-02/`,
`qa/saas-01-h6-observer-checkpoint/`, `qa/SAAS-01-H6-VOLUME-PLAN.md` e
`docs/OPEN-DECISIONS-REGISTER.md`. A story integral continua
**In Progress / NEEDS_WORK**.

Décimo terceiro checkpoint — H6 capacidade P0–P3 (21/10/2026):

| Fase | Resultado local revisado | Parecer independente (SHA-256) |
|---|---|---|
| P0 | PASS — 10 saves pequenos; 15 HTTP 200; A revisão 10/B intacta; handshake normal comprovado | [p0-headerfix-04-result-review.json](../../outputs/financas-pessoais/qa/saas-01-h6-capacity-checkpoint/p0-headerfix-04-result-review.json) — `1c60b940bd0f1f14b3a2302a4769547066b9096f9ba89fa8470d49933abfd8d8` |
| P1 | PASS — fronteira 1 MiB: 200 aceito e 413 PAYLOAD_TOO_LARGE sem efeito financeiro/de autoridade; 7 HTTP | [p1-headerfix-04-result-review.json](../../outputs/financas-pessoais/qa/saas-01-h6-capacity-checkpoint/p1-headerfix-04-result-review.json) — `0f114d68a18f70614d4b632f8dac86cb1b64d1bc63f7dfdb8a43dce01d255efe` |
| P2 | PASS — 3 saves próximos do limite; 8 HTTP 200; A revisão 3/B intacta; orçamento G2 revisado | [p2-headerfix-04-result-review.json](../../outputs/financas-pessoais/qa/saas-01-h6-capacity-checkpoint/p2-headerfix-04-result-review.json) — `05ccb3a16d277ee41a35b18e7a10c632b443b9f7a3ca623dafc0f973ba752eb5` |
| P3 | PASS — 51 saves, retenção 50, 51 replays e concorrência same-A/cross-A/B; 111 HTTP | [p3-capacity-01-result-review.json](../../outputs/financas-pessoais/qa/saas-01-h6-capacity-checkpoint/p3-capacity-01-result-review.json) — `1679b3f09285c2aa73daadbd7881d8c26b7e9ef541ebdf3536f3eeb19cc5c858` |

A invocação P3 única foi `H6-P3-capacity-01-P3-1792558369388-f5ccb8df`, sobre
release `b43c80cc735d67ce1bdc7a806b450d8db36b0e8fc935152eb7f9b20633e2a338`.
Registrou **111 HTTP: 109 × 200 e 2 × 409**, 51 saves de A com snapshots de
1.048.205 bytes e envelopes ≤1 MiB. Na revisão 51, o histórico reteve exatamente
50 versões (2–51). Os 51 replays tiveram o primeiro `409 MUTATION_RESULT_PRUNED`
e os outros 50 resultados originais `200`, sem escrita adicional. A concorrência
same-A admitiu um vencedor e um conflito; cross-A/B admitiu ambos. Estado final:
**A revisão 53/B revisão 1, 54 escritas**, 54 receipts em cada projeção e 54
sidecars; históricos A=50/B=1. B ficou intacta até sua escrita intencional cross-A/B.

Foram retidas **426 amostras**. RSS agregado amostrado máximo **1.565.114.368 B**,
cap **1.571.209.216 B**, folga **6.094.848 B**; disco máximo **126.988.288 B**,
cap **1.369.344.000 B**. Duração **52,326 s**, incluindo cleanup completo,
`remainingOwned=[]`; zero retry/skip/todo/cancel, egress zero. São medições locais
amostradas, não pico absoluto, SLO ou capacidade de produção; a pequena folga RSS
não autoriza aumentar limites ou repetir a fase. Gates do pacote: lint/typecheck
PASS e **383/383 npm PASS**; não foram reexecutados nesta atualização documental.

O NO-GO estático P3 v1 por import incorreto do executor permanece preservado
(`a8d0c474e3a04c7aad32b289c15df9f0fa8822f94c1b8963cad63c633ced83cd`), assim como
freeze v1 e histórico RED P0. A remediação v2 alterou somente import e apontamento
do freeze; freeze v2:
`eeb4eaa5e5ce4a32fae9df00e6db2412d5e9303bea574b6f67437ea2934b790c`.
Revisão de fonte v2:
`9cb378d09239960f7e9382ed7f5a5184d62df7fb34873ece437bcc270fd72584`;
G3: `effdbcb2244c8addced78805fe620fbb9bdbe25227668b6d2c546302c3cff650`;
revisão independente do gate:
`7e4a8035a8a5fc6135908a2953902864282e86db588cca79bb915fdb41de591f`.
Result P3: `41c2c5fac20432776337347d387ba1f08485954bf906262e4826fba082938a92`.

**Capacidade H6 P0–P3 concluída somente neste recorte local sintético**, com Worker
compilado/D1 nativo descartável. **SAAS-01 continua In Progress / NEEDS_WORK e o
goal permanece ativo**: H5/WebKit e matriz completa, obrigações companion,
dependências/T15, evidências externas e SAAS-02–08 continuam pendentes.
D-01 permanece parcial para Lahai e `pedro.guts@gmail.com`; identificação cadastral,
papéis jurídicos e revisão Jurídico/Privacidade seguem abertos. Nenhum deploy,
beta, provedor, mensagem, contrato ou dado real foi liberado.

Evidência executada: [P3 result](../../outputs/financas-pessoais/qa/saas-01-h6-capacity-checkpoint/dev/runs/H6-P3-capacity-01-P3-1792558369388-f5ccb8df/result.json).

## Onda 16 — CSP e matriz T07 XSS/CSP (21/10/2026)

A política de segurança de conteúdo passou a ser gerada por modo explícito e
versionada junto ao shell. O modo `hosted` admite scripts, estilos, conexões,
imagens, worker e manifesto somente da própria origem, bloqueia objetos, base,
frames e envio de formulários; o modo `standalone` acrescenta somente o frame
necessário ao conector Pluggy e `frame-ancestors 'none'`. O precache recusa modo
ausente/inválido, e o service worker exige a CSP exata antes de instalar,
reutilizar ou servir o documento offline. Cache de documento/API/erro permanece
`no-store`. Revisão estática CSP **APPROVED** e build local **PASS** estão em
`qa/saas-01-csp-checkpoint/`; manifesto do artefato:
`34644d1da5293c563d7b4143d458eb5148352a7f7a8909880808590b6170a6ab`.

A tentativa histórica `T07-XSS-01` permanece RED e imutável: o QA classificou a
falha como oráculo do harness, não como falha do produto. A remediação v3 congelou
novo contrato de seleção do ledger, diagnóstico estático e budgets, sem reusar ou
reescrever essa evidência. Freeze final:
`eec15545e0ec60281cd5f53a2f6fcca3879ea7b4db663a290782d3f51bf73d71`.

Na tentativa única `T07-XSS-02`, Chromium aprovou **4/4** casos, zero falha,
retry ou skip. Foram conferidas 33 respostas HTTP 200, as três CSPs canônicas,
DOM, persistência/history, isolamento A/B, ledger sem extras e cleanup
`VERIFIED`; pico RSS amostrado 2.050.621.440 B, abaixo do teto de 2 GiB. Parecer
independente **APPROVED**:
`56d4f455c8b64c9ea1f5c9dea71e597bb20bd1099a28d4d39aeab48452fc8eda`.

WebKit consumiu sua única tentativa com retry zero e encerrou **RED** antes de
produzir `result.json`: `RESOURCE_SAMPLE / LOCAL_RESOURCE_OBSERVATION_FAILED`,
child exit 143. Não há requests, ledger ou casos duráveis dessa engine. A causa
específica ficou indeterminada porque o sampler não preservou o erro interno;
isso não estabelece falha do produto. O estado original de cleanup `UNKNOWN`
foi preservado. Depois do run, os cinco PIDs registrados estavam ausentes e
somente o diretório temporário/lock daquele run foram removidos, com reconciliação
auditável. QA: **NEEDS_WORK**, sem reexecução autorizada; parecer
`8fdcf057fbfd5c37eb763fe01b13161d894d171f209fa531341ae7cf06d0b46b`.

Gates atuais do pacote: lint PASS, typecheck PASS e **398/398 testes npm PASS**,
zero fail/cancel/skip/todo. Build não foi repetido porque nenhum fonte de produto
mudou depois da verificação CSP. Consolidação:
[results.json](../../outputs/financas-pessoais/qa/saas-01-t07-v3-checkpoint/results.json).
**T07 e SAAS-01 permanecem In Progress / NEEDS_WORK**; WebKit, H5 integral,
companion, T15/dependências e evidências externas continuam abertos. Nenhum
deploy, provedor, dado real ou beta foi liberado.

## Fontes

## Décimo quinto checkpoint — companion H6 C0–C2 (21/10/2026)

- [x] Corrigir a fronteira TypeScript: Worker excluído do projeto Node e incluído
  exatamente uma vez no projeto Cloudflare, com `strict` preservado.
- [x] Congelar 437 fontes e 3.666 arquivos de dependências no freeze05 e obter
  revisões independentes de arquitetura, QA e dados.
- [x] Executar C0-03 uma vez: 15 checkpoints PASS, autenticação negativa,
  isolamento A/B, migração, leituras antes/depois e repetição idempotente.
- [x] Executar C0F-01 uma vez: fault após cópia, fences/barreiras e retomada
  confirmada com rotação do `run_id`.
- [x] Executar C1-01 e revisar o orçamento antes de C2.
- [x] Executar C2-01 uma vez: 50 snapshots sintéticos de 1.048.251 B, 59 RPC,
  pico amostrado RSS 1.431.912.448 B e disco 175.992.832 B, ambos sob caps.
- [x] Confirmar zero egress/retry/skip/todo/cancel e cleanup completo em todas as fases.
- [x] Rodar lint, typecheck, **398/398 testes** e build hospedado com PASS.
- [ ] Fechar H5/WebKit, T15/dependências, evidências externas e demais stories.

File List adicionada neste checkpoint: `tsconfig.json`, `tsconfig.worker.json`,
`tests/helpers/saas-hosted-h6-companion.worker.ts`,
`tests/helpers/saas-hosted-h6-companion.mjs`,
`tests/saas-hosted-h6-companion.runtime.ts` e
`qa/saas-01-h6-companion-checkpoint/` (freeze, gates, claims, runs e pareceres).
O escopo permanece local e sintético; build posterior regenerou `dist/`, enquanto
as execuções ficam vinculadas ao snapshot imutável de app com 102 arquivos.
Story **In Progress / NEEDS_WORK**; nenhum deploy, beta, provedor ou dado real.
Consolidação: `qa/saas-01-h6-companion-checkpoint/results.json`, SHA-256
`7c27f28c6e19e8aa5f92ee8bc76db1e642970b6fcd7150264ac3b0030e1430b7`.

## Décimo sexto checkpoint — mitigação local T15 `braces` v2 (21/10/2026)

- [x] Promover `folego-braces-depth-v2` com fonte upstream, licença, diff,
  manifesto e hashes atribuídos, preservando `package-lock.json`.
- [x] Validar parser/AST/pais/valores/filas antes de qualquer walker ou mutação,
  com erro constante `BRACES_COMPLEXITY_LIMIT` e sem executar getters.
- [x] Executar serialmente **6/6 + 23/23** testes focados, incluindo 8.037 + 105
  diferenciais rasos, fronteiras 65/66 e 32.768/32.769 e regressão profunda
  somente contra a candidata corrigida.
- [x] Repetir o gate focado em Node `v25.8.1` e `v24.19.0`, ambos PASS.
- [x] Rodar lint, typecheck, **398/398 testes npm** e build, todos PASS.
- [x] Obter pareceres independentes de arquitetura e QA `APPROVED_LOCAL`.
- [ ] Encerrar o advisory upstream: audit completo permanece exit 1/6 high;
  audit omit-dev está exit 0/0.

File List adicionada neste checkpoint: `BRACES-PATCH-README.md`, `package.json`,
`patches/braces-depth-v2/`, `scripts/braces-install-ci.mjs`,
`scripts/braces-entry.mjs`, `scripts/braces-patch.mjs`,
`scripts/braces-tests.mjs`, `tests/braces-patch.test.mjs`,
`tests/braces-value-queue.test.mjs`, `tests/braces-vinext-fixture.mjs` e
`qa/saas-01-braces-patch-v2-checkpoint/`.

O patch local foi aprovado para o toolchain e os entrypoints falham fechados se
ele faltar ou divergir. A identidade upstream continua `braces@3.0.3`; isto não
é versão oficial corrigida nem audit completo verde. **T15 e SAAS-01 permanecem
In Progress / NEEDS_WORK**, sem deploy, beta, provedor ou dados reais.
Consolidação: `qa/saas-01-braces-patch-v2-checkpoint/results.json`, SHA-256
`e8b32d5dfa9c7b1d21b65add6d1f103c933b36f90f2e547d99dfd67f34476358`.

## Décimo sétimo checkpoint — reconciliação AC1–12/T01–20 (21/10/2026)

O checkpoint atual reexecutou serialmente lint, typecheck, **398/398 testes** e
build, todos PASS, e vinculou por hash as provas históricas aos seus freezes.
Ele não combina releases distintos como uma suíte única. A matriz resultou em
**9 ACs PASS_LOCAL e 3 PARTIAL**; ameaças: **9 PASS_LOCAL, 1
PASS_LOCAL_BOUNDED, 9 PARTIAL e 1 OPEN_UPSTREAM**.

O scan T16 atual cobre 202 fontes selecionadas, quatro arquivos locais de
ambiente e os builds client/server/browser. O detector sintético passou 9 casos
positivos e um negativo; três sinais de fonte foram triados como fixtures de
teste e os builds tiveram zero achado. T16 permanece `PARTIAL`: o pacote está
inteiramente untracked no repositório, portanto não existe diff Git significativo,
e o scanner por padrões tem limites documentados.

Revisão QA inicial do checkpoint foi `NEEDS_WORK` e suas correções foram
aplicadas: somas ajustadas, AC9 rebaixado a parcial, T16 reclassificado, migrations
aditivas nomeadas e manifesto ampliado com 33/33 v1, inventário H5 96, controle
same-owner e diagnóstico WebKit. A revalidação final ficou
`APPROVED_DOCUMENTARY_ONLY`; não houve nova execução de navegador.

SAAS-01 continua **In Progress / NEEDS_WORK**. AC10/H5-WebKit, AC11/T10,
T15 upstream, edge publicado, staging e iPhone físico permanecem abertos.
Consolidação: `qa/saas-01-ac-threat-reconciliation/results.json` e
`qa/saas-01-ac-threat-reconciliation/SAAS-01-AC-THREAT-EVIDENCE-RECONCILIATION.md`.

## Décimo oitavo checkpoint — Worker sink attempt 2 (22/10/2026)

A tentativa 2 do checkpoint AC11/T10 foi executada uma única vez e consumiu a
autorização. O resultado foi **RED**, exit `1`, estágio `RUNTIME`, com o código
sanitizado `SINK_CHECKPOINT_FAILED`. `checkpointExecuted=true` e
`automaticRerunAllowed=false`.

Hashes completos da evidência preservada:

- `.attempt-2.lock`:
  `6c32476006b82d4978b48bd4b5c9ef594682c9c3817fb6fc975c752eee936878`;
- `attempt-2/failure.json`:
  `b7bc63b4b889722541faeecd317da84746457dfac7238569404d857134a546fc`;
- `attempt-2/run.stdout` vazio:
  `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`;
- `attempt-2/run.stderr`:
  `56347f363a0abc13b63d76f646d7fefb435c43c6b5964f129e6d9fcdeaf4d21b`.

Não existem `runtime-result.json`, `runtime-failure.json`,
`evidence-manifest.json` ou `results.json` na tentativa 2. O cleanup externo
registrou `processGroupStopped=true`, `runnerTempRootRemoved=true` e a ausência
posterior do root temporário. O cleanup interno permanece `UNKNOWN`.

A causa raiz é `UNCONFIRMED`. A proximidade da duração observada ao limite pai
de 45 segundos sustenta uma **hipótese forte de deadline**, sem confirmar o
oráculo interno, o instante da terminação ou um defeito do produto. AC11 e T10
permanecem `false`; SAAS-01 continua **In Progress / NEEDS_WORK**. Registro:
[POST-RUN-ATTEMPT-2.md](../../outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/POST-RUN-ATTEMPT-2.md)
e [post-run-attempt-2.json](../../outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/post-run-attempt-2.json).

## Décimo nono checkpoint — Worker sink attempt 3 (23/10/2026)

- [x] Executar uma única vez o comando explicitamente autorizado pelo owner;
  shell exit `1`, **RED / RED_COMMITTED**, zero retry.
- [x] Preservar `.attempt-3.lock` e os sete artefatos originais; receipt válido
  para terminal SHA-256
  `39baa6cd833268113dec3b8ef29c351e8043d81144cf611926684de4213a8d50`.
- [x] Registrar QA independente **APPROVED_RED_RECONCILIATION**, SHA-256
  `0f23f9b7b09b846bfd60a1f134e592bb7a4a77693e2ae21dbf30b67037d784fa`,
  sem promover esse parecer a aceite do runner, Worker, story ou release.
- [x] Atualizar reconciliação, observabilidade, tracker, checklist e File List.
- [ ] Fechar AC11/T10: ambos **OPEN_NEEDS_WORK**, sem aceite.

Terminal: `lastStage=EGRESS_CANARY`, `seq=15`,
`primaryFailure=WORKLOAD_TIMEOUT`, `cleanupFailure=CHECKPOINT_CLEANUP_FAILED`.
Cleanup interno `UNKNOWN`; externo registrado pelo runner como
`processGroupStopped=true`, `runnerTempRootRemoved=true`. A falha registrada
permanece mesmo com esses checks finais; os artefatos não retêm PID/caminho
para reconstruir independentemente a verificação externa.

O journal tem **15/38 transições**, SINK-01 concluído e `EGRESS_CANARY ENTER`
em 1129 ms; `SINK-02..09` não foram alcançados. Não há `WATCHDOG` registrado,
PASS receipt, `results.json`, `evidence-manifest.json` ou `candidate-runtime.json`.
1129 ms é o último progresso, não a duração nem o instante de timeout/terminação.

O QA confirmou defeito de observabilidade do runner: os defaults
`timedOut:false`, `exit:null` e `signal:null` **não provam ausência de timeout,
de exit ou de sinal** após falha do supervisor. A causa raiz do stall e um
defeito funcional do produto continuam **UNCONFIRMED**. O preflight histórico
`PREPARED_NOT_EXECUTED` permanece inalterado como snapshot de preparação,
supersedido pelo lock+RED para o estado de execução.

**SAAS-01 In Progress / NEEDS_WORK**; zero retry, sem autorização de nova
tentativa. Atualização documental: nenhum teste, lint, typecheck, build,
Worker ou runtime foi executado; nenhum código foi alterado. Registros:
[POST-RUN-ATTEMPT-3.md](../../outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/POST-RUN-ATTEMPT-3.md),
[post-run-attempt-3.json](../../outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/post-run-attempt-3.json)
e [QA independente](../../outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-3-independent-qa.json).

## Vigésimo checkpoint — Worker sink attempt 4 (25/10/2026)

- [x] Selar os 12 source inputs e três reviews exatos após autorização explícita.
- [x] Executar exatamente uma vez o comando autorizado; shell exit `1`,
  **RED / RED_COMMITTED**, zero retry.
- [x] Preservar seal, `.attempt-4.lock` e os 13 artefatos da tentativa.
- [x] Obter QA independente `APPROVED / RED_RECONCILIATION_ONLY`, SHA-256
  `59843b06b750029a94dd08b6f93961b4ee811ce3933cfacd89ca4350e5a07afa`.
- [x] Obter diagnóstico arquitetural estático do BOOT_DB e registrar
  `ARCH-A4-BOOT-01` sem atribuir causalidade falsa.
- [x] Atualizar Change Log, Dev Agent Record, File List, observabilidade e tracker.
- [ ] Corrigir o entrypoint e melhorar o diagnóstico em identidade nova,
  test-first; isso não autoriza uma tentativa 5.
- [ ] Fechar AC11/T10: ambos **OPEN_NEEDS_WORK**, sem aceite.

O runtime completou preflight, cópia, configuração e construção do Miniflare,
entrou em `BOOT_DB` e saiu `1` com código sanitizado `ASSERTION`. Não houve
timeout, signal ou interrupção registrados. `ASSERTION` não identifica a causa;
os artefatos não distinguem `getWorker` de `getD1Database`. O owner observou
parada natural do grupo e o cleanup externo removeu o root temporário, sem
provar `fixture.close()`/`runtime.dispose()`.

Os dois receipts RED referenciam o terminal SHA-256
`45cb68c3cf13d6780fa162470c02c512f4677d72718ec94c9a10614f8854005d`.
Não existem PASS receipt, resultado, manifesto, candidate runtime de sucesso ou
oráculo SINK concluído. Arquitetura confirmou que o primeiro módulo — o helper
privado — foi selecionado como entrypoint; essa correção estática é obrigatória,
mas a causa raiz deste RED permanece **UNCONFIRMED**.

**SAAS-01 In Progress / NEEDS_WORK**; tentativa 4 consumida,
`automaticRerunAllowed=false`, sem autorização de nova execução. Registros:
[POST-RUN-ATTEMPT-4.md](../../outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/POST-RUN-ATTEMPT-4.md),
[post-run-attempt-4.json](../../outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/post-run-attempt-4.json),
[QA independente](../../outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/attempt-4-independent-qa.json) e
[Arquitetura](../../outputs/financas-pessoais/qa/saas-01-worker-sink-checkpoint/ATTEMPT-4-BOOT-DB-ARCHITECTURE-REVIEW.md).

## Vigésimo primeiro checkpoint — base test-first attempt 5 (25/10/2026)

- [x] Preservar integralmente a tentativa 4 consumida e criar identidade v5
  separada, sem seal, lock ou execução.
- [x] Reproduzir test-first o módulo ausente e implementar composição com
  `qa-sink-entry.mjs` primeiro/helper segundo.
- [x] Modelar `BOOT_READY → BOOT_GET_WORKER → BOOT_GET_D1`, falha primária
  sanitizada e cleanup `unknown/attempted/succeeded/failed` sem falso sucesso.
- [x] Executor: 19/19, ESLint focal e typecheck PASS, zero retry.
- [x] QA independente: 19/19, ESLint/typecheck PASS e
  `APPROVED_STATIC_BOOTSTRAP_PREPARATION`.
- [x] Gates globais: lint PASS e **483/483 npm PASS**, zero
  fail/cancel/skip/todo; contenção pré-start do lock registrada sem ocultação.
- [ ] Integrar contrato à fixture/runtime/readers v5 e validar manifest do
  conversor instalado, sem iniciar Miniflare.
- [ ] Fechar ledger de caps/reservas, runner, source freeze e reviews finais.
- [ ] Criar seal/lock ou executar attempt5: **não autorizado**.

Este marco é **PREPARED_PARTIAL_NOT_EXECUTABLE**. Os testes são sintéticos e
não provam Worker, D1, migration, egress, redaction nem os nove oráculos. Não
houve build porque nenhum produto/`dist` mudou e a preparação ainda não compõe
um harness executável. `executionAuthorized=false`; AC11/T10 continuam
**OPEN_NEEDS_WORK** e SAAS-01 **In Progress / NEEDS_WORK**.

Hashes: contrato `0d32c8f…b31e7`, teste `58325b4d…ed8d`, preparação
`e0bbc9de…5687`, QA `d61a07d0…d3ad`, gates globais `979dd5c5…4a5a`.

## Vigésimo segundo checkpoint — integração pura attempt 5 (25/10/2026)

- [x] Aprovar arquitetura somente estática, separando import/conversor real e
  runtime por seus efeitos de ambiente/filesystem.
- [x] Criar builder único, wrapper/helper, boundary v5, validator de manifest
  injetado, protocolo/readers, ledger/reservas, ACK, cleanup e predicates.
- [x] Preservar QA inicial `NEEDS_WORK` com três HIGH encontrados apesar de
  35/35 testes verdes.
- [x] Reproduzir H1/H2/H3 em 21/29 RED, corrigir somente fonte e obter 29/29
  PASS, ESLint focal e typecheck PASS sem reduzir assertions.
- [x] Obter revalidação independente
  `APPROVED_STATIC_REMEDIATION_H1_H2_H3`, SHA-256
  `b92e45e60eb0e727ffce17e4da079ccfdfde6d8e5e2be475fd854b5d46d1f564`.
- [ ] Executar gate real do conversor após revisão de confinamento: pendente e
  não autorizado neste checkpoint.
- [ ] Implementar/revisar fixture, runtime, runner, freeze e reviews finais.
- [ ] Criar seal/lock ou executar attempt5: **não autorizado**.

Estado: **PREPARED_PARTIAL_NOT_EXECUTABLE**. Nenhum Worker, Miniflare, D1,
build, seal, lock ou diretório de execução foi criado. A aprovação cobre apenas
os contratos puros e a remediação dos três achados. AC11/T10 continuam
**OPEN_NEEDS_WORK**; SAAS-01 permanece **In Progress / NEEDS_WORK**.

## Vigésimo terceiro checkpoint — fiação estática attempt 5 (25/10/2026)

- [x] Criar checker, fixture e bridge de runtime sem importar/executar o
  conversor real, Miniflare ou workerd.
- [x] Substituir autorização ambiente do filho por capacidade one-shot herdada
  e validar identidade canônica do root temporário.
- [x] Exigir três variantes exatas e fechar cleanup/lifecycle negativo em todas
  as falhas anteriores ao boot e nos cutoffs sincronizados.
- [x] Preservar os dois pareceres históricos `NEEDS_WORK`, sem apagar findings.
- [x] Obter QA independente `APPROVED_STATIC_WIRING_FINAL`, com **63/63** testes
  focais, ESLint e typecheck PASS.
- [x] Executar gates globais: lint/typecheck e **559/559** testes PASS; registrar
  explicitamente a repetição causada por saída anterior truncada.
- [ ] Implementar/revisar runner e owner, baseline e preflight.
- [ ] Executar o gate do conversor real somente sob confinamento revisado.
- [ ] Fechar source freeze e reviews finais antes de qualquer seal.
- [ ] Criar seal/lock ou executar attempt5: **não autorizado**.

Estado: **PREPARED_PARTIAL_NOT_EXECUTABLE**. Os artefatos executáveis e de
autorização da tentativa 5 permanecem ausentes; `executionAuthorized=false`.
AC11/T10 continuam **OPEN_NEEDS_WORK** e SAAS-01 permanece
**In Progress / NEEDS_WORK**.

## Vigésimo sexto checkpoint — integração estática da preflight (25/10/2026)

- [x] Integrar ramo exato `--preflight-confinement` sem execução implícita.
- [x] Bloquear antes do import sem contexto/receipt fechados.
- [x] Remover loader/module/factory/plan injetáveis; usar adapter real literal.
- [x] Preservar dois pareceres `NEEDS_WORK` e reproduzir os contraexemplos.
- [x] Obter `APPROVED_STATIC_PREFLIGHT_INTEGRATION_FINAL`, SHA-256
  `aada545bf1daad722713fa766dcd7e7d083f5f1ffe1c7154849d6f1f958d87ce`.
- [x] Passar focal **60/60**, lint/typecheck e global **604/604**.
- [ ] Autorizar a preflight real do Seatbelt: pendente.
- [ ] Autorizar o conversor somente após proof PASS: pendente.
- [ ] Criar baseline/freeze/reviews finais/seal/lock: pendente.

Estado: **PREPARED_PARTIAL_NOT_EXECUTABLE**. Todas as autorizações permanecem
`false`; AC11/T10 continuam **OPEN_NEEDS_WORK**.

## Vigésimo sétimo checkpoint — helper estático da preflight (25/10/2026)

- [x] Definir arquitetura do helper, authority externa, proof e cleanup.
- [x] Criar helper import-inert com 13 probes e zero host ops.
- [x] Criar validator de authority data-only, sem builder/signature.
- [x] Preservar `NEEDS_WORK` e fechar wire permissivo test-first.
- [x] Obter `APPROVED_STATIC_PREFLIGHT_HELPER_REMEDIATION`, SHA-256
  `49a24ada737ccd2d56dda226ef1d7a89311b894a5325b38d8c57fa77e0018e95`.
- [x] Passar focal **11/11**, lint/typecheck e global **615/615**.
- [ ] Implementar parent runner e host ops estáticos: pendente.
- [ ] Materializar authority/receipt/proof ou executar preflight: não autorizado.

Estado: **PREPARED_PARTIAL_NOT_EXECUTABLE**. `converterPreflightAuthorized`,
`converterGateAuthorized` e `executionAuthorized` permanecem `false`.

## Vigésimo oitavo checkpoint — parent runner estático da preflight (25/10/2026)

- [x] Criar parent runner import-inert, sem defaults ou host ops reais.
- [x] Separar authority/trust anchor e validar o wire completo pelo validator do
  helper antes de derivar qualquer proof.
- [x] Preservar o parecer `NEEDS_WORK` que reproduziu replay/race `PASS/PASS` e
  cleanup antes de quiescência.
- [x] Fechar latch one-shot no escopo da factory antes do primeiro `await`, sem
  retry após erro, BLOCKED ou PASS e com no máximo um spawn.
- [x] Exigir processo, grupo, streams, fd3 e callbacks fechados, além de
  `quiescent=true`, antes de cleanup.
- [x] Obter `APPROVED_STATIC_PREFLIGHT_RUNNER_REMEDIATION`, SHA-256
  `1774e73b9333b6a6545030f979b5790573414cde8f8cec3a3f4f0ca0707fa000`.
- [x] Passar focal runner+helper **25/25**, lint/typecheck e global **629/629**.
- [ ] Implementar e revisar contratos estáticos de host ops: pendente.
- [ ] Materializar authority/receipt/proof ou executar preflight: não autorizado.

Estado: **PREPARED_PARTIAL_NOT_EXECUTABLE**. Não há host ops, authority real,
proof, baseline, preflight, seal, lock ou `attempt-5/`. As três autorizações
permanecem `false`; AC11/T10 continuam **OPEN_NEEDS_WORK**.

## Vigésimo nono checkpoint — Gate A dos contratos estáticos de host ops (25/10/2026)

- [x] Aprovar arquitetura somente para contratos import-inert e fakes sintéticos.
- [x] Criar os contratos de seam de authority, parent ops e child ops sem
  imports operacionais, defaults reais ou main.
- [x] Preservar o parecer `NEEDS_WORK` que encontrou authority bytes
  desvinculados da projeção e verifier/trust root autocertificados.
- [x] Fechar a seam em `AUTHENTICITY_SEAM_ABSENT`, `runInput=null` e zero ports
  enquanto parser canônico e pinning/verifier externos reais estiverem ausentes.
- [x] Manter parent/child como contratos sintéticos: receipt/lifecycle/cleanup e
  treze operações específicas, sem API genérica.
- [x] Obter `APPROVED_STATIC_HOST_OPS_GATE_A_REMEDIATION`, SHA-256
  `b28bb6f71e0a97f0b6c89a3b098d62224f2e4a0826184e44102306a461521e2f`.
- [x] Passar focal/regressões **44/44**, lint/typecheck e global **648/648**.
- [ ] Projetar e revisar Gate B de capabilities Darwin reais, desconectadas:
  pendente e não autorizado neste checkpoint.
- [ ] Criar wiring, authority, receipt, proof ou executar preflight: não autorizado.

Estado: **PREPARED_PARTIAL_NOT_EXECUTABLE**. Gate A verde não comprova host ops
nem autoriza Gate B. `converterPreflightAuthorized`, `converterGateAuthorized`
e `executionAuthorized` permanecem `false`; AC11/T10 seguem **OPEN_NEEDS_WORK**.

## Trigésimo checkpoint — Gate B parcial desconectado (25/10/2026)

- [x] Arquitetar Gate B e separar o subset implementável das decisões D-B1/B2/B3.
- [x] Criar parser canônico e cores desconectados de recursos/profile, spawn,
  supervisão e child capabilities, exclusivamente por syscall doubles.
- [x] Preservar `NEEDS_WORK` para policy root-dependent, timeline impossível,
  transporte não provado e sequência child recuperável/bypass sem closure.
- [x] Separar policy/instance digests, validar causalidade/transporte e selar
  irreversivelmente order/replay com closure type+identity.
- [x] Obter `APPROVED_PARTIAL_DISCONNECTED_DARWIN_CAPABILITIES_REMEDIATION`,
  SHA-256 `6fd260c00660cbfb0c3fc6051b7415b0a7dd07467e8172b87e113f3f49729693`.
- [x] Passar focal/regressões **63/63**, lint/typecheck e global **667/667**.
- [x] D-B1 — Ed25519 detached/domain-separated; chave privada offline.
- [x] D-B2 — trust root público root-owned/read-only fora do repositório.
- [x] D-B3 — helper nativo mínimo, auditado, assinado e descriptor-relative.
- [ ] Completar Gate B, criar wiring ou executar smoke/preflight: não autorizado.

Estado: **GATE_B_DISCONNECTED_NOT_EXECUTABLE**. Existem contratos desconectados
para verifier/trust root, file identity e receipt/cleanup, além de fonte nativa
parcial somente estática; isso não constitui capability operacional. Gate C e
os gates D–F permanecem NO-GO; todas as autorizações operacionais são `false` e
AC11/T10 seguem **OPEN_NEEDS_WORK**.

## Vigésimo quarto checkpoint — owner/runner estático attempt 5 (25/10/2026)

- [x] Aprovar arquitetura somente para implementação test-first estática.
- [x] Criar runner inerte com `main=PREPARATION_ONLY` e adapters sem defaults
  reais; nenhuma importação de fixture/runtime/checker/conversor.
- [x] Preservar três pareceres `NEEDS_WORK` e reproduzir seus contraexemplos.
- [x] Fechar forged PASS, fd3/root, fd4/ACK/ledger, lifecycle/streams, freeze,
  deadlines, lock exato e finalização causal.
- [x] Obter QA independente `APPROVED_STATIC_RUNNER_R3`, SHA-256
  `f5488c35ef3089868d492e54c479688291d2474248b81eaf2adaeb21abf29938`.
- [x] Passar focal **17/17**, lint/typecheck e gates globais **576/576**.
- [ ] Autorizar e executar separadamente o gate real do conversor: pendente.
- [ ] Gerar baseline/preflight vinculados ao relatório do conversor.
- [ ] Fechar source freeze e reviews finais não autorizantes.
- [ ] Criar seal/lock ou executar attempt5: **não autorizado**.

Estado: **PREPARED_PARTIAL_NOT_EXECUTABLE**. O runner é contrato estático, não
preparação executável. `executionAuthorized=false`; AC11/T10 continuam
**OPEN_NEEDS_WORK** e SAAS-01 permanece **In Progress / NEEDS_WORK**.

## Vigésimo quinto checkpoint — confinamento estático do conversor (25/10/2026)

- [x] Aprovar arquitetura somente para adapter test-first/import-inert.
- [x] Criar plano fechado de executable/argv/env/cwd/fds/profile/root/lifecycle
  sem consultar o host ou chamar sandbox/conversor.
- [x] Preservar quatro pareceres `NEEDS_WORK` e reproduzir seus contraexemplos.
- [x] Remover autoatestação do trust anchor; nenhuma API atual retorna
  `runnable`, `verified` ou `executionEligible=true`.
- [x] Obter QA `APPROVED_STATIC_CONFINEMENT_R4`, SHA-256
  `d7784a90de5b82b5544b3525f48bad1f80d5d3a37321976be48f88cf6a585ab3`.
- [x] Passar focal **22/22**, lint/typecheck e global **598/598**.
- [ ] Autorizar separadamente a preflight real do Seatbelt: pendente.
- [ ] Autorizar o gate real do conversor somente após proof PASS: pendente.
- [ ] Gerar baseline/preflight/freeze/reviews finais: pendente.
- [ ] Criar seal/lock ou executar attempt5: **não autorizado**.

Estado: **PREPARED_PARTIAL_NOT_EXECUTABLE**. As três autorizações
(`converterPreflight`, `converterGate`, `execution`) permanecem `false`.
AC11/T10 continuam **OPEN_NEEDS_WORK** e SAAS-01 permanece
**In Progress / NEEDS_WORK**.

- `outputs/financas-pessoais/docs/PRD-SAAS.md`
- `outputs/financas-pessoais/docs/SAAS-ARCHITECTURE.md`
- `outputs/financas-pessoais/docs/SAAS-DOCUMENTATION-READINESS.md`
- `outputs/financas-pessoais/docs/ADR-011-IDENTITY-SESSIONS.md`
- `outputs/financas-pessoais/docs/SAAS-01-DATA-MIGRATION.md`
- `outputs/financas-pessoais/docs/SAAS-01-API-CONTRACT.md`
- `outputs/financas-pessoais/docs/SAAS-THREAT-MODEL.md`
- `outputs/financas-pessoais/docs/WEB-MOBILE-STRATEGY.md`
- `docs/stories/FIN-PESSOAL-1.story.md`
- `docs/stories/FIN-PESSOAL-2.story.md`
- `docs/stories/FIN-PESSOAL-3.story.md`
- `docs/stories/FIN-PESSOAL-4.story.md`

## Trigésimo primeiro checkpoint — D-B1/D-B2/D-B3 autorizadas somente no recorte desconectado (30/10/2026)

- [x] Registrar as três decisões do owner e explicitar que não autorizam ação operacional.
- [x] Aprovar arquitetura desconectada antes do código.
- [x] Implementar Ed25519 public-only, trust root literal indisponível por default,
  identidade descriptor-relative, receipt one-shot e cleanup fail-closed.
- [x] Adicionar fonte C/header mínima e analisá-la apenas estaticamente, sem compilar.
- [x] Obter QA independente
  `APPROVED_AUTHORIZED_DISCONNECTED_GATE_B_IMPLEMENTATION`, SHA-256
  `b8d512804945730bf113a7ed0d69147f940c5f85894e58e1a503f32d55621ccf`.
- [x] Passar focal/regressões **107/107**, lint, typecheck, global **694/694** e build.
- [ ] Instalar trust root/antirollback ou gerar chaves: não autorizado.
- [ ] Compilar, assinar ou executar helper: não autorizado.
- [ ] Demonstrar writer exclusion e FD inventory completo do processo Node: pendente.
- [ ] Criar wiring, smoke, Seatbelt/preflight, conversor, seal/lock ou executar
  attempt 5: não autorizado.

Evidência global: `attempt-5-gate-b-authorized-disconnected-global-gates.json`,
SHA-256 `29672bd0e7c7372a3776ef4fe2ae43376205726b5f8e13cc0944c4a6bfb13e9f`.
Estado: **GATE_B_DISCONNECTED_NOT_EXECUTABLE**; SAAS-01 permanece **In Progress /
NEEDS_WORK**, AC11/T10 continuam **OPEN_NEEDS_WORK** e todas as 13 autorizações
operacionais permanecem `false`.

## Trigésimo segundo checkpoint — Gate C documentado e próximo gate B-build delimitado (31/10/2026)

- [x] Auditar a prontidão atual sem importar ou executar módulos operacionais.
- [x] Registrar `NEEDS_WORK / NO-GO` e conferir os vínculos históricos do Gate B.
- [x] Identificar que `attempt5-preflight-darwin-spawn.mjs` contém método com
  efeito real latente, apesar do caráter import-inert da factory.
- [x] Excluir do futuro grafo C o adapter legado do checker e seu cleanup
  `recursive:true, force:true`.
- [x] Desenhar topologia C futura, precondições, ownership, testes adversariais
  e separação de autorizações C/D/E/F.
- [x] Obter QA independente
  `APPROVED_DOCUMENTARY_DESIGN_ONLY_NO_IMPLEMENTATION_AUTHORITY`, SHA-256
  `30cfcef485a0f2807295b519050c840b4fbc408fe22c3244882348249309e7a8`.
- [x] Preparar pacote owner-only que recomenda apenas priorizar o plano literal
  de B-build isolado, com retorno ao owner por hash antes da toolchain.
- [x] Autorizar somente a preparação documental do plano literal B-build; owner
  escolheu a opção textual 1 vinculada ao pacote `5acbcec9…20b` em 31/10/2026.
- [ ] Executar compilador, helper, smoke, instalação, signing, keygen, trust root,
  Seatbelt/preflight, conversor, seal/lock ou attempt 5: **não autorizado**.

Evidências deste checkpoint:

- `ATTEMPT-5-GATE-C-WIRING-READINESS-AUDIT.md`, SHA-256
  `b39830fc62c3e2dc18145b5af86623540cdf0bfeef67c8519bb00d1fd5c47fca`;
- `ATTEMPT-5-GATE-C-WIRING-ARCHITECTURE.md`, SHA-256
  `25b85c5a408e4d31c7107a3db2fabb1d0e956b685e01d4687da6a617df880f8d`;
- `attempt-5-gate-c-wiring-architecture-qa-review.json`, SHA-256
  `30cfcef485a0f2807295b519050c840b4fbc408fe22c3244882348249309e7a8`;
- `ATTEMPT-5-GATE-B-C-NEXT-AUTHORIZATION-PACKET.md`, SHA-256
  `5acbcec94c53de6c31d8861e602a29e58934ad51993fc1baa4be999e59c1620b`;
- `attempt-5-gate-b-c-next-authorization-packet-qa-review.json`, SHA-256
  `01f78fdc9a156f80b050958d71f0db1ca4e2b173e9ac5b188ce1259580b78de4`.

Estado: **GATE_C_DESIGN_ONLY / OPERATIONAL_NO_GO**. Gate B permanece
desconectado e incompleto; SAAS-01 permanece **In Progress / NEEDS_WORK**;
AC11/T10 continuam **OPEN_NEEDS_WORK** e todas as autorizações operacionais
permanecem falsas.

Arquivos acrescentados neste checkpoint, relativos a `outputs/financas-pessoais/`:

- `qa/saas-01-worker-sink-checkpoint/attempt5-preflight-darwin-ed25519-core.mjs`
- `qa/saas-01-worker-sink-checkpoint/attempt5-preflight-darwin-trust-root-core.mjs`
- `qa/saas-01-worker-sink-checkpoint/attempt5-preflight-darwin-trust-root.mjs`
- `qa/saas-01-worker-sink-checkpoint/attempt5-preflight-darwin-file-identity.mjs`
- `qa/saas-01-worker-sink-checkpoint/attempt5-preflight-darwin-receipt.mjs`
- `qa/saas-01-worker-sink-checkpoint/attempt5-preflight-darwin-cleanup.mjs`
- `qa/saas-01-worker-sink-checkpoint/native/attempt5-darwin-helper.h`
- `qa/saas-01-worker-sink-checkpoint/native/attempt5-darwin-helper.c`
- `qa/saas-01-worker-sink-checkpoint/native/README.md`
- `tests/saas-worker-sink-attempt5-preflight-darwin-ed25519.test.ts`
- `tests/saas-worker-sink-attempt5-preflight-darwin-trust-root.test.ts`
- `tests/saas-worker-sink-attempt5-preflight-darwin-file-identity.test.ts`
- `tests/saas-worker-sink-attempt5-preflight-darwin-receipt.test.ts`
- `tests/saas-worker-sink-attempt5-preflight-darwin-cleanup.test.ts`
- `tests/saas-worker-sink-attempt5-preflight-darwin-native-source.test.ts`
- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-HUMAN-DECISION-PACKET.md`
- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-AUTHORIZED-DISCONNECTED-ARCHITECTURE.md`
- `qa/saas-01-worker-sink-checkpoint/attempt-5-gate-b-authorized-disconnected-architecture-qa-review.json`
- `qa/saas-01-worker-sink-checkpoint/attempt-5-gate-b-authorized-disconnected-baseline.json`
- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-AUTHORIZED-DISCONNECTED-PREPARATION.md`
- `qa/saas-01-worker-sink-checkpoint/attempt-5-gate-b-authorized-disconnected-implementation-qa-review.json`
- `qa/saas-01-worker-sink-checkpoint/attempt-5-gate-b-authorized-disconnected-global-gates.json`
- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-C-WIRING-READINESS-AUDIT.md`
- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-C-WIRING-ARCHITECTURE.md`
- `qa/saas-01-worker-sink-checkpoint/attempt-5-gate-c-wiring-architecture-qa-review.json`
- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-C-NEXT-AUTHORIZATION-PACKET.md`
- `qa/saas-01-worker-sink-checkpoint/attempt-5-gate-b-c-next-authorization-packet-qa-review.json`

## Trigésimo terceiro checkpoint — remediação estática GC-READINESS-01 e coerência da migração (31/10/2026)

- [x] Remover do wrapper Gate B o import e o caminho real de
  `node:child_process`/`nodeSpawn`.
- [x] Manter `spawnOwnedChild` indisponível, determinístico e fail-closed, sem
  identidades derivadas, autorização ou alegação de processo criado.
- [x] Preservar o core injetável, o modelo literal e as três regressões
  sintéticas anteriores.
- [x] Preparar cinco regressões adversariais adicionais para factory, método,
  inputs hostis, repetição/concorrência e ausência de efeitos.
- [x] Reconciliar a arquitetura com as tabelas aditivas `account_*` realmente
  implementadas.
- [x] Explicitar que 51+ versões legadas são copiadas integralmente e que a
  retenção de 50 só ocorre no próximo save/restore novo aceito.
- [x] Obter QA independente `STATIC_APPROVED / NO BEHAVIORAL PASS`, SHA-256
  `2fa3455729f9dce0c2a6bcfc304665183d26fd254d0f3bacd20e2f0bb80e999e`.
- [ ] Executar os testes novos, lint, typecheck ou build: não autorizado neste
  checkpoint; os **694/694** históricos não cobrem os bytes atuais.
- [ ] Fechar GC-READINESS-02 no plano operacional, Gate B, Gate C, AC11/T10 ou
  SAAS-01: pendente; a superfície legada foi apenas desativada estaticamente no
  checkpoint seguinte.

Hashes dos bytes revisados:

- `qa/saas-01-worker-sink-checkpoint/attempt5-preflight-darwin-spawn.mjs` —
  `4256396d21d990215becbe93945b09118f51d466f3a91809a497ad7d6fa96e01`;
- `tests/saas-worker-sink-attempt5-preflight-darwin-spawn.test.ts` —
  `8e3d79edc305ddc754a0d8ad98934fec8b72395d3bebce2f6f880e8d42ee57e0`;
- `docs/SAAS-ARCHITECTURE.md` —
  `c6ac0e7478ff485aa74570ef342060f5b528fe07dcee27b588dece71d8ccb7b8`;
- `docs/SAAS-01-DATA-MIGRATION.md` —
  `f6a246cf50b8441262da13c1ee652c1b13a9aae6a86f0eeb38f0a77dfd4a4271`;
- `qa/ATTEMPT-5-GC-READINESS-01-AND-MIGRATION-DOCS-STATIC-QA-REVIEW-2026-10-31.md` —
  `2fa3455729f9dce0c2a6bcfc304665183d26fd254d0f3bacd20e2f0bb80e999e`.

Estado: **STATIC_REMEDIATION_APPROVED / NO BEHAVIORAL PASS**. A correção
elimina o efeito real latente, mas não demonstra capability. Gate B permanece
desconectado e incompleto; Gate C permanece design-only; SAAS-01 continua
**In Progress / NEEDS_WORK**, AC11/T10 seguem **OPEN_NEEDS_WORK** e todas as
autorizações operacionais permanecem falsas.

## Trigésimo quarto checkpoint — remediação estática GC-READINESS-02 (31/10/2026)

- [x] Substituir `createOwnedProcessAdapter` por rejeição async constante
  `SINK_MANIFEST_ISOLATION_UNVERIFIED`, sem argumentos ou leitura do host.
- [x] Remover integralmente o corpo operacional legado, incluindo temporário,
  spawn, sinais, timers, listeners e cleanup recursivo.
- [x] Remover o dispatch `--run-authorized-conversion` antes de qualquer acesso
  a `adapters` e eliminar o import `fileURLToPath` sem uso.
- [x] Preservar `runManifestGate`, handshake, preflight e contratos sintéticos
  fora das três regiões alteradas.
- [x] Preparar dez regressões source-only para inputs hostis, getters,
  callbacks, proxies, `this`, repetição/concorrência, dispatch e forma textual.
- [x] Obter Architect `APPROVED_STATIC / NO BEHAVIORAL PASS`, SHA-256
  `38e5437e0de4532e3d931da29c541fc43c1bc2b965da6ecb135458a09cfd3cf0`.
- [x] Obter QA `STATIC_APPROVED / NO BEHAVIORAL PASS`, SHA-256
  `20e59300c2099bde9a2085b8d50c0a5c8a9d18eb9cb0f92c1725db9578f50635`.
- [ ] Executar teste, import, lint, typecheck ou build: não autorizado neste
  checkpoint; nenhuma evidência histórica cobre os bytes atuais.

Hashes finais:

- `qa/saas-01-worker-sink-checkpoint/check-attempt-5-manifest.mjs` —
  `0a4bc4095084a0ca0433cefe91b2d89cc99ec30700b1998512683ff1a4aad5a6`;
- `tests/saas-worker-sink-attempt5-legacy-adapter-disabled.test.ts` —
  `5902284d1f48cc3d0be7e82ab3a462ae7288c2fe92e96f63152eae7e4bc3df10`;
- `qa/ATTEMPT-5-GC-READINESS-02-ARCHITECTURE-STATIC-REVIEW-2026-10-31.md` —
  `38e5437e0de4532e3d931da29c541fc43c1bc2b965da6ecb135458a09cfd3cf0`;
- `qa/ATTEMPT-5-GC-READINESS-02-FINAL-QA-REVIEW-2026-10-31.md` —
  `20e59300c2099bde9a2085b8d50c0a5c8a9d18eb9cb0f92c1725db9578f50635`.

IDS: `ADAPT` do checker existente e `CREATE` da regressão dedicada. O checker
completo continua contendo main/argv e outros caminhos operacionais; portanto,
não é import-inert nem passa a integrar o grafo C. Estado:
**STATIC_REMEDIATION_APPROVED / NO BEHAVIORAL PASS**. Gate B/C/D/E/F,
GC-READINESS operacional, AC11/T10 e SAAS-01 continuam abertos.

## Trigésimo quinto checkpoint — boundary estático de file identity (31/10/2026)

- [x] Fixar `runInput:null` depois dos facts no construtor de resultados.
- [x] Preservar as 13 flags operacionais como `false`, mesmo sob facts hostis.
- [x] Exigir `read.complete === true` literal na revalidação de identidade.
- [x] Preparar seis regressões-fonte, incluindo 20 valores inválidos para
  `complete` e cinco tentativas de sobrescrever `runInput`/flags.
- [x] Preservar caminho nominal, facts legítimos, identidade uint64, drift,
  short read, bytes hostis, fechamento individual dos handles, latch one-shot e
  wrapper indisponível.
- [x] Obter Architect `APPROVED_STATIC / NO BEHAVIORAL PASS`, SHA-256
  `d839ae9af4a236697289a25f3399123e189400d9b1ee1e30846e3ccdef239ace`.
- [x] Obter QA `STATIC_APPROVED / NO BEHAVIORAL PASS`, SHA-256
  `5e5a676115089c53dd4dd41c3580ddcbc17f2e7acae6771d9076aaabc29ad0fd`.
- [ ] Executar regressões, lint, typecheck ou build: não autorizado; nenhum
  resultado histórico cobre estes bytes.

Hashes finais:

- `qa/saas-01-worker-sink-checkpoint/attempt5-preflight-darwin-file-identity.mjs`
  — `8ac58656836ec0d1d8a321d77d280db9010a8d27c289f781e20ff515dee5d48e`;
- `tests/saas-worker-sink-attempt5-preflight-darwin-file-identity.test.ts` —
  `36bc020acf7d6a5fbddd384fa8d6497e032659a083208d8c37d88e9d3a2af139`;
- `qa/ATTEMPT-5-FILE-IDENTITY-BOUNDARY-ARCHITECTURE-REVIEW-2026-10-31.md`
  — `d839ae9af4a236697289a25f3399123e189400d9b1ee1e30846e3ccdef239ace`;
- `qa/ATTEMPT-5-FILE-IDENTITY-BOUNDARY-FINAL-QA-REVIEW-2026-10-31.md` —
  `5e5a676115089c53dd4dd41c3580ddcbc17f2e7acae6771d9076aaabc29ad0fd`.

IDS: `ADAPT` do core e do harness existentes. Esta remediação reduz
permissividade no modelo sintético; não demonstra I/O, identidade externa ou
capability. Estado: **STATIC_REMEDIATION_APPROVED / NO BEHAVIORAL PASS**.
GC-03–11, Gate B/C/D/E/F, AC11/T10 e SAAS-01 continuam abertos.

## Trigésimo sexto checkpoint — plano literal B-build e gate B0a (31/10/2026)

- [x] Registrar a opção textual 1 do owner, vinculada ao pacote SHA-256
  `5acbcec94c53de6c31d8861e602a29e58934ad51993fc1baa4be999e59c1620b`.
- [x] Preparar plano documental que separa B0a discovery, B0b pinning por bytes,
  B1 compile/analyze/archive e B2 inspeção estática.
- [x] Fixar source allowlist, outputs inertes, budgets, zero retry, evidência,
  retenção, abort conditions e checklist ABI/memória.
- [x] Preservar toolchain, SDK e deployment target desconhecidos como blockers,
  sem inventar paths, versões ou compatibilidade.
- [x] Preservar o primeiro QA `NEEDS_WORK`, SHA-256
  `fc396f9aeed8fba71f9cd7b0d012f9e8b94640fcaa8da3ccf2a08a7a9ac0ad53`,
  que encontrou ambiente fechado dependente de orquestrador implícito.
- [x] Remediar 12/12 comandos B0a com `/usr/bin/env -i`, ambiente mínimo literal
  e ausência de wrapper/script implícito.
- [x] Obter QA final do ambiente `APPROVED_FOR_OWNER_B0A_DECISION_ONLY`, zero
  must-fix, SHA-256
  `f1dbb00a06bd6d10b2f1e3bb6c813c17241a4b145129f37e4aa717386d157d5c`.
- [x] Remover o ciclo indireto story↔plan: sete objetos operacionais seguem
  hash-bound; a story é referência normativa viva, e mudança material exige
  re-review. QA R2 final, zero must-fix, SHA-256
  `a34bec7a051e624ecf1d3529534ecde62e86f0059bb287f8912e01d358284f58`.
- [x] Autorizar e executar B0a uma vez, vinculado ao plano SHA-256
  `efac0ef5b27c11b8ce19eaa8a072fe00993e2e976c256dd079d6627a75eba184`:
  12/12 comandos exit 0, zero retry; nenhum hash operacional ou build.
- [ ] Preparar/executar B0b, B1, B2, B-smoke ou qualquer gate posterior: não
  autorizado.

Arquivos acrescentados neste checkpoint, relativos a
`outputs/financas-pessoais/`:

- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-NEXT-OWNER-DECISION-2026-10-31.md`
- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-BUILD-LITERAL-PLAN.md`
- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-BUILD-LITERAL-PLAN-QA-REVIEW-2026-10-31.md`
- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-BUILD-LITERAL-PLAN-FINAL-QA-REVIEW-2026-10-31.md`
- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-BUILD-LITERAL-PLAN-R2-FINAL-QA-REVIEW-2026-10-31.md`

Estado: **B0A_READY_FOR_OWNER_DECISION_ONLY / EXECUTION_NO_GO**. Nenhum
`env`, `uname`, `sw_vers`, `xcode-select`, `xcrun`, `clang`, temporário,
cópia, import, teste, lint, typecheck ou build foi executado. Toolchain/SDK/
target seguem desconhecidos; `nativeCompileAuthorized=false`,
`nativeExecutionAuthorized=false`, `runInput=null`; Gate B/C/D/E/F, AC11/T10
e SAAS-01 continuam abertos.

## Trigésimo sétimo checkpoint — B0a executado e B0b-1a preparado (03/11/2026)

- [x] Registrar decisão B0a do owner, SHA-256
  `d4b64f449f5fc1545f3ec897b39b4c8bb508906b53379d3b7b92a904847e5180`.
- [x] Executar uma vez os 12 comandos B0a, na ordem e sem retry: 12/12 exit 0.
- [x] Observar Darwin arm64, macOS 26.6.2 build 25G83, CLT local, Apple Clang
  21.0.0, SDK macOS 26.5 e paths de `libtool`/`nm`/`otool`.
- [x] Registrar evidência B0a SHA-256
  `16a231a8a1923ac47c8e71fc21891661b2ff9d4945df3a8e9352ebcfe895509d`.
- [x] Obter QA B0a `PASS` somente como input documental para B0b, SHA-256
  `f912a6f7344549b9597c6d9a6a33e57020f481f539eb41b6f6641a53e48bb0ac`.
- [x] Preservar dois pareceres B0b `NEEDS_WORK`: o primeiro encontrou cinco
  findings e o segundo manteve somente a cadeia de symlinks ancestral aberta.
- [x] Separar B0b-1a inventory-only (16 `stat`, zero hashes), B0b-1b hashes
  `NOT_PREPARED` e B0b-2 closure via Clang bloqueado pelos gates anteriores.
- [x] Obter QA R2 `APPROVED_FOR_OWNER_B0B1A_DECISION_ONLY`, zero must-fix,
  SHA-256 `837f0dd31850452e02a8c46d2f9051e0861809122c221d7182eab173969a0238`.
- [x] Autorizar e executar B0b-1a uma vez, vinculado ao plano SHA-256
  `75ad935065ab98db8f73cf3aa8ad07f0dba5ee0a2afe1a56a88ecd42654334a9`:
  16/16 `stat` exit 0, zero retry; nenhum hash ou tool invocada.
- [ ] Preparar/executar B0b-1b, B0b-2, B0c, B1, B2 ou B-smoke: não autorizado.

Arquivos acrescentados neste checkpoint, relativos a
`outputs/financas-pessoais/`:

- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-B0A-OWNER-DECISION-2026-10-31.md`
- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-B0A-DISCOVERY-EVIDENCE-2026-10-31.md`
- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-B0A-DISCOVERY-QA-REVIEW-2026-11-03.md`
- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-B0B-PINNING-LITERAL-PLAN-2026-11-03.md`
- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-B0B-PINNING-PLAN-QA-REVIEW-2026-11-03.md`
- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-B0B-PINNING-PLAN-FINAL-QA-REVIEW-2026-11-03.md`
- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-B0B-PINNING-PLAN-R2-FINAL-QA-REVIEW-2026-11-03.md`

Estado: **B0B1A_READY_FOR_OWNER_DECISION_ONLY / HASH_AND_BUILD_NO_GO**.
Nenhum `stat` B0b, hash de toolchain/SDK, Clang dependency emission,
temporário, cópia, teste, lint, typecheck ou build foi executado. Todas as
flags operacionais permanecem falsas, `runInput=null`; Gate B/C/D/E/F,
AC11/T10 e SAAS-01 continuam abertos.

## Trigésimo oitavo checkpoint — B0b-1a executado e 1b-a preparado (03/11/2026)

- [x] Registrar autorização composta B0b-1a, SHA-256
  `af211f1aaf93d280835c754304ecbe6739cd570878654be02bf824dcab3b2a14`.
- [x] Executar 16/16 BSD `stat` exit 0, em ordem, zero retry e zero hashes.
- [x] Registrar `nm→llvm-nm`, `otool→llvm-otool` e
  `MacOSX.sdk→MacOSX26.5.sdk`, além dos 13 componentes não-symlink.
- [x] Registrar evidência SHA-256
  `a51c5ff33de91aa470c84ff2393ebd93a55f4dc295273e4872940fb8c28bed7b`.
- [x] Obter QA `PASS / B0B1A_PATH_CHAIN_RECORDED`, SHA-256
  `539f18ffcbf2a0945b4496f4d7c018e630774fa7894bfdaa278242304c8acd40`.
- [x] Preservar dois ciclos `NEEDS_WORK` do plano 1b: quatro findings fechados,
  incluindo reobservação de origins, inputs congelados e opções autocontidas.
- [x] Fixar B0b-1b-a em 19 `stat`: três origins + 16 targets/cadeias; zero hash.
- [x] Obter QA R2 `APPROVED_FOR_OWNER_B0B1B_A_DECISION_ONLY`, SHA-256
  `0fa74b14a277e83013610326f95b55b8588b7263cb063d6d5e3a28f5d3b223a8`.
- [ ] Autorizar/executar B0b-1b-a: aguarda owner no plano SHA-256
  `dee3b2d05001872d0741736b33cd8fddb238326b52c5b48f48190627c58d758d`.
- [ ] B0b-1b-b, B0b-2, B0c, B1, B2, B-smoke: não autorizados.

Arquivos acrescentados, relativos a `outputs/financas-pessoais/`:

- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-B0B-1A-OWNER-DECISION-2026-11-03.md`
- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-B0B-1A-PATH-INVENTORY-EVIDENCE-2026-11-03.md`
- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-B0B-1A-PATH-INVENTORY-QA-REVIEW-2026-11-03.md`
- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-B0B-1B-RESOLVED-TARGETS-AND-HASHES-PLAN-2026-11-03.md`
- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-B0B-1B-PLAN-QA-REVIEW-2026-11-03.md`
- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-B0B-1B-PLAN-FINAL-QA-REVIEW-2026-11-03.md`
- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-B0B-1B-PLAN-R2-FINAL-QA-REVIEW-2026-11-03.md`

Estado: **B0B1B_A_READY_FOR_OWNER_DECISION_ONLY / HASH_AND_BUILD_NO_GO**.
Nenhum target tool foi invocado, nenhum hash operacional, Clang, teste ou
build foi executado. Todas as flags permanecem falsas, `runInput=null`;
B0b-1b-b/B0b-2/B0c/B1/B2/B-smoke/C/D/E/F, AC11/T10 e SAAS-01 continuam abertos.

## Trigésimo nono checkpoint — B0b-1b-a executado e revisado (04/11/2026)

- [x] Registrar autorização composta B0b-1b-a no recibo SHA-256
  `e1b89c317ddc0165289684065dcf2d3053f0ed5caef795ed078e3480e72a9180`.
- [x] Executar uma vez, em ordem e sem retry, os 19 BSD `stat` da seção 3.2:
  19/19 exit 0, nenhuma sessão pendente e nenhuma linha omitida.
- [x] Confirmar os três targets literais `nm→llvm-nm`,
  `otool→llvm-otool` e `MacOSX.sdk→MacOSX26.5.sdk`, além de 16 componentes
  com target vazio e tipos exatos.
- [x] Registrar `hashesExecuted=0` na evidência SHA-256
  `9f610b3203408fdc9c0fdfa50e43ecbcfff42efc8c2ce118da7b62bc034bd6d1`.
- [x] Obter QA independente `B0B1B_A_RESOLVED_CHAIN_RECORDED`, SHA-256
  `53e925174ff41e7369666fcc90b4d67e47a791272cab1066c8fba6ed25c53908`.
- [ ] Autorizar/executar B0b-1b-b: requer decisão humana nova e hash-bound;
  os seis `shasum` permanecem não autorizados.
- [ ] B0b-2, B0c, B1, B2, B-smoke, C/D/E/F: permanecem `NO-GO`.

Arquivos acrescentados, relativos a `outputs/financas-pessoais/`:

- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-B0B-1B-A-OWNER-DECISION-2026-11-04.md`
- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-B0B-1B-A-RESOLVED-CHAIN-EVIDENCE-2026-11-04.md`
- `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-B0B-1B-A-RESOLVED-CHAIN-QA-REVIEW-2026-11-04.md`

Estado: **B0B1B_A_RESOLVED_CHAIN_RECORDED / B0B1B_B_NOT_AUTHORIZED**.
O checkpoint prova somente metadados literais observados; não prova bytes,
imutabilidade, proveniência, segurança, compilabilidade, ABI ou runtime. Nenhum
hash operacional, Clang, teste ou build foi executado. Todas as flags seguem
falsas, `runInput=null`; AC11/T10 e SAAS-01 continuam abertos.
