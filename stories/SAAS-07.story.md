# Story SAAS-07 — Operação e go/no-go da beta privada

## Status

Backlog

A beta externa está explicitamente NO-GO. Convites, público/duração, responsáveis, canais, ambiente, termos, privacidade, recuperação, SLO/RTO/RPO, capacidade, backup/restore, suporte e parecer QA permanecem pendentes.

Reconciliação documental em 31/10/2026: D-18 continua **PENDENTE**, com auditoria QA **NEEDS_WORK / NO-GO**. O parecer existe, mas o aceite QA de um release externo continua pendente; esta atualização não fecha AC1–12 nem autoriza execução. As direções do owner já registradas (convite exclusivo por Pedro, primeira beta futura 18+, OIDC gerenciado, proteção adicional e canais distintos) permanecem parciais; quantidade, duração, coorte concreta e janela não foram escolhidas aqui.

## Executor Assignment

```yaml
executor: "@devops"
quality_gate: "@architect"
quality_gate_tools:
  - beta-launch-checklist
  - environment-and-release-evidence
  - support-privacy-incident-drills
  - web-mobile-accessibility-regression
  - qa-go-no-go-review
```

Product Owner decide go/no-go; DevOps opera ambiente/release; QA emite veredito; esta story apenas coordena o pacote operacional.

## Story

**Como** responsável pela beta privada do Fôlego,
**quero** convidar participantes e operar suporte, monitoramento, mudanças e encerramento sob gates verificáveis,
**para** aprender com uso real sem transformar o piloto privado ou documentação incompleta em lançamento público.

## Contexto e valor

SAAS-07 consolida os gates anteriores e a checklist canônica. A primeira beta é manual, por convite, sem Open Finance comercial, cobrança ou WhatsApp obrigatórios. Abertura depende de registro formal de fase, ambiente, janela, autoridade, QA e riscos aceitos.

[Source: `outputs/financas-pessoais/docs/BETA-OPERATIONS-RUNBOOK.md#abertura-da-beta`]
[Source: `outputs/financas-pessoais/docs/BETA-LAUNCH-CHECKLIST.md#decisão`]
[Source: `outputs/financas-pessoais/docs/SUPPORT-PLAYBOOK.md#gate-antes-da-beta-externa`]

### Snapshot D-18 e limites da evidência

- Fonte de prontidão: `outputs/financas-pessoais/qa/SAAS-D18-EXTERNAL-BETA-GO-NO-READINESS.md` §§2–8, SHA-256 `afbee2dc1f5a83759bf8a32dc1f61855fec9bda38d2cf32f131e5da8a04d2b8a`, conferido nesta reconciliação; registro em `OPEN-DECISIONS-REGISTER.md#evidência-de-preparação--d-18` e tracker `IMPLEMENTATION-GOAL-TRACKER.md#onda-40--auditorias-d-16d-17d-18-e-pacote-d-16-31102026`.
- Fórmula de fechamento documental: Gates 0–5 e 7 = **4 + 5 + 5 + 5 + 6 + 5 + 5 = 35 obrigatórios; 0 fechados / 35**. Gate 6 = **2 Open Finance + 2 billing + 3 WhatsApp = 7 condicionais**, todos desmarcados; lista bruta **0/42**. A contagem não mede implementação ou percentual de prontidão do produto. Exclusão de integração exige escopo formal e configuração desligada comprovada; silêncio não equivale a PASS/N/A.
- SAAS-01 segue sem aceite integral, AC11/T10 abertos e tentativa 4 RED com zero sink oracles; tentativa 5 não executada no snapshot D-18. SAAS-02/03/06 seguem Draft, com preparação parcial. M0 e B0+B1 Done são source-only/static; 694/694 testes históricos desconectados não comprovam release atual, operação Worker, baseline ou beta.
- D-18 é inspeção local de fontes/resultados, sem execução do produto. Ausência encontrada no recorte auditado não prova ausência em sistemas externos; ausência de evidência não é waiver. Hash identifica bytes, não autorização, autoria ou eficácia operacional. Runbooks e termos/aviso em **NÃO PUBLICAR** não substituem exercício, revisão humana e aceite especializado.
- Proveniência histórica preservada: D-18 registrou 16/16 + 16/16 hashes SAAS-01 e 21/21 B0+B1 conferentes, 4/5 M0 (story divergente) e 51/52 D-06 (registro divergente). Esses resultados pertencem à auditoria e não foram reexecutados ou promovidos a manifesto atual.
- O manifesto D-18 vinculou esta story ao SHA-256 histórico `0f8ed615ea5e3444883899be796c1d7453a1001309a6b3c21d4c2a8bdb5b8c8b`, conferido antes da edição. A presente reconciliação produz **drift documental esperado**: D-18 permanece intacto como snapshot histórico e não atesta integralmente os novos bytes. Rehash e revisão de impacto são necessários antes de reutilizá-lo para um candidato.

