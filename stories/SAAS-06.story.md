# Story SAAS-06 — Segurança, observabilidade e continuidade operacional

## Status

Draft

Reconciliação documental em 31/10/2026: controles e runbooks estão documentados e a substory D-08/M0 está `Done` exclusivamente como `SOURCE_PREPARED_NOT_EXECUTED / APPROVED_STATIC_ONLY`. Esse avanço de preparação não fecha nenhum dos 12 ACs operacionais desta story. Owners, ambientes, backup independente, baseline, SLO/RTO/RPO, alertas e exercícios permanecem pendentes; a beta externa permanece `NO-GO`.

As auditorias Architecture e Operations classificam M1 executável como `NEEDS_WORK / NOT READY`. O pacote M1P recebeu `APPROVED_FOR_OWNER_DIRECTION_ONLY`: aguarda escolha explícita `D08-M1P:1/2/3`, vinculada ao caminho e hash integral apresentados ao owner. Nenhuma opção foi selecionada; nenhuma preparação M1P ou execução M1/M2 está autorizada por esta reconciliação.

## Executor Assignment

```yaml
executor: "@dev"
quality_gate: "@architect"
quality_gate_tools:
  - threat-model-and-security-operations-review
  - observability-redaction-tests
  - backup-restore-rehearsal
  - incident-and-dr-tabletop
  - npm-quality-gates
```

DevOps opera ambientes/secrets/alertas e publicação somente sob autorização; Security/Privacy revisam controles; `@qa` emite o veredito final.

## Story

**Como** responsável pela operação da beta do Fôlego,
**quero** controles de segurança, telemetria sanitizada, backup/restore e resposta a incidentes exercitados,
**para** detectar, conter e recuperar falhas sem misturar contas, perder dados silenciosamente ou expor conteúdo financeiro.

## Contexto e valor

SAAS-06 transforma threat model e documentos operacionais em capacidades testáveis. Define o método para medir SLO/RTO/RPO e capacidade, sem inventar metas. Mantém degradação segura por componente e liga incidentes a evidência, comunicação e recuperação.

O recorte M0 preparou contratos, collector, adapter injetado, fixtures/oráculos A/B, schema, protocolo não executável e 33 declarações de testes-fonte. Oito achados especializados foram resolvidos estaticamente. Import-inert continua uma avaliação textual: não houve import, teste, medição ou PASS comportamental. O protocolo conserva `authorization: pending` e `executable: false`; o dispatcher recusa `run-local`/`summarize`. A conclusão restrita está refletida nas subtarefas de preparação das Tasks 2 e 6, mantendo todas as tasks operacionais abertas.

[Source: `docs/stories/SAAS-06-D08-M0.story.md#status`]
[Source: `outputs/financas-pessoais/qa/IMPLEMENTATION-GOAL-TRACKER.md#onda-51--revisões-especializadas-e-endurecimento-d08-m0-31102026`]
[Source: `outputs/financas-pessoais/qa/IMPLEMENTATION-GOAL-TRACKER.md#onda-52--auditorias-e-pacote-owner-only-d08-m1p-31102026`]
[Source: `outputs/financas-pessoais/docs/OPEN-DECISIONS-REGISTER.md#evidência-de-preparação-de-decisão--d-08m1p`]

[Source: `outputs/financas-pessoais/docs/SECURITY-OPERATIONS.md#rotinas`]
[Source: `outputs/financas-pessoais/docs/INCIDENT-RESPONSE-PLAN.md#ciclo-de-resposta`]
[Source: `outputs/financas-pessoais/docs/BACKUP-RESTORE-RUNBOOK.md#critérios-de-aprovação`]
[Source: `outputs/financas-pessoais/docs/SLO-CAPACITY-PLAN.md#gate-antes-da-beta-externa`]

## Rastreabilidade de requisitos

| Requisito | Cobertura nesta story |
|---|---|
| FR-038, FR-052–FR-055 | Auditoria mínima, CLI operacional e regras server-side. |
| NFR-001–NFR-013 | Isolamento, sessão, borda, secrets, logs, consistência, backup/SLO e jobs. |
| NFR-018–NFR-025 | Capacidade, limites, gates, correlation ID, ambientes, alertas/runbooks. |
| NFR-026–NFR-029 | Inventário, auditoria e fornecedores na operação. |
| NFR-030–NFR-036 | Controles adicionais aplicáveis quando WhatsApp for ativado. |
| CON-001, CON-008–CON-014 | Piloto preservado, PWA/CLI first, monólito e nenhuma meta inventada. |

