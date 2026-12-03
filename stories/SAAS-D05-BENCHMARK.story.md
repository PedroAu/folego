# Story SAAS-D05-BENCHMARK — Preparar benchmark D1 versus PostgreSQL sem execução

## Status

Done

`Done` exclusivamente para B0+B1 em estado
`SOURCE_PREPARED_NOT_EXECUTED / APPROVED_STATIC_ONLY`. Lint, typecheck, testes,
build, runtime/import, engines, benchmark, B2, B3, B4 e a decisão D-05 continuam
abertos e não recebem PASS ou waiver.

Autorização do owner registrada em 30/10/2026 para a opção 1 do pacote D-05: **B0+B1 exclusivamente**. Esta story autoriza preparação documental, fontes, SQL de ensaio e fontes de testes import-inert; não autoriza instalar, importar, executar, conectar ou selecionar banco.

## Executor Assignment

```yaml
executor: "@dev"
quality_gate: "@qa"
quality_gate_tools:
  - architect-and-data-contract-review
  - static-sql-and-transaction-review
  - import-tree-and-capability-scan
  - schema-redaction-and-source-manifest-review
```

Architect e Data Engineer revisam portas, transações, SQL, compatibilidade e oráculos; DevOps e Security revisam boundary futuro sem operar recursos; QA emite o veredito independente. Nenhuma revisão escolhe fornecedor ou libera B2/B3/B4.

## Story

**Como** owner do Fôlego avaliando a persistência SaaS,
**quero** preparar fontes comparáveis para D1 e PostgreSQL sem conectá-las ou executá-las,
**para** que um futuro benchmark autorizado compare integridade, portabilidade, custo e operação sem colocar dados, piloto ou infraestrutura em risco.

## Contexto e valor

D-05 permanece aberta: D1 é o baseline atual, enquanto Supabase e Neon são somente representantes PostgreSQL pesquisados, não selecionados. O owner autorizou B0+B1 após auditoria, pesquisa oficial e pareceres QA. O valor desta story é materializar contratos, adapters por transporte injetado, SQL sintético, fixtures, oráculos e fontes de testes. A entrega termina em `SOURCE_PREPARED_NOT_EXECUTED`; ela não prova engine, rede, transação real, capacidade, custo, DR ou escolha de banco.

- [Source: `outputs/financas-pessoais/qa/SAAS-D05-BENCHMARK-AUTHORIZATION-PACKET.md#3-fases-e-autorizações-independentes`]
- [Source: `outputs/financas-pessoais/qa/SAAS-D05-BENCHMARK-AUTHORIZATION-PACKET.md#4-file-list-proposta-para-a-opção-1`]
- [Source: `outputs/financas-pessoais/qa/SAAS-D05-BENCHMARK-PACKET-QA-REVIEW.md#2-verificações-para-apresentação-ao-owner`]
- [Source: `docs/stories/SAAS-01.story.md#acceptance-criteria`]
- [Source: `docs/stories/SAAS-06.story.md#acceptance-criteria`]

## Authorization Boundary

### Autorizado nesta story

- B0: story, README, protocolo, template de autorização futura, schema e skeleton import-inert;
- B1: fontes de contratos/harness/adapters/SQL/fixtures/cenários/oráculos/testes e revisão estática;
- leitura, escrita e hash locais somente na story e no subtree exclusivo da allowlist;
- revisão estática de SQL, transações, imports, redaction, schemas, manifests e gates.

### Expressamente proibido

- dependências, `npm`, lint, typecheck, testes, build, import experimental, execução, CLI, main, processo ou servidor;
- abrir DB local/remoto, aplicar SQL/DDL/migration, instanciar driver, conectar D1/PostgreSQL/Hyperdrive/Supabase/Neon ou acessar rede;
- credenciais, `.env`, `process.env`, login de provider, connection string, token, role real, sandbox ou dado real;
- alterar `package.json`, lockfile, CI, Wrangler/Hyperdrive/Drizzle, flags/runtime, app/server/db/schema/migrations produtivos, bindings ou writer atual;
- benchmark, fault injection executado, export/import, backup/restore, DR, migração, cutover, rollback cross-engine, deploy, push ou PR;
- criar `runs/`, resultados fictícios, PASS de engine, custo zero, capacidade, SLO/RTO/RPO, ADR ou seleção de fornecedor.

B2, B3 e B4 exigem novas autorizações independentes. B3 também é necessário para executar os próprios testes e quality gates preparados aqui. H6, conta gratuita, catálogo de fornecedor, manifesto ou flag não concedem autoridade.

## Acceptance Criteria

