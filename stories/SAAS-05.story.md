# Story SAAS-05 — Planos, entitlements e ciclo de cobrança

## Status

Backlog

Não há oferta, nomes de planos, preços, limites, gateway, política de cancelamento/reembolso, tratamento fiscal ou suporte aprovados. A arquitetura define portas e invariantes, mas esta fase permanece bloqueada para implementação integrada e cobrança real.

## Executor Assignment

```yaml
executor: "@dev"
quality_gate: "@architect"
quality_gate_tools:
  - billing-provider-contract-review
  - entitlement-authorization-tests
  - webhook-reconciliation-tests
  - cancellation-refund-support-review
  - npm-quality-gates
```

Finance/Legal aprova oferta, fiscal, cancelamento e estorno; `@qa` valida o fluxo; DevOps só configura ambientes/segredos após autorização.

## Story

**Como** pessoa com conta no Fôlego,
**quero** entender meu plano, contratar, cancelar e acompanhar falhas ou estornos,
**para** saber quais capacidades estão ativas sem que o navegador ou o retorno do checkout conceda acesso indevido.

## Contexto e valor

O gateway futuro processa cartão em checkout hospedado e emite eventos. O Fôlego normaliza eventos, concilia assinatura e mantém `entitlements` como fonte server-side de autorização. Cancelar assinatura não exclui conta nem dados.

[Source: `outputs/financas-pessoais/docs/SAAS-ARCHITECTURE.md#assinatura-e-planos`]
[Source: `outputs/financas-pessoais/docs/SAAS-UX-SPEC.md#planos-cobrança-e-cancelamento--saas-05`]

## Rastreabilidade de requisitos

| Requisito | Cobertura nesta story |
|---|---|
| FR-005 | Assinatura e entitlement limitados à conta autenticada. |
| FR-047–FR-051 | Entitlement server-side, cliente não confiável, eventos conciliáveis, ciclo e checkout sem cartão no app. |
| FR-053–FR-055 | CLI de consulta de entitlement, operação e regras server-side. |
| NFR-001–NFR-013 | Isolamento, autenticação, webhook, secrets, logs, idempotência e jobs. |
| NFR-018–NFR-025 | Orçamentos medidos, processamento assíncrono, gates, observabilidade e suporte. |
| NFR-026–NFR-029 | Tratamento, fornecedor, retenção e atualização de aviso. |
| CON-007 | Gateway, oferta, fiscal e suporte são dependências obrigatórias. |
| CON-008–CON-014 | PWA, conta individual, CLI first e nenhum preço/limite inventado. |

## Acceptance Criteria

`SAAS-ARCHITECTURE.md` registra este pacote como candidato, não como epic com AC numerados. Os critérios abaixo derivam dos requisitos identificados do PRD e dos contratos citados; nenhum AC de epic existente foi reescrito.

1. **Gate de oferta e operação.** Antes da integração, Product e Finance/Legal aprovam oferta, planos, preço, período/limites quando existirem, gateway, contratos, fiscal, cancelamento, arrependimento/reembolso/estorno, inadimplência, comunicação e suporte. Nenhum placeholder vira regra de produção. *(FR-047–FR-051, NFR-026–NFR-029, CON-007, CON-014)*
2. **CLI first.** CLI autenticada consulta entitlement efetivo, inspeciona evento/conciliação sanitizados e reprocessa evento autorizado sem alterar cobrança manualmente ou imprimir dados de cartão/PII. *(FR-053–FR-055, NFR-006, NFR-023, CON-011)*
3. **Porta de gateway.** `BillingProvider` normaliza cliente, assinatura e eventos sem acoplar o domínio a fornecedor. Segredos ficam no servidor e checkout hospedado recebe somente dados mínimos aprovados. *(FR-049–FR-051, NFR-004–NFR-006, NFR-029)*
4. **Entitlement server-side.** Plano, estado, limites e validade são lidos do registro interno conciliado. Cliente, query/header/body e retorno do checkout nunca concedem permissão; cada ação protegida revalida a autorização no servidor. *(FR-047–FR-048, NFR-001–NFR-003)*
5. **Webhook autenticado e idempotente.** Assinatura/segredo, timestamp, schema, tamanho e replay são validados. Evento é persistido uma vez, processado assincronamente e mantém trilha de tentativas/resultado. Duplicata e ordem invertida convergem sem acesso duplicado. *(FR-049, NFR-003–NFR-007, NFR-013)*
6. **Conciliação antes de acesso.** Retorno do browser exibe processamento; somente evento conciliado atualiza entitlement. Divergência fica inspecionável, gera alerta e não ativa plano otimista. *(FR-047–FR-050, NFR-013, NFR-020, NFR-023–NFR-025)*
7. **Ciclo completo aprovado.** Sem assinatura, checkout iniciado, pendente, ativa, ação necessária, falha, cancelamento agendado quando suportado, cancelada, estornada e restaurada têm transições testadas conforme contrato escolhido. *(FR-050, NFR-016)*
8. **Cancelamento separado da conta.** A interface informa efeito/data somente quando vier da fonte de verdade, preserva conta/dados e oferece estado acompanhável. Encerramento da conta orquestra billing sem confundir os dois atos. *(FR-050, FR-036, NFR-016, NFR-027)*
9. **Falha, estorno e restauração.** Cada estado explica impacto e próximo passo; suporte usa protocolo/correlation ID sem cartão completo. Retries não cobram nem restauram acesso duas vezes. *(FR-049–FR-051, NFR-006, NFR-013, NFR-025)*
10. **Observabilidade e conciliação.** Métricas sanitizadas cobrem evento recebido/validado/processado, divergência, idade, entitlement e reprocessamento. Runbook identifica fonte de verdade, pausa segura e correção auditada. *(NFR-006, NFR-023–NFR-025)*
11. **UI por último.** Após porta, CLI, webhook, conciliação e autorização testados, a PWA mostra oferta aprovada, checkout, plano e estados em fluxo acessível/mobile. Nenhum valor fictício é apresentado. *(NFR-014–NFR-017, CON-014)*
12. **Limites.** Nenhuma cobrança real, contratação, configuração de produção, publicação ou dado completo de cartão ocorre sem gates e autorização específicos. *(FR-051, CON-007)*