## Acceptance Criteria

`SAAS-ARCHITECTURE.md` registra este pacote como candidato, não como epic com AC numerados. Os critérios abaixo derivam dos requisitos identificados do PRD e dos runbooks citados; nenhum AC de epic existente foi reescrito.

1. **CLI first e health operacional.** CLI autenticada executa preflight de ambiente, estado de backup, verificação de restore, consulta sanitizada de auditoria/jobs e coleta de evidência sem conteúdo financeiro ou segredos. Health/readiness distinguem dependências sem revelar configuração. *(FR-052–FR-055, NFR-006, NFR-023, CON-011)*
2. **Controles de borda e abuso.** APIs aplicam autenticação/autorização, origem/CSRF, método/content type, schema/tamanho, timeout, rate limit e mensagens neutras conforme threat model. Testes A/B, forged input, replay e enumeração passam. *(NFR-001–NFR-008)*
3. **Secrets e acessos.** Inventário por ambiente registra owner/escopo/rotação sem valor; nenhum secret aparece em Git, bundle, backup, ticket, chat ou telemetria. Acesso administrativo usa privilégio mínimo, sessão revogável, ação auditada e autenticação recente quando exigida. *(NFR-004–NFR-006, NFR-024)*
4. **Gestão de vulnerabilidade.** Fonte, dependências e artefato são avaliados por release. CRITICAL bloqueia; HIGH exige decisão Architect/QA; exceções registram superfície, mitigação, expiração e aprovadores. Advisories residuais são reavaliados quando runtime/lockfile/entradas mudam. *(NFR-021–NFR-022)*
5. **Telemetria sanitizada.** Logs/métricas/traces usam correlation ID, rota normalizada, estado, duração, código e IDs pseudonimizados; varredura prova ausência de email, subject, token, snapshot, saldo, mídia, transcrição, cartão e payload externo bruto. *(FR-038, NFR-006, NFR-023)*
6. **SLIs e baseline.** Instrumentação mede jornadas definidas em ambiente representativo com dados sintéticos e método reproduzível. Metas, janelas, owners, alertas, RTO/RPO e capacidade só entram após medição e aprovação; campos pendentes não viram defaults. *(NFR-012, NFR-018–NFR-020, CON-014)*
7. **Backup independente.** Mecanismo separado do banco operacional protege os conjuntos aprovados, registra versão/hash/resultado e valida integridade. Agenda, retenção, chaves e destino são configurados somente após decisões de privacidade, risco e capacidade. *(NFR-005, NFR-011–NFR-012, NFR-026)*
8. **Restore exercitado.** Em ambiente isolado, restore verifica schema, FKs, contagens, hashes, A/B, current/history/receipts, CAS, ledger, tombstones/exclusões e ausência de replay externo. Duração e perda observada alimentam RTO/RPO; conta excluída não reaparece. *(NFR-009–NFR-012, NFR-027)*
9. **Incidente operável.** Processo detecta/declara, contém, investiga, recupera, comunica e encerra com papéis e linha do tempo. Exercícios cobrem acesso entre contas, banco perdido, secret exposto, webhook duplicado, provedor indisponível, privacy request e comunicação com incerteza. *(NFR-011–NFR-013, NFR-023–NFR-029)*
10. **Continuidade e degradação.** Falha de identidade não cria fallback inseguro; falha do banco preserva cópia/pendência; integração externa não bloqueia PWA/CLI; billing não muda entitlement sem evento conciliado; WhatsApp não confirma proposta durante falha. *(NFR-013, NFR-019–NFR-020)*
11. **Separação de ambientes e release.** Dev, staging e beta/produção têm dados, chaves, filas e configuração separados. Cada release passa lint, typecheck, testes, build, revisão de migration/artefato, smoke e rollback compatível. *(NFR-021–NFR-025)*
12. **Gate honesto.** Beta externa permanece NO-GO até owners/substitutos, ferramentas/canais, alertas, backup, restore, baseline, SLO/RTO/RPO, capacidade, exercícios e parecer QA estarem registrados. *(NFR-012, NFR-025, CON-014)*