1. **Allowlist exclusiva e estado honesto.** Somente a story e os 22 arquivos do subtree `outputs/financas-pessoais/qa/saas-d05-benchmark-preparation/` são criados/alterados. Handoff e manifesto declaram `SOURCE_PREPARED_NOT_EXECUTED`; nenhum resultado de run existe. *(CON-001, CON-011–014)*
2. **Boundary import-inert.** Harness, adapters, factories e constructors não contêm shebang, main/auto-run, listener, hook, watcher, cron, subprocesso, import dinâmico, env discovery, avaliação/aplicação de SQL, abertura de arquivo operacional, socket, rede ou DB. *(SAAS-06 AC1, AC3, AC11)*
3. **Portas injetadas e ownership server-side.** São materializadas `BenchmarkPlan`, `PersistenceAdapter`, `D1Transport`, `PostgresTransport`, `InspectionPort`, `FaultSchedule`, `Clock/IdSource` e `EvidenceSink`. Nenhum SDK/driver/binding é importado; `account_id` não vem de request/caller real. *(SAAS-01 AC3–5, AC9)*
4. **Semântica transacional preservada.** O desenho D1 mantém batch atômico/ordenado; o desenho PostgreSQL exige BEGIN/COMMIT/ROLLBACK no mesmo client, queries parametrizadas, erro abortivo, cancel/release e classificação de commit incerto. Retry nunca gera mutation ID novo automaticamente. *(SAAS-01 AC5–8; NFR-009–010)*
5. **Portabilidade SQL explícita.** Templates/DDL sintéticos tratam binds, RETURNING/row count do receipt, constraints, JSON/data/hash, bytes originais, FK sidecar, safe integers, collation/keyset, journal/schema e limiter. Nenhum SQL é aplicado nem adicionado às migrations produtivas. *(SAAS-01 AC2, AC5–7)*
6. **Oráculos independentes antes de performance.** Cenários cobrem provisionamento concorrente, A/B, CAS same/cross-account, replay igual/divergente/podado, sidecar, shadow ON/OFF, fences/generation, falha parcial, commit sem resposta, restore, migração/rollback lógico e DR futuro `NOT_MEASURED`. Esperado deriva do contrato/estado antes-depois, não de cópia do algoritmo observado. *(SAAS-01 AC3, AC5–9)*
7. **Workload candidato sem extrapolação.** Fixtures sintéticas determinísticas registram A/B, dois participantes, retenção 51, limites 1.048.576/1.048.577 bytes, shadow ON/OFF e células separadas. Mix, pacing, escala, N de receipts, duração e DR permanecem `PENDING`; 111 requests históricos não viram default. *(SAAS-06 AC6–8, AC12)*
8. **Schema de resultado e autorização futura fechados.** `result.schema.json` e `contracts.ts` explicitam allowlists/limites, partições/equações, nulidade por causa, condições de PASS por célula, população de percentis e vínculo tentativa/operação/evidência. Template nasce não concedido e não permite autoautorização. *(SAAS-06 AC3, AC5–6, AC12; checkpoint QA)*
9. **Cache, segurança e fornecedores continuam pendentes.** Fontes representam D1 baseline e PostgreSQL sem selecionar Supabase/Neon. Cache Hyperdrive fica desabilitado como requisito da futura célula base para autoridade/ledger/receipts/financeiro, mas nenhuma configuração é alterada. TLS, roles, endpoint, plano, região, custo e limites permanecem `PENDING`. *(SAAS-06 AC3, AC6, AC10–12)*
10. **Fontes de testes sem falso verde.** Quatro fontes cobrem contrato de adapters, import-inert, equivalência/oráculos e redaction. Elas não são executadas; doubles não provam batch/rollback/commit/isolamento de rede/engine. Unsupported ou ausente nunca vira PASS/SKIP aprovado. *(SAAS-06 AC4, AC11–12)*
11. **Revisão especializada e preservação.** Architect/Data, DevOps/Security e QA registram revisão estática, hashes, links, drift, achados e gates. Nenhum arquivo alheio é revertido; conflito de ownership ou necessidade fora da allowlist interrompe o trabalho sem reset/clean. *(CON-001, CON-014)*
12. **Nenhuma decisão D-05 por inferência.** A entrega não resolve D-05, não escolhe banco, não aprova beta/escala, não fecha SAAS-01/06 e não promove B2/B3/B4. O próximo pedido deve trazer ambiente, comandos, budgets, operador, rede, cleanup e autorização novos. *(SAAS-06 AC12)*

## Tasks / Subtasks

