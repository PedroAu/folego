# Story FIN-PESSOAL-1 — Finanças pessoais no computador e no celular

## Status

In Progress

A implementação local pode avançar. O titular informou que já autorizou os bancos no Meu Pluggy; os itens e o consentimento ainda precisam ser conferidos na sessão autenticada. A conexão bancária real continua pendente de credenciais no runtime e sincronização comprovada; uma demonstração ou adapter com testes não satisfaz esse requisito.

## Executor Assignment

```yaml
executor: "@dev"
quality_gate: "@qa"
quality_gate_tools:
  - unit-and-integration-tests
  - cli-smoke
  - browser-functional-tests
  - responsive-and-accessibility-review
  - open-finance-contract-and-secret-review
```

## Story

**Como** Pedro, usuário pessoal,
**quero** usar uma aplicação no computador e no celular, conectada às minhas contas bancárias, para acompanhar gastos, organizar dívidas e planejar os primeiros investimentos,
**para** entender meu orçamento e acompanhar o progresso financeiro com dados que consigo revisar.

## Contexto e rastreabilidade

A origem é o pedido direto do usuário em 11/10/2026: “quero construir uma app web e celular que controlar meus gastos, ajudar a pagar as dividas e comecar a investir”. O usuário esclareceu **uso pessoal** e **conectando contas bancárias**, conforme repasse do agente responsável. Esta é uma story independente, sem epic financeiro preexistente. O escopo abaixo é a tradução operacional desse pedido; não atribuir aos documentos do PedroHub requisitos que pertencem a outro produto.

| ID | Origem | Escopo |
|---|---|---|
| USR-01 | Pedido do usuário | Uso no computador e no celular. |
| USR-02 | Pedido do usuário | Controle de receitas e gastos. |
| USR-03 | Pedido do usuário | Ajuda para organizar e quitar dívidas. |
| USR-04 | Pedido do usuário | Ajuda para começar a investir. |
| USR-05 | Esclarecimento do usuário | Uso pessoal e conexão com contas bancárias. |
| DER-01 | Derivação da missão | Histórico e visão mensal, dívidas e pagamentos registrados, simulação educativa e metas de reserva/aportes. |
| TEC-01 | Escolha técnica revisável da missão | PWA responsiva em `outputs/financas-pessoais/`, core reutilizável e CLI antes da UI. Não equivale a aplicativos nativos publicados em lojas. |
| TEC-02 | Escolha técnica revisável da missão | Dados financeiros mantidos no dispositivo, exportação/importação validada; integração bancária por adapter server-side com secrets fora do navegador. |
| CON-01 | Limite da missão | Desenvolvimento e validação local inicialmente; sem publicação e sem execução de pagamentos ou investimentos. |

## Acceptance Criteria

