# Story SAAS-03 — Privacidade, ciclo de dados e atendimento da beta

## Status

Draft

Os fluxos técnicos e operacionais estão documentados para revisão, porém controlador, canal do titular, bases/finalidades, retenção, subprocessadores, textos jurídicos e autenticação recente permanecem pendentes. Esta story não autoriza tratamento de novos dados reais nem abertura da beta.

## Executor Assignment

```yaml
executor: "@dev"
quality_gate: "@architect"
quality_gate_tools:
  - privacy-data-flow-review
  - export-and-deletion-isolation-tests
  - retention-and-restore-rehearsal
  - support-redaction-review
  - npm-quality-gates
```

Privacy/Legal aprova conteúdo e base de tratamento; `@qa` valida a implementação e `@data-engineer` revisa exclusão, retenção e restauração.

## Story

**Como** titular de uma conta individual no Fôlego,
**quero** entender e exercer meus direitos, exportar meus dados, solicitar encerramento e acompanhar o atendimento,
**para** controlar meu ciclo de dados sem exposição a outra conta ou reaparecimento indevido após exclusão.

## Contexto e valor

A beta externa exige inventário, transparência, exportação, correção, exclusão, retenção, suporte e incidente operáveis. Os documentos atuais definem o processo e registram lacunas; não trazem autorização jurídica final nem prazos completos.

[Source: `outputs/financas-pessoais/docs/PRD-SAAS.md#privacidade-e-conta`]
[Source: `outputs/financas-pessoais/docs/DATA-INVENTORY-RETENTION.md#regras-para-uso-do-inventário`]
[Source: `outputs/financas-pessoais/docs/LGPD-PRIVACY-OPERATIONS.md#fluxo-de-solicitação-do-titular`]

## Rastreabilidade de requisitos

| Requisito | Cobertura nesta story |
|---|---|
| FR-005, FR-035–FR-039 | Direitos limitados à conta, exportação, exclusão acompanhável, inventário e auditoria sanitizada. |
| FR-054–FR-055 | CLI de solicitações/estado e regras server-side antes da UI. |
| NFR-001–NFR-008 | Isolamento, sessão recente, borda, secrets, redaction e abuso. |
| NFR-011–NFR-013 | Backup/restore e jobs de privacidade recuperáveis e inspecionáveis. |
| NFR-021–NFR-029 | Gates, observabilidade, ambientes, suporte, inventário, direitos e fornecedores. |
| CON-001–CON-004 | Piloto e dados preservados; nenhuma associação por email. |
| CON-008–CON-014 | PWA, conta individual, CLI first e ausência de prazos/métricas inventados. |

## Acceptance Criteria

`SAAS-ARCHITECTURE.md` registra este pacote como candidato, não como epic com AC numerados. Os critérios abaixo derivam dos requisitos identificados do PRD e dos contratos citados; nenhum AC de epic existente foi reescrito.