- [x] **Task 1 — Preparar B0: boundary, protocolo e schemas** (AC: 1–3, 7–9, 12)
  - [x] Confirmar exclusividade/ausência dos 22 destinos e registrar ownership.
  - [x] Criar README, protocolo e mapa das portas/gates.
  - [x] Criar template de autorização não concedida e schema fechado sem resultado.
  - [x] Congelar source manifest inicial e proibições de B2/B3/B4.
- [x] **Task 2 — Materializar contratos e harness import-inert** (AC: 2–4, 8)
  - [x] Definir planos, adapters, transportes, inspeção, falhas, clock/IDs e evidence sink.
  - [x] Implementar funções exportadas sem main, auto-run ou abertura de recurso.
  - [x] Modelar commit incerto, cancel/release e estados unsupported/not measured.
- [x] **Task 3 — Preparar adapters e SQL D1/PostgreSQL** (AC: 3–5, 9)
  - [x] Implementar traduções somente por transportes injetados e SQL parametrizado.
  - [x] Preparar DDL sintético e matriz de correspondência separada do produto.
  - [x] Data Engineer revisar transação, constraints, bytes/hashes, ordering e limiter.
- [x] **Task 4 — Implementar fixtures, cenários e oráculos** (AC: 6–7)
  - [x] Criar fixtures A/B determinísticas e agendas de concorrência/falha.
  - [x] Cobrir todos os oráculos financeiros e hard failures do pacote.
  - [x] Separar esperado/observado e marcar capacidades ausentes honestamente.
- [x] **Task 5 — Preparar fontes de testes, sem executá-las** (AC: 2–10)
  - [x] Escrever contratos de adapter e import-inert.
  - [x] Escrever equivalência/oráculos, incluindo commit sem resposta e fences.
  - [x] Escrever redaction/allowlists e checkpoint semântico do schema.
- [x] **Task 6 — Revisar B0 antes de consolidar B1** (AC: 8–11)
  - [x] Architect/Data revisar contratos/SQL/oráculos/drift.
  - [x] DevOps/Security revisar ausência de secrets, egress e capacidades autônomas.
  - [x] Corrigir must-fix apenas dentro da allowlist; fora dela, parar e reabrir escopo.
- [x] **Task 7 — Handoff source-only e QA independente** (AC: 1, 10–12)
  - [x] Gerar source manifest final com hashes/links e File List efetiva.
  - [x] Registrar revisão estática, riscos, lacunas e gates não executados.
  - [x] Atualizar apenas seções permitidas desta story sem alegar PASS comportamental.

## Implementation File Allowlist

Prefixo `D05/` = `outputs/financas-pessoais/qa/saas-d05-benchmark-preparation/`. Além desta story, somente os 22 caminhos abaixo podem ser criados/alterados.

1. `D05/README.md`
2. `D05/protocol.md`
3. `D05/run-authorization.template.json`
4. `D05/result.schema.json`
5. `D05/src/contracts.ts`
6. `D05/src/harness.ts`
7. `D05/src/adapters/d1.ts`
8. `D05/src/adapters/postgres.ts`
9. `D05/src/sql/d1.ts`
10. `D05/src/sql/postgres.ts`
11. `D05/sql/README.md`
12. `D05/sql/d1-synthetic.sql`
13. `D05/sql/postgres-synthetic.sql`
14. `D05/src/fixtures.ts`
15. `D05/src/scenarios.ts`
16. `D05/src/oracles.ts`
17. `D05/tests/adapter-contract.test.ts`
18. `D05/tests/import-inert.test.ts`
19. `D05/tests/equivalence.test.ts`
20. `D05/tests/redaction.test.ts`
21. `D05/SOURCE-REVIEW.md`
22. `D05/source-manifest.json`

## Dev Notes

### Portas e transações

`D1Transport` é D1-shaped e injetado; não importa `cloudflare:workers`, `env.DB` ou `db/index.ts`. `PostgresTransport` usa lease de um único client por transação, query parametrizada e lifecycle explícito; não importa `pg` nem aceita connection string. `InspectionPort` observa estado sanitizado independentemente do retorno do adapter. `FaultSchedule` inclui commit confirmado no engine com resposta descartada. [Source: `outputs/financas-pessoais/qa/SAAS-D05-BENCHMARK-AUTHORIZATION-PACKET.md#5-interfaces-e-boundary-do-harness`]

### Invariantes financeiros

Confusão de conta, perda silenciosa, partial commit, duplicação, hash alterado ou prova stale são hard failure sem error budget. Receipt podado não pode ressuscitar efeito; sidecar só nasce para receipt novo; shadow ON/OFF usam massas separadas; suspensão/fence considera ordem real da corrida; commit sem resposta é resolvido pelo receipt original. [Source: `outputs/financas-pessoais/qa/SAAS-D05-BENCHMARK-AUTHORIZATION-PACKET.md#7-oráculos-comuns-obrigatórios-antes-de-velocidade`]