1. O usuário cadastra, edita e exclui receitas e despesas com valor positivo em BRL, data, descrição e categoria. Cálculos monetários usam centavos inteiros; campos inválidos impedem a alteração e exibem feedback em português. *(USR-02, DER-01)*
2. Uma visão por mês apresenta receitas, despesas, resultado do período e distribuição dos gastos por categoria. Somente os lançamentos do mês selecionado entram nos totais; os valores são formatados em reais. *(USR-02, DER-01)*
3. O usuário cadastra, edita e exclui dívidas com saldo, identificação, pagamento mensal planejado e taxa mensal opcional. O registro de um pagamento reduz o saldo e cria uma despesa vinculada uma única vez. Pagamento e despesa não podem ser somados duas vezes no orçamento; alterações ou exclusões devem preservar a consistência do vínculo. Registrar um pagamento representa acompanhamento, sem realizar transferência bancária. *(USR-03, DER-01, CON-01)*
4. A aplicação oferece simulação educativa de quitação com os valores e taxas informados, explicando a ordem aplicada, juros, prazo projetado, hipóteses e limites. Taxa ausente deve ser identificada explicitamente; um cenário sem juros não pode ser apresentado como taxa conhecida. Pagamento insuficiente para amortizar e horizonte excedido recebem estado claro, sem prometer quitação ou resultado. *(USR-03, DER-01)*
5. O usuário define uma meta de reserva e acompanha valores acumulados/aportes para planejar os primeiros investimentos. O módulo explica as hipóteses usadas, permite valores iniciais vazios e não recomenda compra de ativos específica nem executa aplicações. Acompanhamento de aportes não pode duplicar receitas/despesas já registradas. *(USR-04, DER-01, CON-01)*
6. A aplicação inicia sem dados financeiros fictícios. Dados demonstrativos só aparecem após ação explícita e são identificados como demonstração. Os registros locais persistem após recarga; exportação gera backup versionado e importação valida schema, tipos, valores, datas, IDs e vínculos antes de substituir ou incorporar dados. Arquivo inválido não altera os dados atuais. Limitação de sincronização entre dispositivos e ausência de criptografia, caso aplicável, devem ser descritas com precisão. *(USR-02, TEC-02)*
7. A interface funciona em 320 px, 390 px e 1440 px sem rolagem horizontal, com navegação clara, formulários rotulados, foco visível, operação por teclado, feedback de erro e estados vazios. Há manifest e service worker para a PWA, com instruções de acesso/instalação; o cache não armazena secrets nem respostas bancárias sensíveis. *(USR-01, TEC-01)*
8. Cálculos, validação e transformações de dados usam um core reutilizável independente da UI. Uma CLI permite operar os fluxos centrais e gerar a visão mensal/simulações antes de depender do navegador; comandos, persistência e erros são documentados e verificáveis. A UI consome esse core. *(TEC-01; Constitution, Artigo I)*
9. Há integração para conexão real de contas via provedor de Open Finance, com fluxo explícito de consentimento do titular e sincronização de contas/transações. Secrets e credenciais do provedor permanecem no servidor; dados importados preservam origem e identificador externo, sincronizações repetidas são idempotentes e erros/revogação de consentimento têm estado compreensível. A origem e a última sincronização são exibidas. Sem configuração, a UI informa a pendência e não simula conexão bem-sucedida. **Este AC só passa com conexão e sincronização reais verificadas; sandbox, fixture ou adapter isolado devem ser reportados como validação parcial.** *(USR-05, TEC-02)*
10. Testes verificam cálculos em centavos, seleção mensal, pagamentos e exclusão/edição dos vínculos, amortização/juros/hipóteses, metas, persistência, importação inválida e transações bancárias duplicadas. Testes funcionais cobrem os fluxos da UI, recarga e viewports do AC7; CLI e servidor recebem smoke tests. Os gates `npm run lint`, `npm run typecheck`, `npm test` e `npm run build` são executados no pacote da entrega, com resultados e limitações registrados. *(AC1–9; Constitution, Artigo V)*

## Tasks / Subtasks

- [x] Preparar story independente e validar clareza/contexto antes do handoff.
- [x] Consolidar core e contratos de dados (AC: 1–6, 8).
  - [x] Definir schema versionado, unidades em centavos, dates e IDs/vínculos.
  - [x] Implementar cálculos mensais, pagamentos, simulações e metas com validação.
  - [x] Implementar CLI operacional e testar sem UI.
- [x] Implementar persistência e backups (AC: 6, 8).
  - [x] Validar importação completamente antes de qualquer escrita.
  - [x] Registrar o comportamento de backup, falha de armazenamento e compartilhamento entre dispositivos.
- [x] Construir UI responsiva e PWA (AC: 1–7).
  - [x] Implementar formulários, CRUD, estados vazios e demo opt-in.
  - [x] Incluir manifest, service worker e instruções locais de acesso/instalação.
- [ ] Preparar integração bancária segura (AC: 9).
  - [x] Validar documentação atual do provedor escolhido e registrar fontes/contratos.
  - [x] Criar adapter server-side para connect token e sincronização, sem secrets no cliente.
  - [x] Testar configuração ausente, errors, revogação e sincronização repetida.
  - [ ] Configurar credenciais e consentimento e verificar conexão bancária real — dependência externa pendente.
- [ ] Validar entrega e manter evidências (AC: 10).
  - [x] Executar testes de core/CLI/persistência/integração e funcionais no navegador.
  - [x] Verificar responsividade e teclado em viewports de celular.
  - [ ] Validar acesso e instalação em celular físico após hospedagem privada/auth/HTTPS.
  - [x] Executar gates npm e registrar escopo exato de cada evidência.
  - [x] Atualizar File List, checklist, Dev Agent Record e status sem tratar AC9 parcial como concluído.

## Dev Notes

