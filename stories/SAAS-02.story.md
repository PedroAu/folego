# Story SAAS-02 — Identidade pública, onboarding e sessões seguras

## Status

Draft

A story está preparada para revisão de produto, arquitetura e segurança, mas não autoriza implementação. Em 20/10/2026, o owner definiu beta por convite seguida de cadastro público, com idade mínima de 16 anos, incluindo usuários de 16 e 17 anos. O provedor público de identidade, os detalhes operacionais de convite, a verificação da elegibilidade e os controles para menores/responsáveis, as regras de autenticação recente, a recuperação e a estratégia de MFA/passkey continuam pendentes. A SAAS-01 é dependência obrigatória. [Source: `outputs/financas-pessoais/docs/OPEN-DECISIONS-REGISTER.md#evidência-de-decisão--d-02`]

## Executor Assignment

```yaml
executor: "@dev"
quality_gate: "@architect"
quality_gate_tools:
  - identity-contract-review
  - session-and-recovery-negative-tests
  - tenant-isolation-regression
  - accessibility-and-mobile-e2e
  - npm-quality-gates
```

O parecer final de qualidade pertence ao `@qa`; a seleção do provedor e a política de autenticação exigem decisão conjunta de Product, Architect e Security.

## Story

**Como** pessoa convidada para a beta do Fôlego,
**quero** criar e recuperar meu acesso, concluir o onboarding e controlar minhas sessões e fatores de proteção,
**para** usar somente minha conta financeira em diferentes dispositivos sem perder pendências nem expor outra conta.

## Contexto e valor

SAAS-01 introduz `account_id`, identidade neutra e autorização server-side. SAAS-02 substitui o provisionamento implícito do piloto por uma experiência pública controlada: convite, autenticação, onboarding, recuperação, revogação e proteção adicional. Email continua sendo atributo de contato; não autoriza nem funde contas.

[Source: `outputs/financas-pessoais/docs/SAAS-ARCHITECTURE.md#pacotes-candidatos-para-stories`]
[Source: `outputs/financas-pessoais/docs/ADR-011-IDENTITY-SESSIONS.md#sessões`]
[Source: `outputs/financas-pessoais/docs/SAAS-UX-SPEC.md#71-convite-onboarding-e-primeiro-acesso--beta-privada`]
[Source: `outputs/financas-pessoais/docs/SAAS-UX-SPEC.md#72-login-logout-conta-e-sessões`]
[Source: `outputs/financas-pessoais/docs/SAAS-UX-SPEC.md#73-recuperação-mfa-e-passkey--fase-saas-02`]

## Rastreabilidade de requisitos

| Requisito | Cobertura nesta story |
|---|---|
| FR-001–FR-008 | Conta interna, identidade externa, sessão validada no servidor, revogação, recovery e proteção adicional. |
| FR-031–FR-034 | Onboarding e conta na PWA responsiva; cliente nativo fora de escopo. |
| FR-052–FR-055 | CLI de inspeção/revogação antes da UI e regras críticas no servidor. |
| NFR-001–NFR-008 | Isolamento, sessão, CSRF, secrets, redaction, abuso e autenticação recente. |
| NFR-014–NFR-016 | Fluxos responsivos, acessíveis e com estados distintos. |
| NFR-021–NFR-025 | Gates, testes negativos, correlation ID, ambientes separados e runbook. |
| CON-001–CON-004 | Piloto preservado; identidade interna canônica; sem migração/merge por email. |
| CON-008–CON-014 | PWA/pt-BR/BRL, CLI first, monólito modular e ausência de métricas inventadas. |

## Acceptance Criteria

`SAAS-ARCHITECTURE.md` registra este pacote como candidato, não como epic com AC numerados. Os critérios abaixo derivam dos requisitos identificados do PRD e dos contratos citados; nenhum AC de epic existente foi reescrito.