### Comparabilidade futura

Resultado futuro usa `saas-d05-result/v1`, provenance completa, planejado versus observado e outcomes `NOT_RUN|BLOCKED|PASS|FAIL|ABORTED|INCONCLUSIVE`. Percentis futuros usam `ceil(p*N)` com N/unidade/população explícitos; cold/warm, shadow, cache, réplica, rota e observer não são misturados. Nada disso autoriza execução agora. [Source: `outputs/financas-pessoais/qa/SAAS-D05-BENCHMARK-AUTHORIZATION-PACKET.md#9-protocolo-de-resultado-e-comparabilidade`]

### Checkpoint QA obrigatório

O schema concreto deve explicitar allowlist/limites, equações de contagem, nulidade por causa, PASS por célula, população de percentis e vínculo tentativa/operação/correlation/evidência. Esperado/observado deve persistir prova sanitizada sem campos livres de snapshot, segredo ou payload. Editar o template de autorização não concede gate. [Source: `outputs/financas-pessoais/qa/SAAS-D05-BENCHMARK-PACKET-QA-REVIEW.md#4-must-fix-e-detalhamento-futuro`]

### Project Structure Notes

O subtree exclusivo e os caminhos reproduzem literalmente a File List aprovada. A story não edita SAAS-01/06 nem canônicos. Não há `accumulated-context.md` no workspace; coerência foi verificada contra as stories SAAS-01/06, pacote e parecer QA. [AUTO-DECISION] ClickUp não sincronizado → entrega local somente (reason: missão restringe escrita aos dois arquivos e não disponibiliza integração ClickUp).

## Testing

B0+B1 preparam fontes; **nenhuma é executada**. Lint, typecheck, testes, build e import permanecem pendentes de B3 com autorização por comando/ambiente/artefato/orçamento. Ausência de execução não é PASS, skip ou waiver.

- `adapter-contract.test.ts`: contrato/erros/lifecycle dos transportes injetados.
- `import-inert.test.ts`: ausência de efeitos ao importar/fabricar instâncias.
- `equivalence.test.ts`: oráculos D1/PostgreSQL e estados antes/depois.
- `redaction.test.ts`: allowlist, sentinelas, schema e ausência de payload/segredo.
- Revisão estática: buscar `pg`, cloud bindings, env discovery, sockets/fetch, spawn, fs operacional, dynamic import, eval SQL, main/auto-run e wiring produtivo.

[Source: `outputs/financas-pessoais/qa/SAAS-D05-BENCHMARK-AUTHORIZATION-PACKET.md#13-critérios-de-entrega-b0b1-e-próximos-responsáveis`]

## 🤖 CodeRabbit Integration

> **CodeRabbit Integration**: Disabled for this authorization boundary
>
> Nenhum serviço externo, comando ou import é autorizado em B0+B1. CodeRabbit não será executado nem contado como gate verde; revisão é local e estática.

## Story Draft Checklist Validation

| Categoria | Status | Observação |
| --- | --- | --- |
| Goal & Context Clarity | PASS | B0+B1, valor e relação com D-05/SAAS-01/06 estão explícitos. |
| Technical Implementation Guidance | PASS | 22 arquivos, portas, SQL, oráculos, tasks e proibições estão definidos. |
| Reference Effectiveness | PASS | Requisitos críticos foram resumidos com referências por seção. |
| Self-Containment | PASS | Gates B0–B4, edge cases, authority e hard failures constam na story. |
| Testing Guidance | PASS | Fontes/revisão estática definidas; execução corretamente bloqueada. |
| CodeRabbit Integration | N/A | Desabilitado pelo boundary do pacote. |

**Assessment: READY para B0+B1 source-only; BLOCKED para B2/B3/B4 e qualquer execução.**

## Change Log