A ordem constitucional permanece **CLI first → observabilidade → UI por último**; dashboards apenas observam estados aprovados e não substituem comandos, runbooks ou decisões de incidente.

## Scope

### Inclui

- hardening transversal, secrets/acessos e vulnerabilidades;
- logs, métricas, traces, health/readiness e alertas;
- backup independente, restore, continuidade e DR;
- incident response, exercícios e evidência sanitizada;
- baseline/método de SLO/capacidade.

### Fora de escopo

- inventar SLO/RTO/RPO, custos ou frequência;
- ativar fornecedor/produção ou publicar;
- substituir stories funcionais de identidade, privacidade, banco, billing ou WhatsApp;
- declarar segurança ampla com apenas testes unitários.

## Dependências e gates

- SAAS-01 como baseline; threat model atualizado por cada integração.
- Decisões de privacidade/retenção da SAAS-03.
- Ambientes e operação DevOps autorizados; owners, substitutos e ferramentas definidos.
- QA sem blocker/critical e exercícios documentados antes de SAAS-07.
- M1 depende de mecanismos concretos de loader/runner/composição, agenda independente e origem verificável de observações, schema/format efetivo, ambiente/toolchain/recursos atestados, operador/substituto, contenção/watchdog/cleanup, política da evidência e receipt externo novo. As duas auditorias registram sete bloqueadores cada (`M1-ARCH-01–07` e `OPS-M1-01–07`); nenhum foi fechado operacionalmente pela preparação.
- M1P oferece somente direção: `D08-M1P:1` propõe nova substory e fontes import-inert; `D08-M1P:2` defere; `D08-M1P:3` pede refino documental. Opção 1 exige escolha humana própria antes da substory/fontes e retorno posterior ao owner por hash. A recomendação do PO e o parecer QA não selecionam opção, não autorizam M1/M2 e não aprovam metas ou beta.

[Source: `outputs/financas-pessoais/qa/SAAS-06-D08-M1-ARCHITECTURE-READINESS-AUDIT-2026-10-31.md#3-bloqueadores-para-ready_for_owner_packet`]
[Source: `outputs/financas-pessoais/qa/SAAS-06-D08-M1-OPERATIONS-READINESS-AUDIT-2026-10-31.md#2-achados-que-bloqueiam-o-pacote-executável`]
[Source: `outputs/financas-pessoais/qa/SAAS-06-D08-M1-SOURCE-PREPARATION-OWNER-DIRECTION-PACKET-2026-10-31.md#2-escolhas-exclusivas-do-owner`]

## Tasks / Subtasks

- [ ] **Task 1 — Atualizar threat model e preflight CLI** (AC: 1–3)
  - [ ] Materializar/revisar controles e preflight autenticado e produzir evidência operacional autorizada; o entrypoint M0 inerte não cumpre este AC.
- [ ] **Task 2 — Implementar telemetria/redaction/alertas** (AC: 5, 6)
  - [x] Preparação D-08/M0: contratos/collector, redaction allowlisted, fixtures/oráculos, schema e fontes negativas revisados estaticamente no freeze final, conforme substory e QA especializado; estado `SOURCE_PREPARED_NOT_EXECUTED`.
  - [ ] Integrar e verificar telemetria/redaction em runtime sob autorização própria; comprovar origem/correlação e ausência de conteúdo proibido.
  - [ ] Definir owners e ativar/verificar alertas, ack e escalonamento após medição e aprovação.
- [ ] **Task 3 — Implantar backup independente e restore isolado** (AC: 7, 8)
  - [ ] Decidir/configurar mecanismo independente e exercitar restore isolado com hashes, A/B e exclusões; nenhum backup/restore foi executado no M0.
- [ ] **Task 4 — Implementar rotinas de vulnerabilidade/release** (AC: 4, 11)
  - [ ] Avaliar fonte/dependências/artefato e executar gates/release autorizados com riscos residuais registrados.
- [ ] **Task 5 — Exercitar incidente e continuidade** (AC: 9, 10)
  - [ ] Nomear papéis/canais e exercitar falhas, contenção, recuperação e comunicação em ambiente autorizado.