1. **Gate de identidade.** Antes de iniciar código da SAAS-02, Product, Architect e Security aprovam versões de D-02, D-03 e D-04 com provedor, ambientes, contrato de `provider + subject`, política de convite, recovery, autenticação recente, revogação e MFA/passkey. A preparação documental e o spike sintético têm gate próprio; não equivalem a integração, contratação ou beta. Ausência de decisão mantém a implementação da story bloqueada; nenhum fornecedor é presumido. *(FR-002, FR-006–FR-007, NFR-004, NFR-008)*
2. **CLI first.** Uma interface operacional autenticada permite inspecionar conta/identidades/sessões com dados mascarados, revogar uma sessão, suspender acesso e consultar o estado de onboarding. Códigos de saída e JSON sanitizado são testados antes da UI. *(FR-006, FR-052–FR-055, NFR-006, NFR-023, CON-011)*
3. **Convite, elegibilidade e cadastro controlados.** Convites têm estados emitido, aceito, expirado, recusado, revogado e falha; `aceito` é terminal e qualquer reutilização é replay recusado. Reemissão invalida o anterior, consumo é atômico e resgates concorrentes não duplicam conta. Casos `<16`, `16`, `17` e `18+` seguem a política versionada; menores de 16 não provisionam conta e 16/17 permanecem bloqueados externamente até revisão Jurídico/Privacidade. Convites não enumeram contas e nunca criam ou unem conta por email. O aceite registra versão dos termos/aviso somente depois de aprovação humana desses textos. *(FR-001–FR-005, NFR-001–NFR-003, NFR-007)*
4. **Login e retorno seguro.** A sessão é validada pelo adapter aprovado, resolve `account_id` apenas no servidor e aceita somente destinos internos permitidos. Sessão ausente, inválida, revogada ou provider indisponível falha fechada sem confiar em headers do cliente. *(FR-004, FR-008, NFR-002–NFR-003)*
5. **Onboarding honesto.** A pessoa entende que a conta é individual, confirma preferências permitidas e chega a um estado vazio sem dado fictício apresentado como real. A confirmação persistida pode ser lida em outro dispositivo da mesma conta. *(FR-031–FR-033, NFR-014–NFR-017)*
6. **Recuperação sem enumeração.** Solicitação, envio quando aplicável, expiração, bloqueio e conclusão têm respostas neutras. O fluxo não pede senha/token ao suporte, não descarta pendências e exige verificação proporcional conforme política aprovada. *(FR-006–FR-007, NFR-002, NFR-007–NFR-008)*
7. **Sessões controláveis.** A pessoa lista sessões sem ver tokens, identifica a sessão atual, revoga sessões próprias e faz logout com invalidação server-side. Rotação ocorre após login e mudança de privilégio conforme contrato aprovado. *(FR-006, NFR-002, NFR-008)*
8. **MFA/passkey com fallback aprovado.** Cadastro, desafio, recuperação e remoção do fator são implementados somente após decisão de elegibilidade e alternativa de recuperação; nenhuma capacidade do browser/dispositivo é prometida sem detecção. *(FR-007, NFR-008, CON-014)*
9. **Troca de conta e pendências.** A troca A→B bloqueia envio de mutações/cache/fila de A; sessão expirada preserva a tentativa local e a reconciliação posterior aplica CAS na conta original. *(FR-005, FR-008, NFR-001–NFR-003)*
10. **UI por último e acessível.** Depois dos contratos e testes CLI/API, a PWA cobre convite, login, onboarding, recovery, MFA/passkey e sessões com loading/empty/error/success, teclado, foco, leitor de tela e 320/390/1440 px em Chromium/WebKit. Aparelho físico permanece gate separado. *(NFR-014–NFR-016)*
11. **Segurança e observabilidade.** Rate limits e eventos sanitizados cobrem convite, login, recovery, vínculo/revogação e abuso com correlation ID, sem email, subject, tokens ou dados financeiros. Contas A/B, replay, sessão roubada/revogada e falha do provider têm testes negativos. *(NFR-001–NFR-008, NFR-021–NFR-025)*
12. **Limites.** A entrega não abre cadastro irrestrito, não convida pessoas reais, não publica, não migra dados pessoais e não ativa banco, billing ou WhatsApp. *(CON-001–CON-014)*

## Scope

### Inclui

- contrato e adapter do provedor público aprovado;
- convite, cadastro, login, onboarding e recuperação;
- listagem/revogação/rotação de sessões;
- MFA ou passkey conforme decisão registrada;
- CLI, observabilidade, testes de isolamento e PWA responsiva.

### Fora de escopo

- escolha unilateral de fornecedor ou contratação;
- merge de contas e migração real do piloto;
- direitos do titular e exclusão completa (SAAS-03);
- banco, cobrança, WhatsApp, publicação e app nativo.

## Dependências e gates

- SAAS-01 implementada e aprovada por QA, com `account_id` e autorização central.
- Provedor, contrato de sessão, recovery, autenticação recente e MFA/passkey aprovados.
- Política de convite, público/idade e textos legais aprovados antes de pessoa externa.
- Ambiente beta separado, secrets e runbooks de SAAS-06/07 antes de ativação externa.

