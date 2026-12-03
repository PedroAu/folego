# Story FIN-PESSOAL-4 — Conexões bancárias pessoais no Fôlego hospedado

## Status

Ready for Review

Preparação técnica local aprovada por QA e publicada no mesmo Site privado. AC1–9 preparados/verificados; o AC10 de conexão real não foi concluído. Conexão real depende de conta Meu Pluggy, autorização de cada banco, configuração segura no servidor e evidência real de leitura/importação. Fixtures, configuração completa e publicação isoladamente não atendem ao aceite de conexão real.

## Executor Assignment

```yaml
executor: "@dev"
quality_gate: "@qa"
quality_gate_tools:
  - personal-bank-cli-contract-tests
  - hosted-identity-and-item-allowlist-tests
  - core-import-and-cloud-cas-tests
  - browser-bank-flow-tests
  - npm-quality-gates
  - private-sites-deployment-verification
```

## Story

**Como** Pedro, proprietário do Fôlego,
**quero** conectar minhas contas do Inter, Banco do Brasil, Nubank e bancos que adicionar no futuro,
**para** consultar meus movimentos no app web e no iPhone e organizar gastos, dívidas e metas com dados bancários de leitura.

## Contexto e rastreabilidade

Pedido atual, em 13/10/2026: “Certo! Agora vamos criar a conexão aos bancos.” Uso pessoal, registro conectado e bancos Inter/BB/Nubank foram confirmados pelo usuário nas etapas anteriores. No início da preparação não havia conta de provedor. Durante esta execução o usuário confirmou: “Criei a conta, ainda nao autorizei os bancos”. A autorização de cada banco e a configuração privada permanecem pendentes. A FIN-PESSOAL-1 preparou um adapter Node exclusivamente local; a FIN-PESSOAL-3 acrescentou Worker autenticado, snapshots State v1, D1, CAS, idempotência e histórico. Esta story amplia a versão hospedada com leitura bancária pessoal, preservando esses contratos e o servidor Node local.

Não há epic financeiro específico no PRD geral do PedroHub. Os critérios abaixo derivam do pedido, dos artefatos financeiros e da decisão arquitetural repassada pelo responsável; não são cópia de critérios de um epic inexistente. O AC9 de conexão real da FIN-PESSOAL-1 permanece pendente até evidência correspondente.

| ID | Origem | Requisito ou limite |
|---|---|---|
| USR-01 | Pedido atual e esclarecimentos anteriores | Leitura das contas pessoais Inter, BB, Nubank e bancos futuros. |
| USR-02 | FIN-PESSOAL-1 e PRODUCT-BRIEF | Consentimento bancário oficial, origem, última consulta e importação sem duplicação. |
| CON-01 | FIN-PESSOAL-3 | Mesmo Site privado, identidade server-side, State v1, centavos, CAS, histórico e demo isolada. |
| CON-02 | PRODUCT-BRIEF, limites do produto | Sem execução de pagamentos, crédito, investimentos ou movimentação de dinheiro. |
| TEC-01 | Decisão Architect repassada na missão | Reader pessoal Worker sem filesystem; secrets runtime, identidade proprietária exata e allowlist de items; sem novo schema D1. |
| RES-01 | Documentação oficial Pluggy verificada em 13/10/2026 | Meu Pluggy para uso próprio: até cinco conexões, gratuito, sem uso comercial e sem expiração pelo trial; autorização separada por banco, conexão pelo conector MeuPluggy. |
| RES-02 | Mesma fonte, Steps 2–4 | Items obtidos no Dashboard; GET /v2/items indisponível nesse modo; atualização espelhada a cada 24 horas, sem atualização manual. |

Dependências: domínio e importação existentes, APIs cloud da FIN-PESSOAL-3, binding DB e autenticação Sites; conta Meu Pluggy do titular, acesso ao Dashboard com a mesma conta, items autorizados e secrets privados do runtime. Cobertura dos bancos escolhidos precisa ser confirmada no provedor atual, sem presumir sucesso por nome ou fixture.

## Acceptance Criteria

