# Story SAAS-04 — Open Finance comercial multiusuário

## Status

Backlog

O PRD e a arquitetura definem o resultado e os controles, mas não há provedor/contrato comercial aprovado, cobertura comprovada, contrato técnico final, política de consentimento/retenção nem ambiente autorizado. Meu Pluggy e a allowlist pessoal não podem atender usuários do SaaS.

## Executor Assignment

```yaml
executor: "@dev"
quality_gate: "@architect"
quality_gate_tools:
  - commercial-provider-contract-review
  - bank-ownership-isolation-tests
  - webhook-replay-and-ordering-tests
  - consent-revocation-runbook
  - npm-quality-gates
```

`@data-engineer` revisa schema e idempotência; Security/Privacy revisam consentimento e segredos; `@qa` emite o veredito final.

## Story

**Como** pessoa com conta individual no Fôlego,
**quero** conectar e revogar uma instituição pelo fluxo oficial e acompanhar sincronizações,
**para** importar movimentos consentidos na minha conta sem duplicidade, mistura com outra pessoa ou promessa de cobertura não comprovada.

## Contexto e valor

Esta fase substitui o adapter pessoal por uma porta comercial multiusuário. O widget recebe vínculo derivado da sessão e a conexão pertence a um `account_id`. Webhooks apenas registram eventos autenticados/idempotentes; jobs processam a sincronização e preservam classificação e vínculos compatíveis.

[Source: `outputs/financas-pessoais/docs/SAAS-ARCHITECTURE.md#integração-bancária-para-o-saas`]
[Source: `outputs/financas-pessoais/docs/SAAS-UX-SPEC.md#open-finance-consentimento-sincronização-e-revogação--saas-04`]

## Rastreabilidade de requisitos

| Requisito | Cobertura nesta story |
|---|---|
| FR-005, FR-016, FR-020 | Ownership, conciliação com vínculos existentes e idempotência. |
| FR-040–FR-046 | Integração comercial, widget, consentimento, webhooks, sync, revogação e estados. |
| FR-054–FR-055 | CLI de conexão/job/auditoria e regras server-side antes da UI. |
| NFR-001–NFR-013 | Isolamento, borda, secrets, logs, transação, jobs e recuperação. |
| NFR-018–NFR-025 | Limites medidos, processamento assíncrono, gates e observabilidade. |
| NFR-026–NFR-029 | Finalidade, retenção, papéis de fornecedor e atualização documental. |
| CON-005–CON-006 | Proibição do Meu Pluggy comercial; contrato, cobertura, consentimento e teste autorizado. |
| CON-008–CON-014 | PWA, conta individual, CLI first e nenhuma capacidade/meta inventada. |

## Acceptance Criteria

`SAAS-ARCHITECTURE.md` registra este pacote como candidato, não como epic com AC numerados. Os critérios abaixo derivam dos requisitos identificados do PRD e dos contratos citados; nenhum AC de epic existente foi reescrito.