### Bloqueadores high mantidos (D-18 §5)

| ID | Bloqueio e evidência de saída ainda necessária |
|---|---|
| REQ-D18-01 | Fundação/observabilidade: checkpoint autorizado, reconciliação AC11/T10 e QA integral SAAS-01. |
| SEC-D18-02 | Identidade, convite, recovery, revogação e reauth: D-02/03/04, implementação, negativos e QA SAAS-02. |
| REQ-D18-03 | Controlador, textos, políticas e direitos: D-01/06/07, revisão humana e lifecycle SAAS-03 verificável. |
| REL-D18-04 | Backup independente, DR e não reintrodução de exclusões: exercício isolado, integridade, perda/duração e aceite. |
| PERF-D18-05 | Baseline, SLO/RTO/RPO, limites e capacidade/custo: medição autorizada, oráculos e aceite D-08/SAAS-06. |
| REL-D18-06 | Suporte/incidente/continuidade: titulares/substitutos, canais/cobertura e exercício até pausa/encerramento. |
| TEST-D18-07 | Jornadas completas e aparelho físico: duas contas, matriz acessível e iPhone físico identificado com aceite. |
| TEST-D18-08 | Qualidade/release candidato: manifesto, gates autorizados, review/QA, smoke/rollback e riscos com aceites. |
| REQ-D18-09 | Pacote operacional/autoridade: 35 itens com estado/evidência/owner, fase/ambiente/janela, volume/duração e decisão concreta do PO. |

Todos os nove permanecem abertos, sem dispensa. Risco aceito exige escopo, aprovador, justificativa e evidência; aceitação genérica do owner não substitui QA, DevOps e Privacy/Operations.

## Rastreabilidade de requisitos

| Requisito | Cobertura nesta story |
|---|---|
| FR-001–FR-039 | Conta, núcleo, sync/PWA, migração e privacy como gates da beta manual. |
| FR-052–FR-055 | Operação/inspeção por CLI e domínio server-side. |
| NFR-001–NFR-029 | Segurança, integridade, UX, capacidade, qualidade, observabilidade e privacy. |
| CON-001–CON-004 | Piloto preservado, migração confirmada e sem merge por email. |
| CON-008–CON-014 | PWA, pt-BR/BRL, conta individual, CLI first e métricas medidas. |

## Acceptance Criteria

`SAAS-ARCHITECTURE.md` registra este pacote como candidato, não como epic com AC numerados. Os critérios abaixo derivam dos requisitos identificados do PRD e da checklist canônica; nenhum AC de epic existente foi reescrito.