1. **Gate jurídico e operacional.** Controlador, contato/canal, papel do encarregado quando aplicável, owners, finalidades/bases por categoria, subprocessadores, transferências, retenção/descarte e textos versionados recebem aprovação humana antes de ativação. Campos pendentes impedem beta externa. *(FR-037, NFR-026–NFR-029)*
2. **CLI first.** CLI autenticada solicita e consulta exportação/exclusão, inspeciona estado sanitizado e reprocessa job autorizado sem imprimir dados financeiros, email, subject ou conteúdo bruto. Códigos de saída e JSON são testados. *(FR-054–FR-055, NFR-006, NFR-023, CON-011)*
3. **Registro da solicitação.** Cada pedido recebe protocolo, tipo, estado, timestamps, `account_id`, decisão e evidência mínima. Requests do cliente não escolhem outra conta; leitura e mutação cruzadas falham sem enumeração. *(FR-005, FR-036, NFR-001–NFR-003, NFR-027)*
4. **Exportação privada.** O fluxo `solicitada → preparando → pronta → expirada/falhou` exige sessão recente quando definido, gera formato aprovado, download privado e não cacheável e impede acesso por outra conta. Falha preserva estado e permite investigação por correlation ID. *(FR-035, NFR-008, NFR-013, NFR-027)*
5. **Correção e atendimento.** A pessoa é direcionada ao recurso ou pedido adequado; suporte recebe apenas protocolo, correlation ID, etapa e metadados permitidos. Senhas, tokens, snapshots, valores e anexos financeiros não entram no chamado. *(FR-038–FR-039, NFR-006, NFR-025–NFR-029)*
6. **Encerramento inequívoco.** A UI diferencia apagar registro, cancelar assinatura e encerrar conta; oferece exportação opcional; exige confirmação e autenticação recente; apresenta os efeitos aprovados sobre sessões, integrações, dados e conservação. *(FR-036, FR-039, NFR-008, NFR-027)*
7. **Execução por categoria.** Exclusão alcança conta, snapshot, histórico, cache servidor, recibos, exportações, filas e vínculos conforme matriz aprovada. Estado parcial explicita pendência externa; nenhum prazo é inventado. *(FR-036–FR-039, NFR-009, NFR-013, NFR-026–NFR-029)*
8. **Backups e não reintrodução.** Backups seguem janela aprovada; restore ensaiado não restaura uma conta excluída nem repete evento externo. Contagens, hashes, tombstone/regra equivalente e evidência sanitizada são verificáveis. *(NFR-011–NFR-012, NFR-027)*
9. **Integrações futuras isoladas.** Open Finance, billing e WhatsApp só recebem tratamento adicional após seus próprios contratos, fornecedores e atualizações de aviso/retenção; SAAS-03 não os ativa. *(NFR-029, CON-005–CON-007, CON-015–CON-018)*
10. **UI por último e acessível.** Após CLI/API/jobs, a Central de Privacidade cobre inventário aprovado, exportação, correção, exclusão e suporte com estados acompanháveis, foco/teclado/leitor de tela e 320/390/1440 px. *(NFR-014–NFR-016)*
11. **Testes, auditoria e incidente mínimo.** Contas A/B, sessão revogada, autenticação recente, replay, expiração, falha parcial, retry, restore, redaction e abuso são testados. Eventos administrativos são mínimos e não contêm conteúdo financeiro; suspeita de exposição, acesso cruzado ou falha de exclusão abre incidente, preserva evidência sanitizada e segue avaliação de Privacy/Security sem prometer prazo de notificação não aprovado. *(FR-038, NFR-001–NFR-008, NFR-021–NFR-029)*
12. **Limites.** Nenhum fluxo é disponibilizado a pessoa externa, nenhum texto draft é publicado e nenhum dado real é excluído/exportado até aprovação e autorização específicas. *(CON-001–CON-014)*

## Scope

### Inclui

- inventário técnico e registro de decisões aprovadas;
- pedidos de acesso/exportação/correção/exclusão e estados;
- retenção/descarte e proteção contra restauração indevida;
- protocolo e suporte mínimo sanitizado;
- CLI, jobs, observabilidade, UI e testes.

### Fora de escopo

- parecer jurídico ou definição automática de base legal/prazo;
- publicação dos drafts legais;
- contratação de operadores;
- cancelamento financeiro do gateway, revogação bancária ou tratamento de mídia sem stories próprias.

## Dependências e gates

- SAAS-01 e regras de sessão recente da SAAS-02.
- Aprovação humana de `DATA-INVENTORY-RETENTION`, aviso, termos e matriz de bases.
- Canal do titular, responsáveis, ferramenta de suporte e acesso mínimo definidos.
- Backup/restore e incidentes de SAAS-06 ensaiados antes da beta externa.

## Tasks / Subtasks

- [ ] **Task 1 — Fechar inventário e decisões** (AC: 1, 9, 12)
  - [ ] Registrar owners, bases, retenção, operadores e versões aprovadas.
  - [ ] Manter tratamentos futuros desativados.
- [ ] **Task 2 — Implementar domínio e CLI de privacy requests** (AC: 2–4)
  - [ ] Modelar estados, protocolo, idempotência e autorização por conta.
  - [ ] Implementar exportação privada e expiração.
- [ ] **Task 3 — Implementar exclusão/retenção** (AC: 6–8)
  - [ ] Orquestrar categorias e estados parciais sem apagar trilha indevidamente.
  - [ ] Ensaiar backup/restore e não reintrodução.