1. O backend hospedado obtém a identidade autenticada no servidor pelo mecanismo Sites e a compara exatamente a `PLUGGY_OWNER_USER_ID` antes de qualquer leitura bancária ou contato com o provedor. Ausência de identidade é 401; identidade diferente é recusada. Item enviado pelo cliente somente pode ser consultado se estiver na allowlist server-side `PLUGGY_PERSONAL_ITEM_IDS`. Headers/body/metadados State v1 não concedem acesso nem permitem selecionar outro proprietário. *(USR-01, CON-01, TEC-01)*
2. Credenciais `PLUGGY_CLIENT_ID` e `PLUGGY_CLIENT_SECRET`, allowlist `PLUGGY_PERSONAL_ITEM_IDS` e vínculo `PLUGGY_OWNER_USER_ID` são configurados exclusivamente no servidor por secrets runtime. O reader Worker não depende de filesystem nem expõe API key, segredo, CPF, payload bancário bruto ou credenciais em bundle, cache, logs e backups. Configuração ausente ou inválida retorna estado acionável antes de contatar o provedor; usuário autorizado consegue identificar seu código de usuário para configurar o vínculo. Não criar tabelas ou migrations D1 para esta integração. *(TEC-01, CON-01)*
3. O caminho de consentimento pessoal está documentado e visível na UI: criar conta em Meu Pluggy, conectar e autorizar cada banco lá, entrar no Dashboard com a mesma conta, escolher o conector **MeuPluggy**, copiar items e configurar o servidor de forma privada. Não solicitar senha bancária ou Client Secret em chat/formulário do Fôlego. Informar até cinco conexões e restrição a uso próprio conforme fonte verificada; bancos novos recebem autorização própria e atualização da allowlist, sem prometer cobertura. Não oferecer force-update, Connect Token ou revogação remota do banco no fluxo hospedado pessoal. *(USR-01–02, RES-01–02)*
4. Leitura autentica o servidor na origem fixa oficial Pluggy, valida item e metadados de conector brasileiro não sandbox e importa somente contas `BANK` em `BRL`, com movimentos `POSTED` monetariamente válidos convertidos em centavos inteiros. Contas/moedas/tipos/lançamentos fora desse escopo são sinalizados como ignorados. Paginação mantém accountId autorizado, limita páginas/volume/tempo e recusa cursor repetido, mudança de escopo, redirects ou URL arbitrária. Erro externo, payload inválido, sandbox ou leitura parcial não produz importação pessoal parcial nem confirma conexão. Respostas e observabilidade são sanitizadas. *(USR-02, TEC-01, CON-01)*
5. Sincronização preserva proveniência, item/conta, instante da consulta e identidade estável do movimento; usa importação/deduplicação do core existente, incluindo correções da mesma transação. O resultado validado é salvo pela API cloud existente com revisão esperada e idempotência: conflito, timeout ou falha de gravação mantém registros e tentativa recuperável; somente confirmação cloud atualiza o estado pessoal visível como salvo. Sincronização repetida não duplica movimentos. Metadados de conexão importados de backup nunca autorizam consulta do provedor. *(USR-02, CON-01)*
6. UI distingue configuração pendente, pronto para consultar, consultando, importação salva, autenticação pendente/erro/revogação e dados sem atualização. “Sincronizar” consulta o espelho disponível; não promete atualização bancária imediata, pois Meu Pluggy atualiza a cada 24 horas. Abrir orientação, preencher secrets ou obter resposta vazia não equivale a confirmação de banco conectado. Demo não chama o banco ou salva dados pessoais. Desvincular no Fôlego remove o vínculo do app pela persistência existente e instrui como revogar no provedor, sem alegar revogação bancária; histórico financeiro existente não é apagado silenciosamente. *(USR-02, RES-02, CON-01)*
7. Reader/contratos e CLI verificáveis precedem a UI. CLI oferece smoke com fixtures e diagnóstico de configuração sem imprimir secrets; consulta real exige configuração e consentimento do titular. Adapter Node local e seus contratos permanecem compatíveis. Worker aceita somente APIs próprias autenticadas, sem exposição do loopback, endpoints genéricos de proxy, segredos `VITE_*` ou armazenamento autenticado pelo service worker. *(TEC-01, CON-01)*
8. Testes cobrem segredo/owner/allowlist ausentes ou inválidos, identidade ausente/indevida/forjada, item fora de escopo, payload e paginação inválidos, moeda/tipo/sandbox, falha/timeout/revogação, importação repetida/corrigida, CAS, demo e erro de persistência. Gates `npm run lint`, `npm run typecheck`, `npm test` e `npm run build` passam no pacote; QA verifica fluxo mobile/teclado e preservação de registros. Arquivos/checklists/evidências são atualizados, separando fixture, D1 local, Site remoto e iPhone físico. *(AC1–7)*
9. Atualização da integração preparada é publicada no **mesmo Site privado HTTPS**, preservando o público proprietário, dados e D1 existentes. Evidência registra versão, access control, endpoints protegidos e ausência de secrets no pacote. Secrets bancários não são incorporados ao arquivo de publicação. Ausência de configuração remota fica visível e documentada, sem afirmar banco ativo; publicação isolada não satisfaz AC10. *(CON-01, TEC-01)*
10. Depois de configuração privada e consentimento do titular, cada banco efetivamente autorizado recebe evidência real de leitura/importação com origem/data e resultado salvo no snapshot cloud, sem duplicação ao repetir a consulta. Inter, BB e Nubank somente são marcados como conectados quando comprovados; banco indisponível ou não autorizado permanece pendente com motivo. Acesso no iPhone físico é comprovado pelo titular separadamente; dados sintéticos não comprovam conexão ou sincronização bancária real. *(USR-01–02)*