- [ ] **Task 6 — Medir baseline e aprovar metas** (AC: 6, 12)
  - [x] Preparação D-08/M0 concluída source-only: protocolo `pending`/não executável, método/denominadores e 33 declarações de testes-fonte; revisão especializada final e QA `PASS_STATIC / APPROVED_STATIC_ONLY`, sem baseline.
  - [ ] Registrar escolha owner sobre M1P e, somente se opção 1 válida, preparar/revisar nova substory/fontes e retornar com hashes; nenhuma opção escolhida no estado atual.
  - [ ] Resolver bloqueadores Architecture/Operations e concretizar pacote executável próprio antes de pedir autorização M1; M1 continua `NOT READY`.
  - [ ] Obter autorização própria e medir baseline; M2 representativo, SLO/RTO/RPO, capacidade/custo e metas exigem gates/decisões posteriores.
- [ ] **Task 7 — Executar gates e registrar riscos residuais** (AC: 11, 12)
  - [ ] Resolver governança/escopo dos gates globais e executar somente comandos/efeitos autorizados; registrar QA operacional independente antes de qualquer aceite global.

## Dev Notes

- Logs permitem correlation ID, rota, status, duração e ID pseudonimizado; proíbem conteúdo financeiro, identidade externa e segredos. [Source: `outputs/financas-pessoais/docs/SAAS-THREAT-MODEL.md#privacidade-nos-logs`]
- Backup comum não inclui secrets/tokens e precisa ser independente do banco operacional. [Source: `outputs/financas-pessoais/docs/BACKUP-RESTORE-RUNBOOK.md#objetivo-e-limites`]
- RTO/RPO são medidos antes de aprovação; o documento não fornece valores. [Source: `outputs/financas-pessoais/docs/BUSINESS-CONTINUITY-DISASTER-RECOVERY.md#rto-e-rpo`]
- Segurança classifica CRITICAL/HIGH/MEDIUM e proíbe `audit fix --force` sem revisão. [Source: `outputs/financas-pessoais/docs/SECURITY-OPERATIONS.md#gestão-de-vulnerabilidade`]
- Não há `accumulated-context.md`; fontes canônicas e SAAS-01 foram usadas para coerência.

## Security and QA

- Testes por rota/repositório e dois contextos autenticados; fault injection e replay.
- Restore isolado com hashes/contagens/tombstones e integrações desligadas.
- Scans de fonte/dependência/artefato/secrets e amostra de logs.
- Exercício de mesa e técnico; evidência local/staging/produção separada.
- `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`; parecer QA formal.

Nesta reconciliação, todos os gates executáveis permanecem **não executados e pendentes**, sem PASS, skip ou waiver. A auditoria Operations (§5) identifica que `npm test` global inclui wrapper/lock e suites com backup, restore e migrations, fora do boundary source-only. Testes focalizados candidatos não substituem gates globais e também não estão autorizados. Esta atualização usa somente leitura/busca textual, hash e patch documental.

## 🤖 CodeRabbit Integration

> **CodeRabbit Integration**: Aplicável à revisão do PR
>
> A revisão via CLI segue o gate de DevOps da publicação. Revisões manuais e testes exigidos pela story continuam obrigatórios.

## [AUTO-DECISION]

- SLO/RTO/RPO? → Medir e aprovar; não preencher agora (reason: PRD proíbe números inventados).
- Frequência de backup/drill? → Pendente de risco/capacidade (reason: runbooks não aprovam cadência).
- Status? → Draft (reason: contrato operacional é claro, mas implementação/owners/ambientes/exercícios faltam).
- ClickUp? → Local apenas.
- Reconciliar progresso M0? → Somente subtarefas de preparação nas Tasks 2/6; manter Draft e ACs operacionais abertos (reason: revisão estática não prova execução).
- Escolher M1P ou liberar M1/M2? → Não; aguardar decisão própria do owner e gates concretos (reason: pacote atual é de direção source-only e M1 executável está NOT READY).

## Checklist da Story

- [x] Controles, operação, QA, escopo e gates rastreados.
- [x] CLI first e observabilidade explícitos.
- [x] Story-draft-checklist aplicada.
- [x] M0 source-only e pareceres especializados/QA finais vinculados sem promoção para runtime.
- [x] Estado M1/M1P reconciliado com registro D-08 e tracker Ondas 50–52; escolha owner pendente.
- [ ] ACs 1–12 operacionais comprovados e aceitos (nenhum fechado por M0).
- [ ] Owners, ambientes, backup e alertas ativos.
- [ ] Baseline, SLO/RTO/RPO e capacidade aprovados.
- [ ] Exercícios e parecer QA concluídos.