1. **Gate comercial e de privacidade.** Antes de código integrado, existem provedor/contrato aprovados, cobertura atual verificada, ambientes/credenciais separados, papéis de tratamento, finalidade, escopo, validade, retenção, revogação, suporte e teste autorizado. Sem isso, somente portas/mocks sintéticos podem ser preparados por autorização específica. *(FR-040, FR-042, FR-046, NFR-024, NFR-026–NFR-029, CON-005–CON-006)*
2. **CLI first.** CLI autenticada cria token limitado para widget, consulta estado sanitizado de conexão/job, pausa/revoga conexão e reprocessa evento idempotente. Saídas omitem item IDs completos, payload bancário e dados financeiros. *(FR-054–FR-055, NFR-004, NFR-006, NFR-023, CON-011)*
3. **Ownership server-side.** O servidor deriva `account_id` da sessão, emite o vínculo oficial e persiste cada conexão em uma única conta. Browser não escolhe owner e identificadores do provedor são protegidos. A/B não leem, alteram, sincronizam ou revogam conexões entre si. *(FR-005, FR-041, NFR-001–NFR-003)*
4. **Consentimento oficial.** O widget oficial inicia o fluxo após transparência aprovada; estado, instituição, finalidade, escopo, validade e caminho de revogação ficam registráveis. Cobertura só aparece após resposta atual do provedor. *(FR-040–FR-042, FR-046, NFR-026–NFR-029)*
5. **Webhook seguro e rápido.** Verificação/autenticação, schema, tamanho, timestamp e replay são validados; o evento é deduplicado, persistido e encaminhado à fila sem processamento longo na request. Evento inválido falha fechado e gera sinal sanitizado. *(FR-043, NFR-003–NFR-007, NFR-013, NFR-020, NFR-023)*
6. **Job assíncrono idempotente.** Job pagina dentro dos limites aprovados, valida ownership/escopo e grava lote atômico. Retry/entrega fora de ordem não duplica movimentos; IDs externos atualizam o registro compatível e preservam classificação/vínculos conforme regras do núcleo. *(FR-016, FR-020, FR-043–FR-044, NFR-009, NFR-013, NFR-018–NFR-020)*
7. **Estados operáveis.** Conexão distingue não conectada, consentindo, conectada, sincronizando, atualizada, degradada, expirada, revogada, requer reconexão, falha e removida; mostra última tentativa e última atualização conhecida sem dizer “tempo real”. *(FR-042, FR-046, NFR-016–NFR-020)*
8. **Pausa, remoção e revogação.** A pessoa distingue pausar sync, remover conexão no Fôlego e revogar no provedor/instituição. Novos jobs cessam, efeitos sobre registros importados seguem política aprovada e instruções externas são oficiais. *(FR-045–FR-046, NFR-026–NFR-029)*
9. **Degradação segura.** Indisponibilidade do provedor mantém registro manual, PWA e CLI; jobs usam timeout, retry limitado e estado de falha/dead letter inspecionável. Limites excedidos falham com próximo passo, sem aumentar capacidade silenciosamente. *(NFR-013, NFR-018–NFR-020)*
10. **Observabilidade e suporte.** Métricas por etapa incluem correlation ID, conector/estado, idade do job, tentativa e erro normalizado; omitem conta completa, saldo, descrição e payload. Runbook cobre reconexão, revogação, duplicidade, atraso e incidente. *(NFR-006, NFR-023–NFR-025)*
11. **UI por último.** Após porta, CLI, webhook, fila e jobs testados, a PWA implementa Conexões e estados acessíveis em 320/390/1440 px, mantendo registro manual disponível. *(FR-031–FR-033, NFR-014–NFR-016)*
12. **Evidência real delimitada.** Sandbox/mocks provam contrato técnico; apenas contrato, cobertura e autorização aplicáveis permitem teste real. O relatório identifica instituição/modalidade realmente testadas e não extrapola cobertura. *(CON-006, CON-014)*

## Scope

### Inclui

- porta comercial multiusuário e adapter aprovado;
- widget oficial e consentimento;
- `bank_connections`, eventos, fila/jobs e dedupe;
- status/reconexão/pausa/remoção/revogação;
- CLI, observabilidade, suporte e PWA por último.

### Fora de escopo

- Meu Pluggy/allowlist pessoal para usuários SaaS;
- afirmar bancos, produtos, atualização ou preço sem evidência;
- cartões, moedas estrangeiras e transações pendentes na primeira integração;
- movimentar dinheiro; contratar provedor ou conectar dados reais sem gate.

## Dependências e gates

- SAAS-01/02/03 aprovadas para conta, sessão recente e privacidade.
- SAAS-06 para secrets, fila, alertas, incidentes e continuidade.
- Contrato comercial, cobertura, consentimento, retenção e teste autorizado.
- SAAS-07 antes de incluir Open Finance em beta externa.

## Tasks / Subtasks

- [ ] **Task 1 — Fechar contrato e threat model** (AC: 1, 12)
- [ ] **Task 2 — Implementar porta, modelo e CLI** (AC: 2–4)
- [ ] **Task 3 — Implementar webhook/fila/jobs** (AC: 5, 6, 9)
- [ ] **Task 4 — Implementar revogação e suporte** (AC: 7, 8, 10)
- [ ] **Task 5 — Executar matriz A/B, replay, ordem e falhas** (AC: 3, 5, 6, 9, 12)
- [ ] **Task 6 — Adaptar PWA por último** (AC: 11)
- [ ] **Task 7 — Rodar lint, typecheck, testes, build e QA** (AC: 10–12)

## Dev Notes

- O widget recebe `clientUserId = account_id`; o browser nunca escolhe o owner de item existente. [Source: `outputs/financas-pessoais/docs/SAAS-ARCHITECTURE.md#integração-bancária-para-o-saas`]
- Webhook autentica, deduplica e responde rapidamente; processamento ocorre depois com retry/fila de falhas. [Source: `outputs/financas-pessoais/docs/SAAS-ARCHITECTURE.md#integração-bancária-para-o-saas`]
- “Atualizada” significa última sincronização concluída, sem afirmar saldo em tempo real. [Source: `outputs/financas-pessoais/docs/SAAS-UX-SPEC.md#open-finance-consentimento-sincronização-e-revogação--saas-04`]
- O fluxo pessoal existente é owner-only e não comprova integração comercial; nenhuma instituição está autorizada por esta story.
- Não há `accumulated-context.md`; SAAS-01 e FIN-PESSOAL-4 foram usados apenas para preservar fronteiras e evitar reaproveitar o adapter pessoal.