Não foi encontrada orientação específica para este app nos documentos de arquitetura existentes. `docs/architecture/` contém documentação de outros produtos; não reutilizar seus contratos como se fossem requisitos financeiros. A configuração do framework define `docs/stories/` como local de stories e `docs/qa/` como local de revisão. [Source: `.aiox-core/core-config.yaml#prd`, `.aiox-core/core-config.yaml#qa`]

CLI antes da UI, rastreabilidade, File List e quality gates seguem a Constitution. [Source: `.aiox-core/constitution.md#i-cli-first-non-negotiable`, `.aiox-core/constitution.md#iii-story-driven-development-must`, `.aiox-core/constitution.md#v-quality-first-must`]

O preset geral ativo é `nextjs-react`, mas não existe documento de arquitetura financeira que imponha essa stack para o pacote isolado. Escolhas finais de runtime e contrato devem ser documentadas pelo responsável pela implementação/arquitetura, mantendo os AC. [Source: `.aiox-core/data/technical-preferences.md#active-preset`]

### Orientação de handoff e decisões da missão

- Entrega isolada em `outputs/financas-pessoais/`, preservando alterações preexistentes em outros produtos. Estrutura planejada: core, CLI, servidor/adapter bancário, UI, PWA, testes e README. Nomes finais entram na File List apenas quando criados.
- O agente responsável pesquisa Pluggy como candidato para Open Finance. Provedor e URLs não são especificação confirmada nesta preparação; deverão ser amarrados às fontes primárias verificadas, variáveis server-side e fluxos documentados antes da validação do AC9.
- O cliente recebe somente tokens temporários necessários ao fluxo oficial; secrets não entram em HTML, bundle, localStorage, exportações, cache ou logs. Servidor deve validar entrada e escopo dos itens consultados. Uma instância local não pode afirmar segurança ou prontidão de um deployment público sem revisão própria.
- A conexão entre dispositivos precisa de acesso ao servidor local ou ambiente HTTPS apropriado. Persistência no navegador de um computador não sincroniza automaticamente o celular. Informar esse limite em README e UI quando relevante.
- Dados do banco e manuais devem preservar proveniência. Deduplicação por identificador do provedor evita reimportação; conflito entre pagamento registrado manualmente e transação importada exige reconciliação explícita antes de contabilizar duas vezes.
- `accumulated-context.md` foi procurado no workspace e não encontrado em 11/10/2026; a coerência foi verificada com a story independente anterior `BIO-CONTACT-1` e a última story numérica `2.9` (ambas de outros produtos). `.aiox/gotchas.json` e `.Codex/commands/AIOX/agents/sm.md` também não existem; o agente SM foi carregado pelo fallback `.aiox-core/development/agents/sm.md`. Não há dependência funcional dessas stories para finanças pessoais.

### [AUTO-DECISION]

- Qual ID usar? → `FIN-PESSOAL-1` (reason: o pedido financeiro não pertence aos epics existentes; a missão determinou um arquivo independente).
- Pessoal ou produto? → **Pessoal confirmado** (reason: esclarecimento direto do usuário repassado pelo responsável).
- Manual ou bancário? → **Bancário confirmado** (reason: esclarecimento direto do usuário; modo manual/demo é apoio de teste, não substituto da conexão exigida).
- Web e celular? → PWA responsiva como primeira entrega, escolha revisável (reason: permite experiência compartilhada e revisão local; aplicativos nativos em lojas não foram definidos).
- Publicação e execução de dinheiro? → Desenvolvimento local e acompanhamento apenas (reason: a missão delimita a entrega inicial; pagar dívidas e investir são objetivos acompanhados, sem mandato para transferências).
- ClickUp e CodeRabbit? → Registro local e revisão manual (reason: MCP está desabilitado e CodeRabbit não está habilitado no core config).

## Testing

- Unitários: precisão em centavos, total de múltiplas categorias, meses distintos, datas inválidas, saldo zero e valores negativos.
- Dívidas: taxa zero, taxa ausente, taxa conhecida, pagamento abaixo dos juros, pagamento maior que saldo, horizonte excedido e pagamento vinculado contado uma vez.
- Persistência: recarga, falha de armazenamento, export/import round-trip, schema incompatível, IDs repetidos, vínculo órfão e import inválido preservando estado atual.
- Open Finance: falta de env, falha do provedor, payload inválido, transações paginadas quando aplicável, sincronização repetida, origem/última atualização, ausência de secret no cliente e consentimento revogado. Fixtures são evidência de contrato; conexão real recebe evidência separada.
- UI: fluxo vazio → receita/despesa → visão mensal → dívida → pagamento → simulação → reserva; editar/excluir; demo opt-in; teclado e viewports 320/390/1440; recarga e cache da PWA.
- CLI/servidor: comandos de ajuda e fluxos centrais em arquivo temporário; servidor responde às rotas necessárias com erros acionáveis.
- Quality gates: executar `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` no pacote entregue. Não generalizar sucesso local para outros projetos ou para integração real não exercitada.