1. **Gate 0 — escopo e autorização.** Product Owner registra fase, público, quantidade/duração sem inventar metas, ambiente, autoridade go/no-go, janela e responsáveis. Piloto continua privado e ambiente beta é separado. *(CON-001, NFR-024)*
2. **Pré-requisitos concluídos.** SAAS-01/02/03/06 possuem pareceres aplicáveis; identidade, recovery, privacidade, suporte, incidente, backup/restore e segurança não têm bloqueador aberto. Integrações 04/05/08 permanecem desligadas salvo inclusão explícita e gates próprios. *(NFR-011–NFR-013, NFR-025–NFR-029)*
3. **CLI first de operação.** Operadores autorizados podem provisionar/bloquear conta, verificar identidade/estado, consultar health/auditoria sanitizada, inspecionar jobs e executar rollback/runbooks sem depender da UI administrativa. *(FR-052–FR-055, CON-011)*
4. **Convites controlados.** Política aprovada cobre elegibilidade, emissão, validade, reenvio, aceite, expiração e suporte. Convite não enumera conta nem migra por email; somente contas autorizadas entram na beta. *(FR-001–FR-008, NFR-001–NFR-008)*
5. **Jornadas críticas.** Convite, login, aceite, conta vazia, primeiro registro, retorno em outro dispositivo, sessão expirada, conflito, restore, exportação, exclusão e suporte passam com estados acessíveis e dados da própria conta. *(FR-009–FR-025, FR-031–FR-039, NFR-014–NFR-017)*
6. **Operação e suporte.** Canais, responsáveis, substitutos, cobertura e ferramenta de chamados estão aprovados; macros não pedem segredo/conteúdo financeiro; escalonamentos integram incidente, privacidade e continuidade. *(NFR-023–NFR-029)*
7. **Monitoramento e rotina.** Dashboards/alertas sanitizados, backup, filas e integrações habilitadas são verificados na cadência aprovada. 401/403/409/429/503, divergências, replay e restore têm runbook e owner. *(NFR-011–NFR-013, NFR-018–NFR-025)*
8. **Capacidade e recuperação.** SLO/RTO/RPO, capacidade/custo e cobertura humana são aprovados a partir de baseline; restore e incident drills atendem decisões registradas. Sem dados suficientes, o gate permanece aberto. *(NFR-012, NFR-018–NFR-020, CON-014)*
9. **Qualidade web/mobile.** Chromium/WebKit e 320/390/1440 px cobrem teclado, foco, leitor de tela, contraste, zoom, offline/conflict/permission/success; aparelho físico aprovado valida a fase. *(NFR-014–NFR-016)*
10. **Release controlado.** Artefato/hash/migrations/configuração correspondem ao aprovado; DevOps executa release dentro da autorização; smoke usa conta adequada e não cria dado real desnecessário. Rollback e flags fail closed estão prontos. *(NFR-021–NFR-025)*
11. **Go/no-go explícito.** Checklist registra PASS/FAIL por gate, riscos residuais e aceites. Qualquer item bloqueante aberto mantém NO-GO; sucesso local, deploy técnico ou convite preparado não equivalem a lançamento. *(NFR-025)*
12. **Pausa/encerramento.** É possível suspender convites/integrações, comunicar pelo canal aprovado, preservar direitos/suporte, revogar secrets desnecessários, aplicar retenção e registrar aprendizado sem reintroduzir exclusões. *(FR-035–FR-039, NFR-026–NFR-029)*

A operação mantém **CLI first → observabilidade → UI por último**; nenhum painel administrativo vira condição para executar ou auditar os runbooks.

## Scope

### Inclui

- política e execução de convites controlados;
- operação diária/semanal, suporte, mudança e rollback;
- runbooks, monitoramento, capacidade e go/no-go;
- abertura, pausa e encerramento da beta manual;
- evidência de jornadas PWA e aparelho físico.

### Fora de escopo

- tornar o Site/piloto público;
- definir métricas, duração ou volume sem decisão;
- ativar Open Finance, cobrança ou WhatsApp por conveniência;
- publicar sem autorização DevOps/PO e parecer QA.

## Dependências e gates

- SAAS-01/02/03/06 concluídas e validadas.
- Termos/aviso/canais/owners e ambiente beta separados.
- BETA-LAUNCH-CHECKLIST gates 0–5 e 7 fechados; gate 6 apenas para integração incluída.
- Go/no-go do PO e release sob autoridade DevOps.

## Tasks / Subtasks

- [ ] **Task 1 — Definir fase, owners e política de convite** (AC: 1, 4)
  - [x] Registrar direções já aprovadas documentalmente sem selecionar participantes ou repetir escolhas do owner.
  - [ ] Obter escopo/ambiente/janela, volume/duração, pessoas/substitutos e política executável aprovados (REQ-D18-09, SEC-D18-02).
- [ ] **Task 2 — Verificar pré-requisitos e operação CLI** (AC: 2, 3)
  - [x] Confrontar D-18, registro de decisões, Onda 40 e canônicos de beta com a story.
  - [ ] Demonstrar fechamento SAAS-01/02/03/06 e CLI aplicável; preservar limites source-only (REQ-D18-01/03, SEC-D18-02).