## Tasks / Subtasks

- [ ] **Task 1 — Fechar decisões e contratos** (AC: 1, 12)
  - [ ] Registrar provedor, threat model incremental e regras de sessão/recovery/fatores.
  - [ ] Definir contrato de convite e aceite sem preencher campos legais pendentes.
- [ ] **Task 2 — Implementar CLI e domínio de identidade** (AC: 2, 4, 7, 9)
  - [ ] Implementar operações sanitizadas e autorização server-side.
  - [ ] Cobrir revogação, rotação, suspensão e troca de conta.
- [ ] **Task 3 — Implementar convite, onboarding e recovery** (AC: 3, 5, 6)
  - [ ] Manter estados explícitos, idempotência e respostas neutras.
  - [ ] Preservar pendências e impedir merge por email.
- [ ] **Task 4 — Implementar MFA/passkey após gate** (AC: 8)
  - [ ] Cobrir cadastro, desafio, fallback, recovery e remoção.
- [ ] **Task 5 — Adicionar observabilidade e testes** (AC: 9–11)
  - [ ] Executar matriz A/B, abuso, replay, falha de provider e redaction.
  - [ ] Executar `npm run lint`, `npm run typecheck`, `npm test` e `npm run build` no pacote.
- [ ] **Task 6 — Adaptar UI por último** (AC: 10)
  - [ ] Validar acessibilidade, viewports e aparelho físico quando autorizado.

## Dev Notes

- `account_id` é o proprietário canônico; `(provider, subject)` é único; email não autoriza nem funde. [Source: `outputs/financas-pessoais/docs/ADR-011-IDENTITY-SESSIONS.md#decisão`]
- Cookies próprios, quando adotados, devem ser `Secure`, `HttpOnly` e `SameSite=Lax` ou mais restritivo; IDs opacos são rotacionados e logout invalida no servidor. [Source: `outputs/financas-pessoais/docs/ADR-011-IDENTITY-SESSIONS.md#sessões`]
- Recovery, vínculo de identidade, exportação, exclusão e cobrança exigem autenticação recente segundo contrato ainda pendente. [Source: `outputs/financas-pessoais/docs/ADR-011-IDENTITY-SESSIONS.md#sessões`]
- A matriz de jornadas define convite, login, sessões, recovery e MFA/passkey, mas não fornece provedor nem política final. [Source: `outputs/financas-pessoais/docs/BETA-USER-JOURNEYS.md#matriz-de-jornadas`]
- O pacote de decisão registra a proposta de D-02/D-03/D-04, as alternativas e os gates ainda abertos. [Source: `outputs/financas-pessoais/docs/SAAS-02-IDENTITY-DECISION-PACKET.md#1-resultado-do-gate`]
- Não há `accumulated-context.md` no repositório; a coerência foi conferida com SAAS-01, ADR-011, PRD, arquitetura e jornadas.

## Testing

- Unitários: transições de convite/onboarding/sessão/fatores e redaction; fronteiras `<16`, `16`, `17` e `18+`; convite revogado, reemitido e concorrente; remoção do último método recuperável.
- Integração: adapter real em ambiente de teste, revogação server-side, concorrência e rate limit.
- Negativos: A/B, email igual, subject já vinculado, replay, forged headers, recovery enumerável e provider indisponível.
- E2E: Chromium/WebKit, 320/390/1440 px, teclado, foco, leitor de tela e pendência durante expiração/troca.
- Gates: lint, typecheck, testes, build; QA separa local, staging e dispositivo físico.

## 🤖 CodeRabbit Integration

> **CodeRabbit Integration**: Aplicável à revisão do PR
>
> A revisão via CLI segue o gate de DevOps da publicação. Revisões manuais e testes exigidos pela story continuam obrigatórios.

## [AUTO-DECISION]

- Provedor de identidade? → Pendente, sem nome presumido (reason: PRD e arquitetura exigem decisão Product + Architect + Security).
- MFA ou passkey? → Contrato admite ambos; implementação só após estratégia aprovada (reason: capacidade, recovery e risco ainda não foram decididos).
- Status? → Draft (reason: critérios são testáveis, mas decisões de fornecedor e política bloqueiam desenvolvimento seguro).
- ClickUp? → Somente artefato local (reason: nenhum workspace/epic ClickUp foi fornecido ou autorizado).