## Story Draft Validation

| Categoria | Status | Evidência ou lacuna |
|---|---|---|
| Goal & Context Clarity | PASS | Resultado operacional e limites claros. |
| Technical Implementation Guidance | PARTIAL | Runbooks e fontes M0 detalham invariantes; mecanismos executáveis, ambiente, pessoas e contenção M1 ainda bloqueantes. |
| Reference Effectiveness | PASS | Fontes operacionais citadas por seção. |
| Self-Containment | PASS | Controles, falhas e gates resumidos. |
| Testing Guidance | PASS | Segurança, restore, drills e release cobertos. |
| CodeRabbit Integration | Pendente na implementação | Registrar escopo, resultado e resolução dos achados na revisão do PR. |

**Assessment:** BLOCKED para desenvolvimento operacional/ativação e execução M1; `NOT READY`. Clareza documental: 9/10. Story-draft-checklist reaplicada nesta reconciliação: objetivo, contexto, referências, limites e verificação futura claros; owners/ambientes/mecanismos/autorizações/metas medidas/exercícios continuam pendentes. M0 tem aceite estático restrito; M1P está pronto somente para escolha de direção do owner. Esta avaliação SM não emite novo veredito QA nem declara runtime aprovado.

## File List

### Alteração desta reconciliação

- `docs/stories/SAAS-06.story.md`

### Entrega M0 existente — referência, sem edição nesta reconciliação

Caminhos relativos a `outputs/financas-pessoais/`, além da substory `docs/stories/SAAS-06-D08-M0.story.md`:

- `scripts/saas06-measurement.ts`
- `scripts/saas06-measurement/contracts.ts`
- `scripts/saas06-measurement/collector.ts`
- `scripts/saas06-measurement/fixtures.ts`
- `scripts/saas06-measurement/local-adapter.ts`
- `scripts/saas06-measurement/result.schema.json`
- `scripts/saas06-measurement/protocol-m1.proposed.json`
- `tests/saas06-measurement-contract.test.ts` (fonte não executada)
- `tests/saas06-measurement-oracles.test.ts` (fonte não executada)
- `tests/saas06-measurement-import-inert.test.ts` (fonte não executada)
- `qa/SAAS-06-D08-M0-IMPLEMENTATION-REVIEW.md` (manifesto Dev histórico)
- Pareceres finais M0, auditorias M1 e pacote/QA M1P identificados na tabela de hashes abaixo; todos somente leitura nesta reconciliação.

### Planejada — pendente de decisões e escopo próprios

- módulos CLI/observabilidade/health/security do pacote, caminhos finais a confirmar;
- configuração de backup/alertas/ambientes sob autoridade DevOps;
- suites de isolamento, redaction, fault injection e restore;
- evidências/runbooks atualizados de segurança, incidente, continuidade e SLO.

## Change Log

| Data | Versão | Alteração | Responsável |
|---|---|---|---|
| 2026-10-15 | 0.1 | Draft criado a partir dos runbooks operacionais. | River (@sm) |
| 2026-10-31 | 0.2 | Reconciliado M0 source-only nas Tasks 2/6, pareceres finais, bloqueadores M1 e escolha M1P pendente; checklist, File List e registros atualizados sem fechar AC operacional ou alterar Draft. | River (@sm) |

## Dev Agent Record

Implementação operacional global não iniciada por este recorte. A implementação de preparação pertence à substory M0 `Done` somente como `SOURCE_PREPARED_NOT_EXECUTED / APPROVED_STATIC_ONLY`; 33 declarações de testes-fonte foram preparadas, nenhuma executada. Esta reconciliação é trabalho documental SM, sem fonte de aplicação alterada.

### Evidências e hashes da reconciliação

SHA-256 recalculados localmente em 31/10/2026. `Q/` significa `outputs/financas-pessoais/qa/`. Hash identifica bytes, não autorização, autoria ou execução; o freeze técnico M0 é atribuído ao manifesto QA final, sem nova revisão integral de fontes pelo SM.