| Date | Version | Description | Author |
| --- | --- | --- | --- |
| 2026-10-30 | 1.0.0 | Story B0+B1 criada após autorização explícita do owner; seleção e execução preservadas em gates posteriores. | River / AIOX Scrum Master |
| 2026-10-30 | 1.1.0 | Desenvolvimento source-only iniciado — Status: Ready for Development → In Progress. | Dex / AIOX Developer |
| 2026-10-30 | 1.2.0 | 22 arquivos B0+B1 preparados e auto-revisados estaticamente; reviews especializados, QA e todos os gates de execução permanecem pendentes. | Dex / AIOX Developer |
| 2026-10-30 | 1.3.0 | 3 must-fix DevOps/Security e 8 must-fix Data/Architecture corrigidos source-only; re-revisões independentes permanecem pendentes e Tasks 3/6/7 não foram promovidas. | Dex / AIOX Developer |
| 2026-10-30 | 1.4.0 | Três residuais Data/Architecture corrigidos: shadow legado atômico, oráculos vinculados por passo e contrato serializado único com percentil recalculado; re-revisão ainda pendente. | Dex / AIOX Developer |
| 2026-10-30 | 1.5.0 | Correção após terceiro FAIL: subject separado da legacyKey, ambos protocolos ON/OFF, inspeção independente por cenário/tentativa, schema injetado obrigatório e PASS recalculado; somente fontes e nova revisão pendente. | Dex / AIOX Developer |
| 2026-10-30 | 1.6.0 | Correção pós-Astra B1/B2: autoridade derivada do join canônico e revalidada na unidade transacional; qualificação por cenário separada de outcomes operacionais, com falhas injetadas e NOT_MEASURED explícitos. Re-revisão pendente, sem execução. | Dex / AIOX Developer |
| 2026-10-30 | 1.7.0 | MF-ASTRA-01: tamanho UTF-8 real e caps independentes de snapshot/envelope, digest criptográfico obrigatório e cópia congelada antes do transporte; fontes adversariais atualizadas. In Progress e Tasks 3/6/7 preservados, sem execução. | Dex / AIOX Developer |
| 2026-10-30 | 1.8.0 | ULT-01: captura escalar congelada de account/mutation/snapshot antes do primeiro await e uso exclusivo da tupla validada; adversariais de mutação durante crypto em ambos engines/protocolos. In Progress e Tasks 3/6/7 preservados, sem execução. | Dex / AIOX Developer |
| 2026-10-30 | 1.9.0 | Handoff Dev B0+B1 após os dois closure reviews APPROVED_STATIC_ONLY sobre manifesto 23f9cf9c…; Tasks 3/6/7 concluídas apenas no escopo source/static e Status Ready for Review. QA independente e execução continuam pendentes; fontes e pareceres preservados. | Dex / AIOX Developer, com escalada Astra |
| 2026-10-30 | 1.10.0 | QA final NEEDS_WORK: corrigidos QA-FINAL-01 (mapeamento fechado snake_case e cardinalidade) e QA-FINAL-02 (commit preservado com cleanup separado e evidência obrigatória). Novas fontes adversariais, sem execução; Status In Progress e Tasks 3/6/7 reabertas até re-revisões dos novos hashes. | Dex / AIOX Developer, escalada Astra |
| 2026-10-30 | 1.11.0 | Residuais QA-DATA-01/02: accepted result exige singleton e provenance válida em replay/recovery; fence D1 usa RETURNING com cardinalidade/geração verificadas e guarda de overflow. Adversariais preparados, sem execução; In Progress e Tasks 3/6/7 abertos até re-revisões. | Dex / AIOX Developer, escalada Astra |
| 2026-10-31 | 1.12.0 | Handoff Dev após Data/Architecture e DevOps/Security QA-DATA closure APPROVED_STATIC_ONLY sobre manifesto 99c645b3…; Tasks 3/6/7 e subtarefas concluídas somente no escopo source/static. Status Ready for Review para QA independente, sem execução ou promoção B2/B3/B4. | Dex / AIOX Developer, com escalada Astra |
| 2026-10-31 | 1.13.0 | QA final independente APPROVED_STATIC_ONLY sobre manifesto 99c645b3…; QA-FINAL-01/02 e QA-DATA-01/02 fechados estaticamente. Story Done somente para B0+B1 SOURCE_PREPARED_NOT_EXECUTED; runtime, quality gates, B2–B4 e D-05 permanecem abertos. | Quinn / AIOX QA |

## Dev Agent Record

### Agent Model Used

gpt-6.1-sol — AIOX Developer (Dex), com escalada crítica gpt-6-astra (Astra) para as correções de integridade e handoff após QA-DATA closure; trabalho exclusivamente source/static, sem validação de runtime.

### Debug Log References