- [ ] **Task 3 — Ensaiar jornadas e suporte** (AC: 5, 6, 9)
  - [ ] Produzir evidência autorizada de duas contas, browsers/viewports e iPhone físico; fechar suporte/canais/cobertura (TEST-D18-07, REL-D18-06).
- [ ] **Task 4 — Validar monitoramento/capacidade/continuidade** (AC: 7, 8)
  - [ ] Obter baseline representativo, SLO/RTO/RPO e capacidade/custo aprovados; backup independente/restore/DR e exclusões exercitados (PERF-D18-05, REL-D18-04).
- [ ] **Task 5 — Preparar release/rollback e smoke** (AC: 10)
  - [ ] Vincular fontes/lockfile/artefato/migrations/config/flags aos mesmos hashes do candidato; gates e smoke/rollback exigem autorização específica (TEST-D18-08).
- [ ] **Task 6 — Registrar go/no-go** (AC: 11)
  - [x] Reproduzir fechamento documental 0/35 obrigatório + sete condicionais; registrar nove blockers high sem waiver.
  - [ ] Fechar gates aplicáveis por evidência/owner e obter QA sem blocker + aceites PO/DevOps/Privacy/Operations. Separar autorização limitada de deploy, smoke e abertura efetiva a convidados (REQ-D18-09).
- [ ] **Task 7 — Ensaiar pausa/encerramento** (AC: 12)
  - [ ] Demonstrar suspensão, canais aprovados, direitos/retention e não reintrodução; ensaio não autoriza comunicação real (REL-D18-06/04).

## Dev Notes

- O piloto atual não vira beta pública; cada ambiente separa dados, chaves, filas e integrações. [Source: `outputs/financas-pessoais/docs/BETA-OPERATIONS-RUNBOOK.md#fronteiras`]
- A checklist canônica declara NO-GO enquanto qualquer item bloqueante estiver aberto. [Source: `outputs/financas-pessoais/docs/BETA-LAUNCH-CHECKLIST.md`]
- Suporte não autentica por email/nome/telefone e registra apenas metadados permitidos. [Source: `outputs/financas-pessoais/docs/SUPPORT-PLAYBOOK.md#canais-permitidos`] [Source: `outputs/financas-pessoais/docs/SUPPORT-PLAYBOOK.md#dados-permitidos-no-chamado`]
- Métricas da beta produzem baseline; não autorizam atribuir causalidade ou inventar metas. [Source: `outputs/financas-pessoais/docs/SLO-CAPACITY-PLAN.md#baseline`]
- Não há `accumulated-context.md`; SAAS-01 e documentos operacionais foram usados para coerência.

## Security and QA

- Revisão de todos os gates da checklist com evidência e owner.
- E2E de jornadas críticas em dois usuários, browsers/viewports e aparelho físico.
- Restore/incidente/suporte/privacidade por exercícios de mesa e técnico.
- Gates de release: lint, typecheck, testes, build, artefato/hash, smoke e rollback.
- QA emite PASS/CONCERNS/FAIL; somente PO registra go/no-go.

## 🤖 CodeRabbit Integration

> **CodeRabbit Integration**: Aplicável à revisão do PR
>
> A revisão via CLI segue o gate de DevOps da publicação. Revisões manuais e testes exigidos pela story continuam obrigatórios.

## [AUTO-DECISION]

- Número de convites/duração/cadência? → Pendente (reason: decisão de produto/capacidade e CON-014).
- Integrações na beta inicial? → Desativadas (reason: PRD define beta manual e gates independentes).
- Status? → Backlog (reason: pré-requisitos, ambiente, owners e autorização estão abertos).
- ClickUp? → Local apenas.

## Checklist da Story

- [x] Sequência, autoridade, escopo, segurança e QA claros.
- [x] Gates 0–7 rastreados sem marcar fechamento.
- [x] Story-draft-checklist aplicada.
- [x] D-18/Onda 40 reconciliados; nove blockers high e contagens separados; hashes históricos preservados e drift da story explicitado.
- [x] AC1–12 preservados integralmente, sem fechamento; nenhuma execução, coorte, convite, envio, publicação ou dado real nesta reconciliação.
- [ ] SAAS-01/02/03/06 concluídas.
- [ ] Ambiente, owners, canais, políticas, SLO/RTO/RPO e capacidade aprovados.
- [ ] Parecer QA e go/no-go registrados.