- [ ] **Task 4 — Integrar suporte e observabilidade** (AC: 5, 11)
  - [ ] Aplicar allowlist de campos, correlation ID e escalonamento de incidente de privacidade/segurança.
- [ ] **Task 5 — Adaptar UI por último** (AC: 10)
  - [ ] Criar Central de Privacidade e estados acessíveis.
- [ ] **Task 6 — Executar gates** (AC: 11–12)
  - [ ] Rodar testes A/B, falhas/retries/restore, lint, typecheck, testes e build.

## Dev Notes

- “Pendente” bloqueia tratamento real; retenção não pode ser configurada antes de decisão jurídica/privacidade. [Source: `outputs/financas-pessoais/docs/DATA-INVENTORY-RETENTION.md#regras-para-uso-do-inventário`]
- Exclusão abrange dado principal, histórico, cache, exportação, vínculo externo e fila; backup não pode reintroduzir conta excluída. [Source: `outputs/financas-pessoais/docs/DATA-INVENTORY-RETENTION.md#regras-para-uso-do-inventário`]
- O fluxo do titular passa por recebimento/protocolo, verificação, descoberta/decisão, execução/evidência e comunicação. [Source: `outputs/financas-pessoais/docs/LGPD-PRIVACY-OPERATIONS.md#fluxo-de-solicitação-do-titular`]
- Aviso e termos atuais estão marcados “NÃO PUBLICAR”; preencher não substitui revisão especializada. [Source: `outputs/financas-pessoais/docs/BETA-PRIVACY-NOTICE-DRAFT.md#natureza-do-documento`] [Source: `outputs/financas-pessoais/docs/BETA-TERMS-DRAFT.md#natureza-do-documento`]
- Suporte não autentica por email/nome/telefone e não recebe conteúdo financeiro bruto. [Source: `outputs/financas-pessoais/docs/SUPPORT-PLAYBOOK.md#dados-permitidos-no-chamado`]
- Não há `accumulated-context.md`; a coerência foi verificada contra SAAS-01, PRD, UX, inventário e runbooks.

## Security and QA