| Artefato | SHA-256 | Alcance |
|---|---|---|
| `docs/stories/SAAS-06-D08-M0.story.md` | `383e8c29d63e1f3dd4004cd29ce67ca06c0f8a17e7ffea2df19dd7ba42e0b41f` | Done restrito a M0 estático. |
| `Q/SAAS-06-D08-M0-ARCH-SECURITY-PRIVACY-FINAL-REVIEW-2026-10-31.md` | `e8e610d844f5dc353223aa7736e4467c033f2466632cabe935489a1f3ca33cf5` | APPROVED_STATIC final. |
| `Q/SAAS-06-D08-M0-DATA-FIXES-REVIEW-2026-10-31.md` | `1e9668d07f2cb5ff417d4034ac295275897b7e8d241d2630485155448f6c743f` | APPROVED_STATIC no freeze intermediário. |
| `Q/SAAS-06-D08-M0-SPECIALIST-FIXES-FINAL-QA-REVIEW-2026-10-31.md` | `d930e27e6a3f0ad3999ba6a28b9208922d433c627e32736fd1b98144febfa672` | PASS_STATIC / APPROVED_STATIC_ONLY final. |
| `Q/SAAS-06-D08-M1-ARCHITECTURE-READINESS-AUDIT-2026-10-31.md` | `eb34e172562ca1e9395a58e331ffb5ec540ffcf9239e48ceb4009b738aa578b8` | NEEDS_WORK; M1-ARCH-01–07. |
| `Q/SAAS-06-D08-M1-OPERATIONS-READINESS-AUDIT-2026-10-31.md` | `fb1491049f03d8c659560d0392921b3fe335c04ee3c7c4b5ed18df7c5a4833cb` | NEEDS_WORK; OPS-M1-01–07. |
| `Q/SAAS-06-D08-M1-SOURCE-PREPARATION-OWNER-DIRECTION-PACKET-2026-10-31.md` | `4072b11b95963e5a4086e8d645d27e71e6882bc3c40059031827899daa6f0079` | DECISION_READY de direção; escolha pendente. |
| `Q/SAAS-06-D08-M1-SOURCE-PREPARATION-PACKET-QA-REVIEW-2026-10-31.md` | `1794620054846330cae42773d9a3edc1e693fb827b3db9223ce08fcee411f80c` | APPROVED_FOR_OWNER_DIRECTION_ONLY. |

Data revisou dois hashes intermediários de contracts/teste de contrato; Architect e QA finais consolidaram o delta posterior ASP-M0-04. O aceite Data não é reatribuído aos dois bytes finais. Os pareceres/manifestos históricos permanecem preservados. A referência à SAAS-06 com hash `7722e3350e5e559362ce0bb5b6d03f9c9749c0e9f4f0bc6b33150fca54c08633` nos pacotes históricos identifica a versão anterior a esta reconciliação; não representa os novos bytes. Mudança material requer análise de drift antes de reutilizar aceite por hash.

### Método e limites

Leitura/busca textual local, estado/histórico Git somente leitura, SHA-256 e `apply_patch` somente nesta story. `.Codex/commands/AIOX/agents/sm.md`, `.aiox/gotchas.json` e `accumulated-context.md` não foram localizados; persona canônica SM e artefatos citados sustentam a coerência, sem inventar contexto. Nenhum import, runtime, lint/typecheck/test/build, rede, ambiente operacional, provider, banco ou dado real foi executado/acessado por esta reconciliação.

## QA Results

Pareceres existentes, sem novo veredito QA nesta atualização SM:

- M0 especializado final: `PASS_STATIC / APPROVED_STATIC_ONLY`, sem must-fix remanescente no recorte; oito achados especializados resolvidos estaticamente. Task 6 da substory concluída documentalmente. Não é parecer jurídico, aprovação de tratamento real ou PASS comportamental.
- M1: Architecture/Operations `NEEDS_WORK`; executável `NOT READY`, sem autorização.
- Pacote M1P: `APPROVED_FOR_OWNER_DIRECTION_ONLY`, zero must-fix documental; não aprova fontes futuras, não escolhe opção e não concede execução.

Os hashes dos objetos estão na tabela acima. QA operacional de SAAS-06, gates globais, medição, backup/restore, alertas, drills e recuperação continuam pendentes. Nenhum dos ACs 1–12 é fechado por esses pareceres; SAAS-06 e D-08 permanecem abertos, beta `NO-GO`.