- `D05/SOURCE-REVIEW.md` — IDS, scans estáticos, self-critique e lacunas.
- `D05/source-manifest.json` — hashes, classificações e gates não executados.
- `outputs/financas-pessoais/qa/SAAS-D05-B01-DATA-ARCHITECTURE-CLOSURE-REVIEW.md` — `APPROVED_STATIC_ONLY` histórico, anterior às correções QA final.
- `outputs/financas-pessoais/qa/SAAS-D05-B01-DEVOPS-SECURITY-CLOSURE-REVIEW.md` — `APPROVED_STATIC_ONLY` histórico sobre os mesmos bytes anteriores.
- SHA-256 do manifesto histórico aprovado por ambos: `23f9cf9ce705fb72abf0cf62cd0370a420c6c2e69d05aa9154e2fb3a9e875dfd`.
- `outputs/financas-pessoais/qa/SAAS-D05-B01-FINAL-QA-REVIEW.md` — `NEEDS_WORK / CONCERNS_STATIC_ONLY`; QA-FINAL-01/02 corrigidos nas fontes, aguardando re-revisão independente.
- SHA-256 do manifesto histórico após QA-FINAL-01/02: `b58ac59f8d20161dbd78c98841e4f5fe5a8e79e952405e0e48f6f6a7f2d019f1`; Data registrou dois residuais sobre esses bytes.
- `outputs/financas-pessoais/qa/SAAS-D05-B01-DATA-ARCHITECTURE-QA-FINAL-FIXES-REVIEW.md` — `CONCERNS` histórico; QA-FINAL-02 fechado estaticamente naquele manifesto e QA-DATA-01/02 posteriormente corrigidos.
- `outputs/financas-pessoais/qa/SAAS-D05-B01-DATA-ARCHITECTURE-QA-DATA-CLOSURE-REVIEW.md` — `APPROVED_STATIC_ONLY` atual; SHA-256 `dc344218ac1e586329904f719c89f33c486ed1014994e88682d26d4446d9b9af`.
- `outputs/financas-pessoais/qa/SAAS-D05-B01-DEVOPS-SECURITY-QA-DATA-CLOSURE-REVIEW.md` — `APPROVED_STATIC_ONLY` atual; SHA-256 `1485a57bf9cb6b4a22f5220d47f35585dec73a5f6a9809e87a5718772dadcb5c`.
- SHA-256 do manifesto aprovado pelos dois QA-DATA closure reviews: `99c645b341642fdce97378a6e6bde566d73e318fd4db0da24c93b2430408a9f7`; QA independente e execução continuam pendentes.

### Completion Notes List

- Estado da entrega: `SOURCE_PREPARED_NOT_EXECUTED`.
- Status `Ready for Review`: Tasks 3/6/7 e subtarefas especializadas concluídas
  exclusivamente para B0+B1 source/static. Task 7 significa handoff para QA
  independente, sem afirmar aprovação QA ou preencher QA Results.
- Somente os dois QA-DATA closure reviews atuais sustentam este handoff, ambos
  `APPROVED_STATIC_ONLY` para o manifesto `99c645b341642fdce97378a6e6bde566d73e318fd4db0da24c93b2430408a9f7`.
  Fontes, manifesto e pareceres não foram alterados neste handoff. Os gates de
  re-revisão ainda presentes no manifesto registram seu estado anterior aos
  pareceres; o fechamento especializado atual está documentado nesses reviews.
- QA-DATA-01: os quatro caminhos de replay/recovery exigem exatamente uma
  accepted-result row. Zero ou duplicata é falha; PRUNED exige grupo histórico
  integralmente nulo e mutation/hash correspondentes ao receipt validado.
- QA-DATA-02: fence D1 usa RETURNING data_generation, confere o resultado da
  batch e seu array explícito de rows, trata zero como FENCE_STALE e só confirma
  uma geração numérica segura igual ao incremento esperado. Overflow falha antes
  de prepare/batch. Fontes adversariais de cardinalidade/provenance/overflow
  foram revisadas estaticamente nos closure reviews atuais; não houve execução.
- Os dois closure reviews anteriores são `APPROVED_STATIC_ONLY` para
  o manifesto `23f9cf9ce705fb72abf0cf62cd0370a420c6c2e69d05aa9154e2fb3a9e875dfd`.
  Esses fechamentos são históricos e não aprovam os novos bytes. Pareceres e
  QA Results foram preservados; a aprovação dos bytes atuais vem apenas dos
  novos QA-DATA closure reviews vinculados ao manifesto 99c645b3….
- QA-FINAL-01: mapeadores compartilhados recebem rows unknown/snake_case e
  validam chaves exatas, nulls, tipos, enums, hashes, safe integers e identidade.
  PostgreSQL bigint textual tem conversão explícita; D1 usa all para conferir
  cardinalidade, e PostgreSQL confere rowCount/RETURNING. Histórico podado só é
  aceito com o grupo LEFT JOIN completamente nulo; replay retido confere receipt.