## Scope

### Inclui

- porta de billing e adapter aprovado;
- checkout hospedado e retorno pendente;
- eventos, conciliação e entitlements;
- cancelamento, falha, estorno e restauração;
- CLI, observabilidade, suporte e PWA por último.

### Fora de escopo

- inventar plano, preço, limite, prazo ou política;
- armazenar cartão completo;
- exclusão de conta como sinônimo de cancelamento;
- emissão fiscal sem decisão aprovada;
- ativar cobrança real nesta story draft.

## Dependências e gates

- SAAS-01/02/03 para conta, sessão recente e privacidade.
- SAAS-06 para segurança, secrets, alertas e incidente.
- Oferta validada, gateway/contrato, fiscal, reembolso/estorno e suporte aprovados.
- SAAS-07 e go/no-go antes de beta paga.

## Tasks / Subtasks

- [ ] **Task 1 — Fechar oferta, contrato e regras** (AC: 1, 12)
- [ ] **Task 2 — Implementar porta, modelo e CLI** (AC: 2–4)
- [ ] **Task 3 — Implementar webhook e conciliação** (AC: 5, 6, 10)
- [ ] **Task 4 — Implementar ciclo/cancelamento/estorno** (AC: 7–9)
- [ ] **Task 5 — Executar isolamento, replay, ordem e divergência** (AC: 4–10)
- [ ] **Task 6 — Adaptar PWA por último** (AC: 11)
- [ ] **Task 7 — Rodar lint, typecheck, testes, build e QA** (AC: 10–12)

## Dev Notes

- A arquitetura exige porta `BillingProvider`; o núcleo conhece apenas cliente externo, assinatura e eventos normalizados. [Source: `outputs/financas-pessoais/docs/SAAS-ARCHITECTURE.md#assinatura-e-planos`]
- `entitlements` é fonte de verdade; frontend pode ocultar controle, mas servidor sempre revalida. [Source: `outputs/financas-pessoais/docs/SAAS-ARCHITECTURE.md#assinatura-e-planos`]
- O retorno do checkout não ativa acesso antes do webhook conciliado. [Source: `outputs/financas-pessoais/docs/SAAS-UX-SPEC.md#planos-cobrança-e-cancelamento--saas-05`]
- O gateway, oferta, fiscal e políticas permanecem explicitamente pendentes. [Source: `outputs/financas-pessoais/docs/PRD-SAAS.md#assinatura-fase-futura`]
- Não há `accumulated-context.md`; a coerência foi verificada com SAAS-01, PRD, arquitetura, UX e documentos de privacidade/operação.

## Security and QA

- Unitários: máquina de estados, autorização, idempotência e normalização.
- Contrato: assinatura, replay, ordem invertida, duplicata e schema/tamanho.
- Integração: checkout sandbox autorizada, conciliação, cancelamento, estorno e restauração.
- Negativos: A/B, plano forjado, retorno falso, secret ausente, divergência e retry.
- Gates: lint, typecheck, testes, build; varredura sem cartão/secret; revisão Finance/Legal e QA.

## 🤖 CodeRabbit Integration

> **CodeRabbit Integration**: Aplicável à revisão do PR
>
> A revisão via CLI segue o gate de DevOps da publicação. Revisões manuais e testes exigidos pela story continuam obrigatórios.