## Checklist da Story

- [x] Objetivo, dependências, escopo e não escopo explícitos.
- [x] FR/NFR/CON rastreados.
- [x] CLI first, observabilidade e UI por último.
- [x] Segurança, QA, acessibilidade e File List planejada.
- [x] Story-draft-checklist aplicada.
- [ ] Provedor, convite, recovery, autenticação recente e MFA/passkey aprovados.
- [ ] SAAS-01 implementada e aprovada.
- [ ] Textos legais e ambiente beta aprovados.

## Story Draft Validation

| Categoria | Status | Evidência ou lacuna |
|---|---|---|
| Goal & Context Clarity | PASS | Sequência após SAAS-01 e benefício claros. |
| Technical Implementation Guidance | PARTIAL | Contratos e riscos definidos; provedor e políticas seguem pendentes. |
| Reference Effectiveness | PASS | ADR, PRD, UX e jornadas citados por seção. |
| Self-Containment | PARTIAL | Estados e gates estão resumidos, mas provedor, parâmetros, schema/rotas e políticas finais dependem de D-02/D-03/D-04. |
| Testing Guidance | PASS | Unitário, integração, negativos, E2E e gates previstos. |
| CodeRabbit Integration | Pendente na implementação | Registrar escopo, resultado e resolução dos achados na revisão do PR. |

**Assessment:** NEEDS REVISION antes de desenvolvimento. Clareza: 8/10. Bloqueios: provedor, convite, recovery, autenticação recente, MFA/passkey e textos legais.

## File List planejada

### Criado nesta preparação

- `docs/stories/SAAS-02.story.md`
- `outputs/financas-pessoais/docs/SAAS-02-IDENTITY-DECISION-PACKET.md`
- `outputs/financas-pessoais/qa/saas-02-decision-gate/source-baseline.json`
- `outputs/financas-pessoais/qa/SAAS-D02-D04-IDENTITY-CAPABILITY-REVIEW.md`
- `outputs/financas-pessoais/qa/SAAS-D03-OIDC-MANAGED-OFFICIAL-RESEARCH.md`
- `outputs/financas-pessoais/qa/SAAS-D02-AGE-ELIGIBILITY-OFFICIAL-RESEARCH.md`
- `outputs/financas-pessoais/qa/SAAS-D02-D04-RESEARCH-AND-CAPABILITY-QA-REVIEW.md`
- `outputs/financas-pessoais/qa/SAAS-D02-D04-OWNER-DIRECTION-PACKET-2026-10-31.md`
- `outputs/financas-pessoais/qa/SAAS-D02-D04-OWNER-DIRECTION-PACKET-2026-10-31-QA-REVIEW.md`
- `outputs/financas-pessoais/docs/SAAS-D02-D04-OWNER-DIRECTION-RECEIPT-2026-10-31.md`
- `outputs/financas-pessoais/qa/SAAS-D02-AGE-ROLLOUT-POLICY-PROPOSAL-2026-10-31.md`
- `outputs/financas-pessoais/qa/SAAS-D03-AUTH0-DOCUMENTARY-DOSSIER-2026-10-31.md`
- `outputs/financas-pessoais/qa/SAAS-D04-PASSKEY-RECOVERY-POLICY-PROPOSAL-2026-10-31.md`
- `outputs/financas-pessoais/qa/SAAS-D02-D04-AUTHORIZED-REFINEMENT-QA-REVIEW-2026-10-31.md`

### Atualizado nesta preparação

- `outputs/financas-pessoais/docs/OPEN-DECISIONS-REGISTER.md`
- `outputs/financas-pessoais/docs/SAAS-DOCUMENTATION-READINESS.md`
- `outputs/financas-pessoais/docs/DOCUMENTATION-INDEX.md`
- `outputs/financas-pessoais/docs/BETA-USER-JOURNEYS.md`
- `outputs/financas-pessoais/docs/SAAS-UX-SPEC.md`
- `outputs/financas-pessoais/docs/PRD-SAAS.md`
- `outputs/financas-pessoais/qa/IMPLEMENTATION-GOAL-TRACKER.md`
- `outputs/financas-pessoais/qa/saas-02-decision-gate/review-product.json`
- `outputs/financas-pessoais/qa/saas-02-decision-gate/review-architect.json`
- `outputs/financas-pessoais/qa/saas-02-decision-gate/review-security-qa.json`
- `outputs/financas-pessoais/qa/saas-02-decision-gate/revalidation.json`
- `outputs/financas-pessoais/qa/saas-02-decision-gate/results.json`
- `outputs/financas-pessoais/qa/saas-02-decision-gate/post-docs-*`