- Unitários: estados, idempotência, expiração, matriz de retenção e redaction.
- Integração: geração/download, deleção por categoria, falha parcial e workers/jobs.
- Negativos: A/B, sessão revogada, forged ownership, replay, link expirado, restore indevido.
- E2E: Central de Privacidade, autenticação recente, estados parciais, teclado/leitor de tela/mobile.
- Gates: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`; revisão Data/Privacy/Security e parecer QA.

## 🤖 CodeRabbit Integration

> **CodeRabbit Integration**: Aplicável à revisão do PR
>
> A revisão via CLI segue o gate de DevOps da publicação. Revisões manuais e testes exigidos pela story continuam obrigatórios.

## [AUTO-DECISION]

- Prazo/retenção/base legal? → Permanecem pendentes (reason: documentos proíbem inventar valores ou classificação jurídica).
- Publicar os drafts? → Não (reason: ambos exigem preenchimento e revisão humana especializada).
- Status? → Draft (reason: fluxo implementável está descrito, mas decisões jurídicas e operacionais bloqueiam desenvolvimento integral/ativação).
- ClickUp? → Somente artefato local (reason: nenhum vínculo autorizado).

## Checklist da Story

- [x] Escopo, não escopo, rastreabilidade, segurança e QA explícitos.
- [x] CLI first, observabilidade e UI por último.
- [x] Estados de exportação/exclusão/suporte testáveis.
- [x] Story-draft-checklist aplicada.
- [ ] Controlador, canal, bases, retenção e operadores aprovados.
- [ ] Aviso/termos revisados e versionados.
- [ ] Autenticação recente e backup/restore aprovados.

## Story Draft Validation

| Categoria | Status | Evidência ou lacuna |
|---|---|---|
| Goal & Context Clarity | PASS | Direitos e ciclo de dados estão delimitados. |
| Technical Implementation Guidance | PARTIAL | Fluxos técnicos claros; matriz jurídica e prazos pendentes. |
| Reference Effectiveness | PASS | Fontes específicas e estados documentais citados. |
| Self-Containment | PASS | Categorias, estados, segurança e falhas resumidos. |
| Testing Guidance | PASS | Isolamento, jobs, restore, redaction e E2E cobertos. |
| CodeRabbit Integration | Pendente na implementação | Registrar escopo, resultado e resolução dos achados na revisão do PR. |

**Assessment:** NEEDS REVISION antes de desenvolvimento completo. Clareza: 8/10. Bloqueios: responsáveis, canal, bases, retenção, operadores, textos e autenticação recente.

## File List planejada

### Criado nesta preparação

- `docs/stories/SAAS-03.story.md`
- `outputs/financas-pessoais/qa/SAAS-D06-RETENTION-DELETION-RESTORE-CAPABILITY-REVIEW-2026-10-31.md`
- `outputs/financas-pessoais/qa/SAAS-D07-SUPPORT-OPERATIONS-CAPABILITY-REVIEW-2026-10-31.md`
- `outputs/financas-pessoais/qa/SAAS-D06-D07-CAPABILITY-REFRESH-QA-REVIEW-2026-10-31.md`
- `outputs/financas-pessoais/qa/SAAS-D06-BRAZIL-RETENTION-DELETION-OFFICIAL-RESEARCH-2026-10-31.md`
- `outputs/financas-pessoais/qa/SAAS-D07-SUPPORT-OPERATING-CONTRACT-PROPOSAL-2026-10-31.md`
- `outputs/financas-pessoais/qa/SAAS-D06-D07-PROPOSALS-QA-REVIEW-2026-10-31.md`

### Atualizado nesta preparação

- `outputs/financas-pessoais/docs/OPEN-DECISIONS-REGISTER.md`
- `outputs/financas-pessoais/qa/IMPLEMENTATION-GOAL-TRACKER.md`

### Áreas previstas para implementação, a confirmar

- módulo server-side e CLI de privacy requests;
- persistência de protocolo/estado e jobs de exportação/exclusão;
- Central de Privacidade na PWA;
- testes de isolamento, retenção, backup/restore e E2E;
- documentação/runbooks aprovados de privacidade e suporte.

## Change Log

| Data | Versão | Alteração | Responsável |
|---|---|---|---|
| 2026-10-15 | 0.1 | Draft criado com gates jurídicos e operacionais explícitos. | River (@sm) |
| 2026-10-31 | 0.2 | Capacidades D-06/D-07 revalidadas e aprovadas por QA somente no plano estático. D-06 continua Pendente, D-07 Parcial e a story Draft/NO-GO. | Data Engineer, PO e QA, sob coordenação |
| 2026-10-31 | 0.3 | Pesquisa oficial D-06 e contrato operacional D-07 preparados; QA verificou fontes, oito exercícios e cinco gates com `APPROVED_STATIC_ONLY`. Aplicabilidade/política e execução continuam pendentes. | Analyst, Architect e QA, sob coordenação |

## Dev Agent Record

Não iniciado. Preencher somente após autorização.

## QA Results

Checkpoint estático de 31/10/2026: o refresh D-06 revalidou 38/38 categorias,
11 tabelas e três migrations, com zero entidades/rotas de privacidade e sem
prova de não reintrodução após restore. O refresh D-07 classificou 12 dimensões
em nove documentais, três parciais e zero operacionais. O QA independente
`07612897…8e7691` registrou `APPROVED_STATIC_ONLY`, zero must-fix. Nenhum
runtime, banco, exclusão, restore, canal ou dado real foi exercitado; isso não
aprova tratamento real nem altera o status Draft/NO-GO.

Segundo checkpoint estático de 31/10/2026: a pesquisa D-06 separou fatos
oficiais, interpretação operacional e perguntas especializadas em 20 temas e
13 fontes. O contrato D-07 detalhou filas, RBAC, handoff, redaction, oito
exercícios e cinco gates, sem escolher ferramenta/endereço/SLA. O QA
`f8f2e6e2…e0d88c` registrou `APPROVED_STATIC_ONLY`, zero must-fix. Jurídico e
Privacidade ainda precisam confirmar consolidação, enquadramento e política por
categoria; Operations ainda precisa aceitar e demonstrar capacidade.