## Story Draft Validation

| Categoria | Status | Evidência ou lacuna |
|---|---|---|
| Goal & Context Clarity | PASS | Beta manual e resultado operacional claros. |
| Technical Implementation Guidance | PARTIAL | Runbook completo; depende da execução de stories anteriores. |
| Reference Effectiveness | PASS | D-18 §§2–8, registro D-18, Onda 40, checklist e runbooks; snapshot e drift explícitos. |
| Self-Containment | PASS | Gates, autoridades e estados resumidos. |
| Testing Guidance | PASS | Jornadas, dispositivos, drills e release cobertos. |
| CodeRabbit Integration | Pendente na implementação | Registrar escopo, resultado e resolução dos achados na revisão do PR. |

**Assessment:** BLOCKED. Clareza: 9/10. Checklist de draft reaplicada em 31/10/2026 para esta reconciliação documental; não constitui veredito QA novo. A story só avança após fechamento verificável dos 35 obrigatórios, condicionais incluídos e autorização go/no-go. Perspectiva de execução: a sequência está clara; faltam capacidade comprovada, owners, candidato e aceites especializados. Não há `accumulated-context.md` disponível no repositório; a coerência foi conferida nos canônicos e no snapshot D-18.

Validação desta edição: leitura local, contagem da checklist, conferência SHA-256 e comparação dos ACs antes/depois, sem import/runtime. Lint/typecheck/test/build não foram executados: a raiz não possui `package.json` e os recortes M0/B0+B1 mantêm execução vedada sem novo gate, conforme D-18 §1. Esses gates permanecem obrigatórios para o release autorizado; a ausência de execução não é PASS nem dispensa.

## File List desta reconciliação

- **Único arquivo alterado:** `docs/stories/SAAS-07.story.md`.
- **Referências somente lidas:** D-18; `BETA-LAUNCH-CHECKLIST.md`; `OPEN-DECISIONS-REGISTER.md` (D-18 e direções); `IMPLEMENTATION-GOAL-TRACKER.md` (Onda 40); `BETA-OPERATIONS-RUNBOOK.md`; `BETA-USER-JOURNEYS.md`; canônicos de suporte, SLO, backup, incidente, termos/aviso e arquitetura em `outputs/financas-pessoais/docs/`.
- Evidências históricas e hashes em D-18/registro/tracker preservados; nenhuma fonte de aplicação alterada.

## File List planejada

- `docs/stories/SAAS-07.story.md`
- configuração operacional/flags/convites no pacote, caminhos finais a confirmar;
- suites E2E e evidências de browsers/aparelho físico;
- runbooks, checklist e registro go/no-go atualizados;
- artefatos de release/rollback sob autoridade DevOps.

## Change Log

| Data | Versão | Alteração | Responsável |
|---|---|---|---|
| 2026-10-15 | 0.1 | Backlog de operação e go/no-go criado. | River (@sm) |
| 2026-10-31 | 0.2 | Reconciliação documental D-18: 0/35 obrigatórios + sete condicionais, nove blockers high, subtasks/evidência/autoridade e drift histórico; Backlog, NO-GO e ACs preservados. | River (@sm) |

## Dev Agent Record

Implementação operacional não iniciada nesta story. Em 31/10/2026, River (@sm) realizou somente reconciliação documental local, com `apply_patch`, limitada ao arquivo da story. D-18 e checklist tiveram hashes conferidos; o hash histórico da story foi preservado acima. Nenhum convite, seleção de coorte, runtime, banco, rede, provider, teste de produto, deploy, publicação ou envio foi realizado. O hash final da revisão deve acompanhar o handoff fora do próprio arquivo para evitar autorreferência.

## QA Results

Auditoria independente D-18 de 31/10/2026: **NEEDS_WORK / NO-GO**, D-18 PENDENTE, nove blockers high, sem waiver. É inspeção de prontidão do snapshot histórico, não QA comportamental desta revisão ou aceite de candidato externo. QA operacional/release e AC1–12 continuam abertos. A reconciliação do SM reaplicou apenas o checklist de draft e validações documentais; não emitiu novo veredito QA. Estado atual da beta externa: **NO-GO**.