- QA-FINAL-02: COMMIT confirmado conserva CONFIRMED/OK e efeito mesmo com falha
  de release. Commit sem resposta continua incerto; recovery preserva o receipt
  original. Cada lease tem uma única tentativa de release, com issues sanitizadas
  separadas. Falhas precommit/rollback/cancel permanecem falhas. cleanup_issues é
  obrigatório na evidência e força FAIL/UNHEALTHY sem apagar contagens confirmadas.
  Fontes adversariais cobrem shapes reais e lifecycle; nenhuma foi executada.
- Foram criados 22/22 arquivos exclusivamente na allowlist; nenhum produto,
  migration, package/lockfile, configuração ou canônico foi alterado.
- JSON foi analisado apenas como dado; busca textual proibitiva encontrou zero
  capacidades autônomas em `src/` e `tests/`.
- Lint, typecheck, testes, build, import, SQL, DB, rede e CodeRabbit não foram
  executados porque B3 não está autorizado; sua ausência não é PASS/waiver.
- Os pareceres DevOps/Security (`CONCERNS`) e Data/Architecture (`FAIL`) foram
  preservados como registros históricos; seus 11 must-fix receberam correções
  nos bytes permitidos e integram o fechamento histórico dos closure reviews.
- As correções cobrem classificação de falhas, paths/bounds, migration canônica,
  sidecar fiel, commit incerto D1, fixtures reais, agendas/oráculos, validador de
  PASS, preservação histórica no DDL e replay concorrente convergente.
- A re-revisão Data/Architecture permaneceu `FAIL` e apontou R1–R3; os fontes
  agora modelam também `cloud_*` em shadow ON com `AFTER_SHADOW`, casam cada
  tentativa ao passo/estado/código/efeito esperado e fazem o harness validar o
  modelo JSON fechado, inclusive o valor nearest-rank, antes da evidência.
- Re-revisões Data/Architecture e DevOps/Security concluídas estaticamente nos
  hashes atuais. QA independente, B2/B3/B4/D-05 permanecem pendentes; nenhum
  QA Results foi antecipado.
- O parecer final Data/Architecture também foi preservado como FAIL histórico.
  A escalada corrigiu seus R1.1–R1.4/R2/R3 nos fontes: `legacyUserRef`, shadow
  para ambos os protocolos, inspeção completa de legado por cenário e tentativa,
  equivalência bidirecional, schema obrigatório por porta injetada, refs resolvidas
  no arquivo independente e PASS/oráculos recalculados antes do sink. Fontes
  adversariais e protocolo foram atualizados; nenhuma delas foi executada.
- `ResultSchemaValidator` e o arquivo independente de observação são contratos
  obrigatórios de integração futura, sem implementação operacional instalada.
  Integração concreta das portas, DoD com gates executados e aprovação QA seguem
  pendentes; as aprovações especializadas atuais não provam essas integrações.
- B1/B2 do parecer pós-Astra receberam correção adicional: subject/key foram
  retirados de MutationInput; ambos os writers resolvem autoridade única pelo
  ledger canônico e auth identity, com guarda atômica D1 e locks PostgreSQL.
  O resultado agora distingue qualificação do cenário e saúde operacional;
  falhas injetadas, commit incerto original e passos não medidos conservam seus
  outcomes e contagens. Fontes adversariais A/B e célula composta foram preparadas,
  sem execução; os closure reviews atuais não encontraram regressão estática.
- A revisão Data Astra final aprovou estaticamente os bytes anteriores; DevOps
  Astra final registrou MF-ASTRA-01. A correção agora mede os bytes UTF-8 reais,
  aplica 1 MiB separadamente a snapshot e envelope, recalcula o digest pela porta
  criptográfica local obrigatória e entrega uma cópia congelada antes de qualquer
  transporte. Fontes adversariais cobrem metadados/digest forjados, Unicode,
  fronteiras exatas, erro da porta e mutação durante hashing. MF-ASTRA-01 permanece
  preservado nos closure reviews atuais, sem demonstração de crypto em runtime.
- ULT-01 do parecer Data ultimate recebeu correção: ambos os saves substituem
  account, mutation e snapshot por cópias escalares congeladas antes do primeiro
  await e usam exclusivamente a tupla validada retornada no restante do write,
  incluindo recovery, authority, protocolo, sidecar/shadow e resultado. Fontes
  adversariais alteram conta, geração, IDs, hashes, revisão, motivo, protocolo e
  authority durante crypto. Nenhuma foi executada; os closure reviews históricos
  fecharam ULT-01 nos bytes anteriores; os reviews atuais confirmam sua
  preservação estática, sem afirmar comportamento real.

### File List