## Security and QA

- Contrato, widget e webhook testados com mocks/sandbox autorizada antes de dado real.
- Matriz A/B em conexão, evento, job, movimento, status e revogação.
- Replay, ordem invertida, paginação, timeout, 429/5xx, evento inválido, dead letter e reconciliação.
- Varredura de logs/bundle/secrets; testes de preservação de classificação/vínculos.
- `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`; QA separa sintético, sandbox e real autorizado.

## 🤖 CodeRabbit Integration

> **CodeRabbit Integration**: Aplicável à revisão do PR
>
> A revisão via CLI segue o gate de DevOps da publicação. Revisões manuais e testes exigidos pela story continuam obrigatórios.

## [AUTO-DECISION]

- Provedor/bancos/cobertura? → Pendente (reason: contrato e evidência atual não existem).
- Reutilizar Meu Pluggy? → Não (reason: CON-005 proíbe uso comercial da integração pessoal).
- Status? → Backlog (reason: dependências comerciais e de privacidade impedem uma story implementável completa).
- ClickUp? → Local apenas (reason: nenhum vínculo autorizado).

## Checklist da Story

- [x] Resultado, segurança, testes, escopo e não escopo claros.
- [x] FR/NFR/CON rastreados e CLI first preservado.
- [x] Story-draft-checklist aplicada.
- [ ] Provedor, contrato, cobertura, consentimento e retenção aprovados.
- [ ] Dependências SAAS-01/02/03/06 aprovadas.
- [ ] Teste real autorizado.

## Story Draft Validation

| Categoria | Status | Evidência ou lacuna |
|---|---|---|
| Goal & Context Clarity | PASS | Integração comercial e valor bem delimitados. |
| Technical Implementation Guidance | PARTIAL | Padrão técnico definido; contrato/provider final ausente. |
| Reference Effectiveness | PASS | Arquitetura, PRD e UX citados por seção. |
| Self-Containment | PASS | Ownership, webhook, jobs, estados e revogação resumidos. |
| Testing Guidance | PASS | A/B, replay, ordem, falha e evidência real delimitados. |
| CodeRabbit Integration | Pendente na implementação | Registrar escopo, resultado e resolução dos achados na revisão do PR. |

**Assessment:** BLOCKED para desenvolvimento integrado. Clareza: 8/10. Pode ser refinada após contrato comercial e decisões de privacidade.

## File List planejada

- `docs/stories/SAAS-04.story.md`
- `outputs/financas-pessoais/qa/SAAS-D09-COMMERCIAL-OPEN-FINANCE-PROVIDER-DOSSIER-2026-10-31.md`
- `outputs/financas-pessoais/qa/SAAS-D09-CONSENT-WEBHOOK-DATA-LIFECYCLE-CONTRACT-PROPOSAL-2026-10-31.md`
- `outputs/financas-pessoais/qa/SAAS-D09-DOSSIER-AND-CONTRACT-QA-REVIEW-2026-10-31.md`
- porta/adapter Open Finance, persistência de conexões/eventos/jobs e CLI no pacote, caminhos finais a confirmar;
- rotas de widget/webhook/status/revogação e UI Conexões;
- testes contratuais, A/B, fila, replay, reconciliação e E2E;
- runbook do provedor aprovado.

## Change Log

| Data | Versão | Alteração | Responsável |
|---|---|---|---|
| 2026-10-15 | 0.1 | Backlog criado com gates comerciais e testes obrigatórios. | River (@sm) |
| 2026-10-31 | 0.2 | Ficha eliminatória comercial e contrato vendor-neutral de consentimento/webhook/dados preparados; QA aprovou somente o pacote documental. D-09 e story permanecem pendentes/NO-GO. | Architect, Data Engineer e QA, sob coordenação |

## Dev Agent Record

Não iniciado.

## QA Results

Checkpoint documental de 31/10/2026: a ficha D-09 contém 18 critérios, 17
fontes, seis células nominais e 21 ensaios; o contrato de ciclo de dados contém
48 cenários, oito gates e 15 incógnitas. O QA independente
`29784741…71d810` registrou `PASS / APPROVED_DOCUMENTARY_PACKET_ONLY`, zero
must-fix. Nenhum teste/runtime/provider foi executado; documentação não
comprova cobertura, consentimento ou conexão real.