## 🤖 CodeRabbit Integration

> **CodeRabbit Integration**: Aplicável à revisão do PR
>
> A revisão via CLI segue o gate de DevOps da publicação. Revisões manuais e testes exigidos pela story continuam obrigatórios.

## Checklist da Story

- [x] Origem, objetivo e uso pessoal estão claros.
- [x] Conexão bancária consta como requisito obrigatório confirmado.
- [x] Critérios de aceite mensuráveis e dependências externas explícitas.
- [x] Requisitos, derivações e escolhas técnicas estão separados.
- [x] Hipóteses financeiras, precisão, dupla contagem e importação inválida têm tratamento definido.
- [x] Stories anteriores e accumulated-context foram considerados.
- [x] Estratégia de teste, PWA, responsividade e gates documentados.
- [x] Story-draft-checklist aplicada.
- [x] Implementação local validada e evidências registradas.
- [ ] Conexão bancária real configurada e validada com consentimento.
- [x] File List efetiva, Dev Agent Record e QA Results atualizados.

## Story Draft Validation

Checklist aplicado: `.aiox-core/product/checklists/story-draft-checklist.md`.

| Categoria | Status | Evidência / pendência |
|---|---|---|
| Goal & Context Clarity | PASS | Pedido direto, uso pessoal e conexão bancária confirmados; story independente. |
| Technical Implementation Guidance | PARTIAL | Core/CLI/PWA/adapter implementados com documentação oficial Pluggy; operação real ainda pendente. |
| Reference Effectiveness | PASS | Constitution/config/preset são referências existentes; ausência de arquitetura financeira explicitada. |
| Self-Containment | PASS | Fluxos, hipóteses, limites, estados de erro e escopo externo explicitados. |
| Testing Guidance | PASS | Cálculos, persistência, CLI, responsividade e banco separados por tipo de evidência. |
| CodeRabbit Integration | Pendente na implementação | Registrar escopo, resultado e resolução dos achados na revisão do PR. |

**Assessment:** READY para implementação local; AC9 depende de configuração/consentimento externo e não pode ser aceito integralmente com fixtures. Clareza: 9/10. A revisão final deve confirmar os contratos pesquisados e a evidência real de banco. Status da story permanece **In Progress**.

## File List

### Criado nesta preparação

- `docs/stories/FIN-PESSOAL-1.story.md`

### Arquivos efetivos da entrega local

- `outputs/financas-pessoais/qa/BANK-ACTIVATION-STATUS-2026-12-02.md` (estado posterior; conexão real ainda não verificada)
- `outputs/financas-pessoais/.env.example`
- `outputs/financas-pessoais/.gitignore`
- `outputs/financas-pessoais/README.md`
- `outputs/financas-pessoais/docs/ARCHITECTURE.md`
- `outputs/financas-pessoais/docs/DESIGN-CONTRACT.md`
- `outputs/financas-pessoais/docs/PRODUCT-BRIEF.md`
- `outputs/financas-pessoais/eslint.config.js`
- `outputs/financas-pessoais/index.html`
- `outputs/financas-pessoais/package-lock.json`
- `outputs/financas-pessoais/package.json`
- `outputs/financas-pessoais/playwright.config.ts`
- `outputs/financas-pessoais/public/icon-192.png`
- `outputs/financas-pessoais/public/icon-512.png`
- `outputs/financas-pessoais/public/icon.svg`
- `outputs/financas-pessoais/public/manifest.webmanifest`
- `outputs/financas-pessoais/public/sw.js`
- `outputs/financas-pessoais/qa/INDEPENDENT-REVIEW.md`
- `outputs/financas-pessoais/qa/design-evidence.json`
- `outputs/financas-pessoais/qa/desktop-demo.png`
- `outputs/financas-pessoais/qa/desktop-empty.png`
- `outputs/financas-pessoais/qa/mobile-320-banks.png`
- `outputs/financas-pessoais/qa/mobile-320-error.png`
- `outputs/financas-pessoais/qa/mobile-320-loading.png`
- `outputs/financas-pessoais/qa/mobile-390-demo.png`
- `outputs/financas-pessoais/qa/ui-results.json`
- `outputs/financas-pessoais/scripts/precache.mjs`
- `outputs/financas-pessoais/server/bank.ts`
- `outputs/financas-pessoais/server/server.ts`
- `outputs/financas-pessoais/src/cli.ts`
- `outputs/financas-pessoais/src/core.ts`
- `outputs/financas-pessoais/src/main.ts`
- `outputs/financas-pessoais/src/style.css`
- `outputs/financas-pessoais/src/tokens.css`
- `outputs/financas-pessoais/tests/bank.test.ts`
- `outputs/financas-pessoais/tests/core.test.ts`
- `outputs/financas-pessoais/tests/ui.spec.ts`
- `outputs/financas-pessoais/tsconfig.json`
- `outputs/financas-pessoais/vite.config.ts`