## Scope

Inclui reader pessoal hospedado, autorização por identidade e allowlist, reutilização do core/cloud, CLI, guia Meu Pluggy, estados bancários honestos, QA e atualização privada da mesma aplicação.

Não inclui pagamentos, investimentos, autorização em nome do usuário, assinatura comercial, descoberta irrestrita de items, webhooks/agendamento novo, carteiras/cartões/moedas adicionais ou criação de schema D1. O consentimento e as credenciais dependem do titular; o app prepara o caminho completo antes dessa etapa externa.

## Tasks / Subtasks

- [x] Preparar story e aplicar story-draft-checklist (AC: 1–10).
- [x] Consolidar arquitetura pessoal e contratos (AC: 1–4, 7).
  - [x] Registrar decisão Architect e fonte primária Meu Pluggy no documento canônico (ADR-009).
  - [x] Definir contratos status/consulta, limites, saneamento e autorização exata antes da UI.
- [x] Implementar reader Worker e CLI (AC: 1, 2, 4, 7).
  - [x] Criar `server/personal-bank.ts` sem filesystem e rotas autenticadas adequadas.
  - [x] Aplicar secrets runtime, owner obrigatório e allowlist antes de fetch.
  - [x] Normalizar contas/movimentos com paginação segura e snapshot íntegro.
  - [x] Exercitar CLI smoke/diagnóstico com fixtures antes da UI e preservar adapter Node.
- [x] Integrar frontend e persistência (AC: 3, 5, 6).
  - [x] Exibir guia/configuração/código de usuário, estados e última consulta.
  - [x] Reutilizar importação core e save cloud CAS/idempotente; preservar conflito/tentativa.
  - [x] Bloquear demo e distinguir remoção do vínculo versus revogação no provedor.
  - [x] Documentar secrets seguros e atualização 24h sem promessa de refresh instantâneo.
- [x] Validar entrega técnica (AC: 8).
  - [x] Rodar testes do reader, identidade/escopo, CLI, CAS/dedupe e browser.
  - [x] Executar lint, typecheck, test, build e revisão independente @qa.
  - [x] Atualizar File List, checklist, Dev Agent Record e QA Results com evidência efetiva.
- [x] Publicar integração preparada e conferir (AC: 9).
  - [x] Projetar fonte sanitizada no mesmo repositório Site e delegar push a @devops.
  - [x] Verificar versão, política privada, endpoints e estado sem configuração.
- [ ] Ativar e validar bancos reais após dependências externas (AC: 10).
  - [ ] Titular cria conta, autoriza cada banco e configura secrets via canal privado.
  - [ ] Confirmar cobertura e leitura real separada por banco; repetir consulta sem duplicar.
  - [ ] Verificar resultado cloud e confirmar funcionamento no iPhone físico.

## Dev Notes