### Áreas previstas para implementação, a confirmar após decisão arquitetural

- módulo server-side de identidade/sessões no monólito de `outputs/financas-pessoais/`;
- comandos CLI de inspeção e revogação;
- rotas autenticadas e telas PWA de convite/onboarding/recovery/sessões;
- testes unitários, de integração e Playwright do pacote;
- documentação operacional de identidade e suporte.

## Change Log

| Data | Versão | Alteração | Responsável |
|---|---|---|---|
| 2026-10-15 | 0.1 | Draft criado com rastreabilidade, gates e checklist. | River (@sm) |
| 2026-10-21 | 0.2 | Gate D-02/D-03/D-04 preparado; convite revogado, limites etários, links UX e estado da dependência corrigidos. Story permanece Draft/NO-GO. | Codex + PO/Architect/Security |
| 2026-10-31 | 0.3 | Capacidade atual auditada em 0/12; pesquisas oficiais OIDC e 16/17 atualizadas; Q01 da ANPD fechado; pacote owner-only aprovado documentalmente. Story permanece Draft/NO-GO. | Architect, Analyst, PO e QA, sob coordenação |
| 2026-10-31 | 0.4 | Owner aprovou `D02-E:1; D03-P:1; D04-M:1` apenas para refinamento documental; beta 18+ é sequência proposta, Auth0 continua candidato e passkey permanece preferência condicionada. Story segue Draft/NO-GO e 0/12. | Pedro + coordenação Codex |
| 2026-10-31 | 0.5 | Três refinamentos documentais concluídos; QA inicial abriu Q01–Q03, correções foram aplicadas e re-review fechou 3/3 com `APPROVED_DOCUMENTARY_ONLY`. Story segue Draft/NO-GO e 0/12. | PO, Architect e QA, sob coordenação |

## Dev Agent Record

Não iniciado. Preencher modelo, logs, conclusão e File List efetiva somente após autorização.

## QA Results

Checkpoint documental de 21/10/2026: as revisões iniciais de Product, Architect
e Security/QA mantiveram `NEEDS_WORK / NO-GO`. Depois de corrigir estados de
convite, File List e separação dos gates, os três deram `PASS` para coerência
documental. Implementação, sandbox e beta continuam `NO-GO`. Baseline anterior
ao pacote e validação posterior: lint, typecheck, 398/398 testes e build PASS,
preservados em `outputs/financas-pessoais/qa/saas-02-decision-gate/`. Esses
passes não equivalem a parecer de implementação da SAAS-02.

Checkpoint documental de 31/10/2026: a auditoria de capacidade encontrou
**0/12 ACs completos**, sete parciais e cinco ausentes. Pesquisas oficiais
atualizaram Auth0/Clerk e o quadro de elegibilidade 16/17. A primeira QA marcou
`NEEDS_WORK` porque faltava a publicação ANPD de 28/10; o relatório foi
corrigido e a QA final `c9bb748f…a905b9` aprovou somente a fidelidade
documental. O pacote owner-only `0f844828…3e0c` e seu QA
`91368bd3…a5eb6` não autorizam conta, sandbox, provider, SDK, convite ou
implementação. Em 31/10/2026, o owner aprovou `D02-E:1; D03-P:1; D04-M:1`
somente para refinamento documental, com recibo em
`outputs/financas-pessoais/docs/SAAS-D02-D04-OWNER-DIRECTION-RECEIPT-2026-10-31.md`.
D-02/D-03/D-04 continuam parciais; SAAS-02 permanece
`Draft / NO-GO` e a dependência SAAS-01 continua aberta.

Re-review documental de 31/10/2026: os artefatos D-02/D-03/D-04 receberam
QA inicial `NEEDS_WORK` por três findings de precisão. Após corrigir a contagem
D-03, neutralizar a autoridade do challenge D-04 e vincular o recibo ao hash do
pacote respondido, a revisão independente SHA-256
`8222c7b17ebef93905a80ad19bbd41ed45671fdcb8e5cbcaee10c818170132bc`
fechou Q01–Q03 e registrou `APPROVED_DOCUMENTARY_ONLY`. Isso não altera o
aceite formal de 0/12 nem autoriza provider, SDK, implementação ou beta.