## Change Log

| Data | Versão | Descrição | Autor |
|---|---|---|---|
| 2026-10-11 | 0.2 | Entrega local implementada; 19 testes core/servidor e 23 UI; QA local passou, AC9 e aparelho físico pendentes. | Codex (@dev), Quinn (@qa) |
| 2026-10-11 | 0.1 | Story criada e checklist aplicado, incluindo esclarecimento de uso pessoal/conexão bancária e limites da primeira entrega local. | River (@sm) |

## Dev Agent Record

### Agent Model Used

GPT-6 / Codex, com SM, Architect, implementação bancária e QA delegados conforme autoridades da Constitution.

### Debug Log References

Gates executados no pacote isolado: lint, typecheck, 19 testes node:test, build e 23 testes Playwright. QA independente em `outputs/financas-pessoais/qa/INDEPENDENT-REVIEW.md`; resultados UI em `qa/ui-results.json`; contrato visual/evidência em `qa/design-evidence.json`; CLI smoke help/init/mutate/summary/validate/simulate executado antes/depois da UI.

### Completion Notes

Em 02/12/2026, após login do titular, a interface Meu Pluggy mostrou uma conexão Nubank ativa, outra Nubank e uma Inter pedindo reconexão, e nenhum app parceiro com acesso aos dados. A configuração local contém apenas o owner ID; nova consulta ao Sites privado confirmou revisão 0 e nenhuma variável de runtime. O titular recebeu a aba Conexões para reconectar as entradas desejadas. A conexão do Meu Pluggy ainda não está espelhada como item autorizado da aplicação Fôlego; não houve importação real nem validação em iPhone físico. Registro: `qa/BANK-ACTIVATION-STATUS-2026-12-02.md`.

Primeira versão local em execução em http://127.0.0.1:4318. Core/CLI implementados e exercitados antes da UI. PWA com CRUD, pagamentos/aportes vinculados, conciliação sem dupla amortização, demo separada e backup validado. Persistência sem criptografia e sem sincronização entre aparelhos. Na primeira entrega, o usuário informou Inter/BB/Nubank e ainda não tinha conta em provedor. Adapter Pluggy preparado e testado com fixtures; nenhuma conexão bancária real, contratação, pagamento, investimento ou publicação foi realizada naquele marco. Story permanece In Progress por AC9 e validação de acesso privado em aparelho.

## QA Results

**NEEDS_WORK / CONCERNS — validação local PASS.** Relatório independente de Quinn em `outputs/financas-pessoais/qa/INDEPENDENT-REVIEW.md`: 23/23 testes UI, 19/19 core/servidor, lint/typecheck/build/CLI passaram; Axe sem violações em páginas vazias, demo e formulários; sem overflow em 320/390/1440. Sem bugs locais reproduzidos abertos. **AC9 bloqueado:** a sessão autenticada do Meu Pluggy confirmou uma conexão ativa e duas que requerem reconexão, mas nenhum app parceiro com acesso; faltam itemIds espelhados na aplicação, secrets de runtime e sincronização real. **Aparelho físico pendente:** implantação privada com autenticação e HTTPS. Nada destes resultados comprova segurança de publicação, cobertura dos bancos ou suíte global do framework. Evidência ECC de design conferida com o checker local, sem substituir inspeção real. Perfil Chrome DevTools ECC ocupado; renderização foi verificada via Playwright Chromium.