## [AUTO-DECISION]

- Gateway/preço/planos? → Pendente (reason: PRD proíbe invenção e exige validação própria).
- Cancelamento/reembolso/fiscal? → Gate humano antes de implementação integrada (reason: CON-007).
- Status? → Backlog (reason: não há oferta nem fornecedor aprovados).
- ClickUp? → Local apenas (reason: nenhum vínculo autorizado).

## Checklist da Story

- [x] Rastreabilidade, ciclo, segurança e QA explícitos.
- [x] CLI first, observabilidade e UI por último.
- [x] Story-draft-checklist aplicada.
- [ ] Oferta, gateway, contrato, fiscal e suporte aprovados.
- [ ] Dependências anteriores aprovadas.
- [ ] Sandbox/ambiente autorizados.

## Story Draft Validation

| Categoria | Status | Evidência ou lacuna |
|---|---|---|
| Goal & Context Clarity | PASS | Entitlement e ciclo de cobrança bem definidos. |
| Technical Implementation Guidance | PARTIAL | Porta/invariantes claros; gateway e políticas ausentes. |
| Reference Effectiveness | PASS | Arquitetura, UX e PRD específicos. |
| Self-Containment | PASS | Estados, fontes de verdade e limites resumidos. |
| Testing Guidance | PASS | Replay, conciliação, A/B e ciclo completo cobertos. |
| CodeRabbit Integration | Pendente na implementação | Registrar escopo, resultado e resolução dos achados na revisão do PR. |

**Assessment:** BLOCKED para desenvolvimento integrado. Clareza: 8/10. Refinar após oferta, gateway, fiscal e políticas.

## File List planejada

- `docs/stories/SAAS-05.story.md`
- `outputs/financas-pessoais/qa/SAAS-D11-BRAZIL-CANCELLATION-REFUND-OFFICIAL-RESEARCH-2026-10-31.md`
- `outputs/financas-pessoais/qa/SAAS-D11-CANCELLATION-REFUND-POLICY-CONTRACT-PROPOSAL-2026-10-31.md`
- `outputs/financas-pessoais/qa/SAAS-D11-RESEARCH-AND-CONTRACT-QA-REVIEW-2026-10-31.md`
- `outputs/financas-pessoais/qa/SAAS-D10-BILLING-PROVIDER-ELIMINATION-DOSSIER-2026-10-31.md`
- `outputs/financas-pessoais/qa/SAAS-D10-BILLING-PROVIDER-ELIMINATION-DOSSIER-QA-REVIEW-2026-10-31.md`
- porta/adapter billing, persistência de eventos/entitlements e CLI, caminhos finais a confirmar;
- rotas checkout/webhook/status/cancelamento e UI Plano e cobrança;
- testes contratuais, A/B, conciliação e E2E;
- runbook de billing/suporte aprovado.

## Change Log

| Data | Versão | Alteração | Responsável |
|---|---|---|---|
| 2026-10-15 | 0.1 | Backlog criado sem inventar oferta, fornecedor ou valores. | River (@sm) |
| 2026-10-31 | 0.2 | Pesquisa oficial e contrato vendor-neutral D-11 preparados; QA confirmou fontes, transição normativa, 20 cenários e limites com `APPROVED_DOCUMENTARY_ONLY`. Story permanece Backlog/NO-GO. | Analyst, Architect e QA, sob coordenação |
| 2026-10-31 | 0.3 | Ficha eliminatória D-10 compara três candidatos em 24 critérios e 30 ensaios futuros; QA documental aprovou sem selecionar fornecedor. Story permanece Backlog/NO-GO. | Architect e QA, sob coordenação |

## Dev Agent Record

Não iniciado.

## QA Results

Checkpoint documental de 31/10/2026: pesquisa D-11 em dez fontes/dez temas e
contrato vendor-neutral com 20 cenários futuros foram revisados. O QA
independente `0e392d97…23625` registrou `APPROVED_DOCUMENTARY_ONLY / PASS`,
zero must-fix, inclusive para a transição do Decreto 13.135/2026 com vigência
calculada em 02/11. Nenhum fluxo de gateway, cobrança ou entitlement foi
executado; política, aplicabilidade e testes de software continuam pendentes.

Checkpoint D-10 de 31/10/2026: a ficha eliminatória vendor-neutral contém 24
critérios, 72 células comparáveis e 30 ensaios futuros. O QA independente
`24429cc9…fb3e62` registrou `APPROVED_DOCUMENTARY_ONLY / PASS`, zero must-fix.
Stripe permanece apenas primeiro candidato documental; Mercado Pago e
Pagar.me/Stone continuam comparáveis. Nenhum provider, conta, SDK, sandbox ou
ensaio foi utilizado.