- `outputs/financas-pessoais/qa/saas-d05-benchmark-preparation/README.md`
- `outputs/financas-pessoais/qa/saas-d05-benchmark-preparation/protocol.md`
- `outputs/financas-pessoais/qa/saas-d05-benchmark-preparation/run-authorization.template.json`
- `outputs/financas-pessoais/qa/saas-d05-benchmark-preparation/result.schema.json`
- `outputs/financas-pessoais/qa/saas-d05-benchmark-preparation/src/contracts.ts`
- `outputs/financas-pessoais/qa/saas-d05-benchmark-preparation/src/harness.ts`
- `outputs/financas-pessoais/qa/saas-d05-benchmark-preparation/src/adapters/d1.ts`
- `outputs/financas-pessoais/qa/saas-d05-benchmark-preparation/src/adapters/postgres.ts`
- `outputs/financas-pessoais/qa/saas-d05-benchmark-preparation/src/sql/d1.ts`
- `outputs/financas-pessoais/qa/saas-d05-benchmark-preparation/src/sql/postgres.ts`
- `outputs/financas-pessoais/qa/saas-d05-benchmark-preparation/sql/README.md`
- `outputs/financas-pessoais/qa/saas-d05-benchmark-preparation/sql/d1-synthetic.sql`
- `outputs/financas-pessoais/qa/saas-d05-benchmark-preparation/sql/postgres-synthetic.sql`
- `outputs/financas-pessoais/qa/saas-d05-benchmark-preparation/src/fixtures.ts`
- `outputs/financas-pessoais/qa/saas-d05-benchmark-preparation/src/scenarios.ts`
- `outputs/financas-pessoais/qa/saas-d05-benchmark-preparation/src/oracles.ts`
- `outputs/financas-pessoais/qa/saas-d05-benchmark-preparation/tests/adapter-contract.test.ts`
- `outputs/financas-pessoais/qa/saas-d05-benchmark-preparation/tests/import-inert.test.ts`
- `outputs/financas-pessoais/qa/saas-d05-benchmark-preparation/tests/equivalence.test.ts`
- `outputs/financas-pessoais/qa/saas-d05-benchmark-preparation/tests/redaction.test.ts`
- `outputs/financas-pessoais/qa/saas-d05-benchmark-preparation/SOURCE-REVIEW.md`
- `outputs/financas-pessoais/qa/saas-d05-benchmark-preparation/source-manifest.json`

## QA Results

### 2026-10-31 — QA final independente das correções

**Gate AIOX: APPROVED — `APPROVED_STATIC_ONLY`.**

- Manifesto revisado: `99c645b341642fdce97378a6e6bde566d73e318fd4db0da24c93b2430408a9f7`.
- Parecer QA: `outputs/financas-pessoais/qa/SAAS-D05-B01-FINAL-FIXES-QA-REVIEW.md`,
  SHA-256 `8595ee717718f94c79594165c17fbe2cf6860e6c59bacb5381503f190ec68c3e`.
- Closure Data/Architecture: SHA-256
  `dc344218ac1e586329904f719c89f33c486ed1014994e88682d26d4446d9b9af`.
- Closure DevOps/Security: SHA-256
  `1485a57bf9cb6b4a22f5220d47f35585dec73a5f6a9809e87a5718772dadcb5c`.
- Inventário: 22 arquivos regulares, zero symlinks, 21/21 hashes conferidos e
  três JSON parseados como dados.
- QA-FINAL-01 fechado: rows snake_case cruzam mappers unknown→domain estritos e
  adversariais de shape/cardinalidade estão preparados nos dois engines.
- QA-FINAL-02 fechado: cleanup é ortogonal à verdade do COMMIT; release,
  rollback e cancel usam enums sanitizados, são preservados na observação e
  impedem célula verde sem apagar effect count ou commit uncertainty.
- QA-DATA-01 fechado: replay/recovery exigem accepted-result singleton; poda só
  é aceita com grupo history totalmente nulo e mutation/hash coerentes com o
  receipt validado.
- QA-DATA-02 fechado: fence D1 exige `UPDATE ... RETURNING data_generation`,
  cardinalidade, shape, inteiro seguro, incremento esperado e guarda de overflow.
- Rastreabilidade AC1–AC12: `PASS_STATIC_ONLY` para preparação B0+B1. Nenhum AC
  recebeu validação comportamental.
- Método: leitura, busca textual, hashes e parse JSON como dados. Não foram
  executados import, npm, lint, typecheck, testes, build, SQL, DB ou rede.

**Limite:** `Done` vale apenas para B0+B1
`SOURCE_PREPARED_NOT_EXECUTED / APPROVED_STATIC_ONLY`. Lint, typecheck, testes,
build, runtime, engines D1/PostgreSQL, integrações concretas, benchmark, B2, B3,
B4 e D-05 permanecem pendentes e exigem novas autorizações/evidências.