- O core existente é a autoridade para State v1, centavos e importação; não criar um segundo cálculo financeiro. Dados recebidos do provedor continuam não confiáveis e passam pela validação completa antes da persistência. [Source: `outputs/financas-pessoais/docs/ARCHITECTURE.md#adr-001--pwa-com-domínio-compartilhado`, `#adr-003--conexão-bancária-pelo-servidor-e-widget-oficial`]
- A FIN-PESSOAL-3 usa `getChatGPTUser()` server-side, D1 `DB`, `cloud_current`/`cloud_history`/`cloud_mutations`, CAS e recibos persistentes. Preservar o limite cloud de 1 MiB e falha recuperável; não aumentar limites silenciosamente para acomodar importação bancária grande. Metadados `connections` do State v1 não são consentimento. [Source: `outputs/financas-pessoais/docs/ARCHITECTURE.md#adr-008--nuvem-privada-sincronização-por-revisão-e-recuperação`, `outputs/financas-pessoais/docs/CLOUD.md#operação-e-consistência`]
- A decisão pessoal desta missão altera somente o fluxo **hospedado**: os items autorizados no Meu Pluggy são copiados para allowlist privada e vinculados à identidade exata do proprietário. O adapter local `server/bank.ts` e fluxo widget anteriores continuam compatíveis. Não reutilizar seu estado em filesystem no Worker. [Source: `outputs/financas-pessoais/docs/ARCHITECTURE.md#adr-009--leitura-bancária-pessoal-com-meu-pluggy-no-worker`]
- Contrato ADR-009: `GET /api/bank/status` é autenticado e não chama o provedor; informa configuração/pendências e lista permitida somente ao owner. `POST /api/bank/sync` recebe `itemId` da allowlist, lê o item/contas/movimentos e produz resultado para a ação `bank-sync` e posterior persistência cloud. API key fica apenas em memória do Worker até expiração. Allowlist é CSV de no máximo cinco UUIDs únicos, integralmente validado. [Source: `outputs/financas-pessoais/docs/ARCHITECTURE.md#worker-configuração-e-autorização`, `#consulta-importação-e-revogação`]
- Não exigir `isOpenFinance === true`, `connector.id === 200` ou `clientUserId` gerado pelo Node em cada item espelhado pessoal: o formato ainda precisa de evidência real, e itens da Demo podem não trazer esses campos. Manter ID exato, owner+allowlist obrigatórios e conector brasileiro não sandbox; metadados necessários ausentes/inconsistentes impedem importação. Categoria inicial revisável `Importado` evita depender de enriquecimento pago. [Source: `outputs/financas-pessoais/docs/ARCHITECTURE.md#worker-configuração-e-autorização`, `#pesquisa-verificada-e-escolha`]
- Secrets: `PLUGGY_CLIENT_ID`, `PLUGGY_CLIENT_SECRET`, `PLUGGY_PERSONAL_ITEM_IDS`, `PLUGGY_OWNER_USER_ID`. Nomes vêm da decisão Architect repassada pelo responsável. Eventual arquivo local `.env.bank` precisa ser ignorado; ele não substitui secrets runtime do Sites. Código público de usuário auxilia configurar owner; não autentica requests.
- Fonte oficial verificada em 13/10/2026: [Personal use: read your own data with Meu Pluggy](https://docs.pluggy.ai/en/docs/guides/meu-pluggy-personal-use), seções Steps 1–4. Não usar GET /v2/items para descoberta nesse modo. Autorização bancária acontece em [Meu Pluggy](https://meu.pluggy.ai); ligação ao aplicativo por conector MeuPluggy no [Dashboard](https://dashboard.pluggy.ai) com a mesma conta. Atualização espelhada 24h e ausência de force-update devem orientar a UX.
- ADR-009 mantém `/v2/transactions` com cursor devido à descontinuação do endpoint legado. O guia pessoal demonstra `/transactions`; compatibilidade de leitura no plano pessoal continua dependente de teste real. Não regressar silenciosamente para endpoint legado ou outro escopo quando o provedor recusar. [Source: `outputs/financas-pessoais/docs/ARCHITECTURE.md#consulta-importação-e-revogação`]
- O guia acionável de ativação é `outputs/financas-pessoais/docs/BANKS.md`: preparação privada de quatro secrets, consulta sanitizada via CLI, leitura explícita e diferença entre remover vínculo e revogar no provedor. A existência do guia não comprova implementação dos comandos ou dos formulários descritos; a entrega técnica deve conferir essa coerência. [Source: `outputs/financas-pessoais/docs/BANKS.md#3-configure-o-servidor-privado`, `#atualização-e-revogação`]
- Arquivos principais existentes: `src/core.ts`, `src/cloud.ts`, `src/main.ts`, `src/cli.ts`, `server/bank.ts`, `server/cloud.ts`, `app/chatgpt-auth.ts`, `app/api/`, `public/sw.js`, `package.json`, testes e docs no pacote `outputs/financas-pessoais/`. Novo reader planejado: `server/personal-bank.ts`; rotas e nomes dos testes entram na File List somente após criação efetiva.
- FIN-PESSOAL-3 tem QA local concluído e leitura autenticada remota verificada; smoke remoto de escrita/restore e iPhone físico permanecem pendentes. Não reclassificar essas evidências nem modificar histórico real com fixtures.
- `accumulated-context.md`, `.aiox/gotchas.json` e `.Codex/commands/AIOX/agents/sm.md` foram procurados e não encontrados. Persona carregada pelo fallback `.aiox-core/development/agents/sm.md`; coerência conferida nas FIN-PESSOAL-1/3 e arquitetura financeira. Não aplicar documentos de outros produtos como requisito financeiro.

### [AUTO-DECISION]

- Próxima story? → FIN-PESSOAL-4 independente (reason: pedido direto amplia o produto financeiro já existente, sem epic financeiro no PRD geral).
- Prosseguir com FIN3 ainda Ready for Review? → Sim, preservar suas pendências (reason: o usuário explicitamente pediu avançar para bancos; nova story não depende de inventar confirmação física ou alterar critérios anteriores).
- Fluxo pessoal ou comercial? → Meu Pluggy pessoal conforme decisão Architect (reason: uso próprio confirmado e caminho oficial atual compatível, sem contratar plano comercial).
- Segredos no chat? → Nunca solicitados nem registrados aqui (reason: configuração privada runtime é condição de ativação; guia prepara o procedimento completo).
- Refresh automático/agendamento? → Apenas consulta explícita ao espelho nessa story (reason: provedor atualiza 24h e não aceita force-update; nova automação não foi pedida).
- ClickUp? → Registro local, sem tarefa externa (reason: nenhuma conta/epic ClickUp vinculado a este produto; missão delimita artefato local).

## Testing

- `node:test` no pacote para reader/normalização/autorização e contratos; fixtures identificadas como sintéticas, sem credenciais bancárias ou contato real implícito.
- CLI smoke deve funcionar antes das mudanças UI e imprimir somente configuração presente/ausente, estados e contagens sanitizadas.
- Identidade ausente, diferente, headers cliente forjados e item arbitrário falham antes de contato externo; configuração incompleta/owner inválido também. Vínculo do snapshot não autoriza acesso.
- Conta fora de escopo, BANK não BRL, valor inválido, sandbox, cursor repetido/external/accountId trocado, timeout/429/erros e payload incompleto recusam importação. Validar centavos e datas civis.
- Dedupe/correção pelo ID externo e cloud CAS: repetição não cria movimento; conflito mantém alteração local; retry de save não cria novo efeito; dívida/meta/vínculos e backup continuam válidos.
- Playwright Chromium/WebKit mobile: estado pendente e guia, código owner, consulta/busy/erro, last-sync, demo sem fetch bancário, persistência após reload e desvinculação honesta. Testes D1 local não comprovam consulta real.
- Executar `npm run lint`, `npm run typecheck`, `npm test` e `npm run build` em `outputs/financas-pessoais/`; registrar escopo dos gates, bundle/package sem secrets e service worker excluindo `/api/`.
- QA remoto deve preservar owner-only e dados reais; cenário com configuração ausente é evidência de proteção/preparação. Conexão real e dispositivo físico recebem evidência separada após ação do titular.

## 🤖 CodeRabbit Integration

> **CodeRabbit Integration**: Disabled
>
> `coderabbit_integration.enabled` não está habilitado em `.aiox-core/core-config.yaml`. A revisão independente @qa e os testes são obrigatórios; qualquer ferramenta de revisão adicional usada deve registrar escopo e resultado sem alegar integração configurada.

## Checklist da Story

- [x] Objetivo, uso pessoal e bancos solicitados rastreados.
- [x] Fluxo oficial pessoal e limites relevantes verificados.
- [x] Identidade/allowlist/secrets/consentimento definidos como condições explícitas.
- [x] Reutilização core/cloud, CLI antes da UI e Node compatível especificados.
- [x] Criteria mensuráveis, erros e separação de evidências documentados.
- [x] Contexto anterior e ausência de accumulated-context considerados.
- [x] Story-draft-checklist aplicada.
- [ ] Decisão canônica Architect e implementação técnica concluídas.
- [ ] Gates, QA e File List efetiva atualizados.
- [ ] Publicação privada verificada.
- [ ] Configuração, consentimento e evidências reais por banco confirmados.
- [ ] iPhone físico confirmado pelo titular.

## Story Draft Validation

Checklist: `.aiox-core/product/checklists/story-draft-checklist.md` aplicado em 13/10/2026.

| Categoria | Status | Evidência ou dependência |
|---|---|---|
| Goal & Context Clarity | PASS | Pedido atual, uso próprio, bancos e continuidade FIN1/3 claros. |
| Technical Implementation Guidance | PASS | ADR-009 canônico: reader Worker, quatro secrets, identidade exata, allowlist, contratos de rotas, core/CAS e ausência de schema novo definidos. |
| Reference Effectiveness | PASS | Fontes financeiras e guia oficial com seções específicas e resumos essenciais. |
| Self-Containment | PASS | Contratos de segurança, consentimento, 24h, limites e evidência real separados. |
| Testing Guidance | PASS | Cenários negativos, CLI, normalização/CAS, mobile e gates explícitos. |
| CodeRabbit Integration | N/A | Integração não habilitada; aviso presente e @qa atribuído. |

**Assessment:** READY para implementação técnica. Clareza: 9/10. Dependências externas impedem AC10, não a preparação completa do caminho. O executor consegue implementar com a orientação presente e ADR-009; compatibilidade real de `/v2/transactions` nesse modo é condição explícita de aceite real. Preparação técnica está **Ready for Review**, com QA local aprovado e AC10 de operação real explicitamente pendente.

## File List

### Criado nesta preparação

- `docs/stories/FIN-PESSOAL-4.story.md`

### Implementação efetiva

- `outputs/financas-pessoais/server/personal-bank.ts`
- `outputs/financas-pessoais/src/bank-cli.ts`
- `outputs/financas-pessoais/tests/personal-bank.test.ts`
- `outputs/financas-pessoais/app/api/bank/service.ts`
- `outputs/financas-pessoais/app/api/bank/status/route.ts`
- `outputs/financas-pessoais/app/api/bank/sync/route.ts`
- `outputs/financas-pessoais/.env.bank.example`
- `outputs/financas-pessoais/cloudflare-env.d.ts`
- `outputs/financas-pessoais/.gitignore`
- `outputs/financas-pessoais/tsconfig.worker.json`
- `outputs/financas-pessoais/package.json`
- `outputs/financas-pessoais/src/main.ts`
- `outputs/financas-pessoais/src/style.css`
- `outputs/financas-pessoais/tests/bank-ui.spec.ts`
- `outputs/financas-pessoais/playwright.bank.config.ts`
- `outputs/financas-pessoais/docs/BANKS.md`
- `outputs/financas-pessoais/docs/ARCHITECTURE.md`
- `outputs/financas-pessoais/README.md`
- `outputs/financas-pessoais/qa/verify-banks.mjs`
- `outputs/financas-pessoais/qa/BANKS-DEVOPS.md`
- `outputs/financas-pessoais/qa/BANKS-REVIEW.md`
- `outputs/financas-pessoais/qa/banks-deployment.json`
- `outputs/financas-pessoais/qa/banks-published-verification.json`
- `outputs/financas-pessoais/qa/banks-published.jpg`
- `outputs/financas-pessoais/qa/folego-banks-site.tar.gz`

## Change Log

| Data | Versão | Alteração | Responsável |
|---|---|---|---|
| 2026-10-13 | 0.3 | Reader Worker, CLI, guia, UI e importação cloud implementados; gates locais iniciais verdes, QA final/publicação e conexão real separados. | Codex (@dev) |
| 2026-10-13 | 0.2 | Incorporado ADR-009: rotas, CSV de UUIDs, filtros POSTED/Brasil, metadados de item pessoal e categoria sem enriquecimento pago. | River (@sm) |
| 2026-10-13 | 0.1 | Story pessoal hospedada criada; fonte oficial, AC, dependências externas e checklist validados. | River (@sm) |

## Dev Agent Record

Implementação técnica em 13/10/2026 por Codex, reader delegado a worker, decisão de arquitetura por @architect, story por @sm, QA independente e publicação de fonte por @devops. CLI `smoke` passou antes da UI. `npm run cli:bank -- status` confirmou configuração ausente (quatro campos), sem credenciais ou dados reais. Reader/core/cloud com fixtures: 47/47 testes unitários, lint e ambos typechecks passaram; build Worker completo com as duas rotas bancárias. QA browser final: 16/16 cenários bancários e 15/15 de regressão cloud; seis scans Axe em WebKit 320/390 sem violações e sem overflow. SW real não armazenou APIs. Publicação privada confirmada por operação nativa; leitura autenticada de status/guia e proteção dos endpoints verificados sem importar dados reais.

O Reader obtém API Key por consulta e limita requisição a 4 KiB, resposta a 1 MiB, volume externo total a 8 MiB, 40 páginas totais, 50 contas, 5.000 movimentos e 45 s por operação. Não há nova migration, provedor configurado, consentimento ou leitura real. A conexão de cada banco e o iPhone físico continuam pendentes. Testes não são dados reais.

## QA Results

**APPROVED — preparação técnica local**, parecer independente em `outputs/financas-pessoais/qa/BANKS-REVIEW.md` (13/10/2026). Valida 47 unitários, 16 testes UI bancários, 15 UI cloud, lint, tipos frontend/Worker, smoke CLI, seis scans Axe e SW real sem cache de APIs. Banco nas UI usa stubs sintéticos com service workers bloqueados para interceptação determinística; persistência usa D1 local real e identidade `local_seedy`. Rotas/reader e SW habilitado recebem verificações separadas. Fixture local limpa, schema e saúde preservados.

A story integral permanece **NEEDS_WORK** no parecer até publicação AC9 e, principalmente, ativação AC10: autorização real por banco, secrets, leitura/importação real repetida e iPhone físico. Nenhum teste sintético é evidência desses itens. Auditoria residual de dependências existente: 0 critical, 6 high, 7 moderate, com alcance/limites documentados em CLOUD-DEPENDENCIES; não declarar audit limpo.

### Resultado remoto — execução principal (13/10/2026)

- Site versão **3**, projeto `appgprj_6acd17e23224819180372fdc5c504975`, commit `43164381ad59d18249262c88bb1218cf8125825a`.
- Deployment `appgdep_6ace3b5e8420819196a8741d1c49f6c0`, estado nativo `succeeded`, versão salva `appgprj_6acd17e23224819180372fdc5c504975~appgver_f5382f1f58f481919a49fc8031d95b00`.
- Arquivo de implantação SHA-256 `a3b0c1cd3d96a9e4184d3590e055f0cd54c175e957e059b3b29dcf3d0bb22b71`, preservado. Source checkout limpo.
- Política privada preservada: proprietário, uma conta autorizada, zero grupos/visitantes externos. D1 continua saudável com três tabelas; assets remotos coincidem com o pacote.
- GET `/api/bank/status` autenticado verificado na UI real: configuração pendente, guia e código de conta disponíveis. Service bearer sem identidade e headers forjados recebem 401; POST bancário sem sessão também é recusado. Nenhuma gravação financeira/consulta real ao Pluggy foi feita.
- Usuário confirmou conta Meu Pluggy criada, bancos ainda não autorizados. `.env.bank` local ignorado, permissão 0600, contém apenas o código do proprietário preenchido e os três campos do provedor vazios. Nenhum valor desse arquivo foi publicado; secrets runtime continuam ausentes. Credenciais e consentimento continuam condições do AC10.
- Evidência remota acrescentada pelo executor após o parecer local; não substituir o parecer de QA por uma suposta validação independente de conexão real. AC9 concluído; AC10 e iPhone físico pendentes.
