# Story SAAS-08 — Entrada oficial pelo WhatsApp

## Status

Backlog

A arquitetura canônica existe, mas conta oficial/WABA/número, contrato/configuração, opt-in, processadores de OCR/transcrição/IA, formatos/limites, retenção, suporte, custo e ambientes não estão aprovados. Nenhuma mensagem real, template ou mídia é autorizada por esta story.

## Executor Assignment

```yaml
executor: "@dev"
quality_gate: "@architect"
quality_gate_tools:
  - official-whatsapp-contract-review
  - webhook-signature-replay-tests
  - media-quarantine-security-tests
  - proposal-confirmation-reversal-tests
  - privacy-and-redaction-review
  - npm-quality-gates
```

Security/Privacy revisam canal/mídia; `@data-engineer` revisa modelo/idempotência; `@qa` valida a entrega. Contratação/configuração externa exige autorização própria.

## Story

**Como** pessoa autenticada no Fôlego,
**quero** vincular meu WhatsApp e enviar texto, áudio, foto ou documento para gerar uma proposta revisável,
**para** registrar uma operação financeira com confirmação, rastreabilidade e reversão sem mutação silenciosa.

## Contexto e valor

O WhatsApp é canal de entrada e retorno curto; PWA/CLI permanecem independentes. A primeira beta exige confirmação de toda proposta. Vínculo nasce na PWA com desafio único; webhook só autentica/persiste/enfileira; mídia passa por quarentena/scan; extração é não confiável; core financeiro executa a mutação confirmada.

[Source: `outputs/financas-pessoais/docs/WHATSAPP-INTEGRATION-ARCHITECTURE.md#arquitetura`]
[Source: `outputs/financas-pessoais/docs/SAAS-UX-SPEC.md#whatsapp-vínculo-proposta-e-confirmação--saas-08beta-própria`]

## Rastreabilidade de requisitos

| Requisito | Cobertura nesta story |
|---|---|
| FR-001–FR-008 | Vínculo à conta e sessão recente; cliente/número não escolhe owner. |
| FR-009–FR-020 | Mutação, centavos/data, validação, revisão e idempotência do core. |
| FR-056–FR-066 | Vínculo, formatos, proposta, mídia, extração, confirmação, webhook, resposta, reversão e desvínculo. |
| FR-052–FR-055 | CLI de estado/reprocessamento/auditoria antes da UI. |
| NFR-001–NFR-013, NFR-018–NFR-029 | Isolamento, jobs, limites, observabilidade, operação e privacy. |
| NFR-030–NFR-036 | Segurança oficial do webhook/mídia/conteúdo, etapas, redaction, contingência e testes. |
| CON-015–CON-018 | Somente API oficial; gates próprios; número não autentica; ambiguidade não grava. |

## Acceptance Criteria

`SAAS-ARCHITECTURE.md` registra este pacote como candidato, não como epic com AC numerados. Os critérios abaixo derivam dos requisitos identificados do PRD e do contrato arquitetural; nenhum AC de epic existente foi reescrito.

1. **Gate oficial e de privacidade.** Antes de integração, Product/Architect/Security/Privacy aprovam Cloud API oficial ou parceiro oficial, WABA/número de desenvolvimento, contrato/configuração, opt-in, papéis, região/suboperadores, retenção/descarte, formatos/limites, antimalware, OCR/transcrição/IA, custo e suporte. Nenhum gateway não oficial/WhatsApp Web é aceito. *(FR-057, FR-059–FR-060, NFR-026–NFR-032, CON-015–CON-016)*
2. **CLI first.** CLI autenticada consulta vínculo/estado sanitizado, inspeciona etapa/job por ID interno, reprocessa falha autorizada e desvincula sem imprimir número completo, mensagem, mídia, transcrição ou dado financeiro. *(FR-054–FR-055, NFR-034, CON-011)*
3. **Vínculo verificável.** Sessão autenticada cria desafio hash, curto, expirável e de uso único para `account_id`; somente mensagem do mesmo número pela API oficial conclui vínculo. Número/`wa_id` pertence a no máximo uma conta ativa; troca exige sessão recente, revogação e novo desafio. *(FR-056, NFR-001–NFR-003, CON-017)*
4. **Webhook autenticado/idempotente.** GET valida `hub.mode=subscribe` e o token de verificação e retorna `hub.challenge` em texto puro. POST valida `X-Hub-Signature-256` sobre o corpo bruto e verifica WABA/phone permitidos, schema, tamanho, timestamp e replay. O POST retorna 2xx somente após persistência durável; evento desconhecido/status não vira lançamento. *(FR-057, FR-063, NFR-030, NFR-033)*
5. **Fila e estados observáveis.** Recepção, download, quarentena, scan, extração, proposta e resposta são jobs separados com retry limitado e falha inspecionável. O fluxo preserva ID externo e estados `received → queued → media_ready → extracted → pending_confirmation | committed | rejected → acknowledged`. *(FR-058, FR-063, NFR-013, NFR-033)*
6. **Texto não confiável.** Parser normaliza texto sem executar comandos/HTML/links; produz proposta estruturada e esquema determinístico. Prompt injection ou instrução no conteúdo não controla sistema, conta, ferramenta ou core. *(FR-058, FR-061, NFR-032)*
7. **Mídia segura.** Download oficial usa allowlist de host/formato, limite configurado, timeout, MIME real, extensão/checksum quando disponível, quarentena privada criptografada e scan. Redirect estranho, executável, arquivo ativo/protegido/desconhecido ou excesso é recusado. Binário não entra em D1/log/prompt/erro. *(FR-059–FR-060, NFR-031–NFR-034)*
8. **OCR/transcrição por portas.** Fornecedores aprovados recebem apenas o mínimo; versão/tentativa/resultado sanitizado são rastreáveis; indisponibilidade deixa proposta pendente/falha e PWA/CLI continuam disponíveis. *(FR-060, NFR-032–NFR-035)*
9. **Proposta antes de mutação.** Toda entrada cria proposta com origem/event ID/campos/evidência/estado. Na beta inicial toda proposta exige confirmação. Valor/data/tipo/categoria/conta ausente ou ambíguo, múltiplos totais, transferência, parcelamento, duplicidade ou conflito nunca gravam automaticamente. *(FR-058, FR-061, CON-018)*
10. **Confirmação pelo core.** Proposta confirmada usa a mesma validação, autorização, centavos/data, mutation ID, idempotência e revisão da CLI/PWA. Retry/evento fora de ordem não duplica; falha na resposta após commit não reexecuta a mutação. *(FR-062–FR-064, NFR-033, NFR-036)*
11. **Rastreabilidade e reversão.** A pessoa consulta mensagem→proposta→lançamento por metadados permitidos, corrige/rejeita proposta e reverte lançamento por nova operação versionada, preservando origem. “Desfazer” não apaga trilha. *(FR-065, NFR-027)*
12. **Desvínculo e retenção.** Sessão autenticada desvincula; mensagens posteriores não geram proposta; lançamentos confirmados não somem. Exportação/exclusão abrangem vínculo, mensagens, propostas e mídia segundo política aprovada. *(FR-066, NFR-026–NFR-029)*
13. **Respostas e UI por último.** Canal informa recebimento/pendência/confirmação/falha sem saldo/histórico; PWA administra vínculo, proposta, correção, confirmação, reversão e desvínculo com estados acessíveis/mobile. *(FR-064–FR-066, NFR-014–NFR-016, NFR-034)*
14. **Testes e limites.** Suites cobrem vínculo indevido/número reutilizado, spoofing/replay, ordem, mídia maliciosa/excessiva, prompt injection, ambiguidade, duplicata, falha parcial, desvínculo/retenção/reversão e contas A/B. Nenhuma conta/mensagem/mídia real é criada antes de autorização. *(NFR-036, CON-016)*

## Scope

### Inclui

- Cloud API oficial, vínculo e desafio;
- texto, áudio, foto e PDF/imagem aprovados;
- webhook, fila, mídia/quarentena/scan e portas de extração;
- proposta, esclarecimento, confirmação, rejeição e reversão;
- desvínculo, privacidade, observabilidade, CLI e PWA por último.

### Fora de escopo

- WhatsApp Web, scraping, sessão pessoal ou gateway não oficial;
- ler conversas privadas/contatos ou usar número como autenticação;
- vídeo, executáveis, arquivos ativos/protegidos e formatos não aprovados;
- automação sem confirmação na beta inicial;
- contratar fornecedor, criar WABA/número/template ou enviar mensagem real.

## Dependências e gates

- SAAS-01/02/03/06 aprovadas; SAAS-07 antes de beta externa do canal.
- Conta oficial, WABA/número de desenvolvimento e Cloud API oficial aprovados.
- Política/contratos de mídia, Meta, OCR, transcrição/IA e suporte aprovados.
- Threat model, retenção, formatos/limites e ambiente separados definidos.

## Tasks / Subtasks

- [ ] **Task 1 — Fechar contratos, privacy e threat model** (AC: 1, 14)
- [ ] **Task 2 — Implementar vínculo e CLI** (AC: 2, 3, 12)
- [ ] **Task 3 — Implementar webhook/fila/estados** (AC: 4, 5)
- [ ] **Task 4 — Implementar segurança de texto/mídia** (AC: 6–8)
- [ ] **Task 5 — Implementar proposta/confirmação/reversão** (AC: 9–11)
- [ ] **Task 6 — Implementar resposta e PWA por último** (AC: 13)
- [ ] **Task 7 — Executar matriz NFR-036 e gates** (AC: 14)
- [ ] **Task 8 — Rodar lint, typecheck, testes, build e QA** (AC: 4–14)

## Dev Notes

- Plataforma permitida: WhatsApp Business Platform / Cloud API oficial da Meta, diretamente ou por parceiro oficial posteriormente selecionado. [Source: `outputs/financas-pessoais/docs/WHATSAPP-INTEGRATION-ARCHITECTURE.md#plataforma`]
- Webhook só autentica, valida, persiste/deduplica e responde; trabalhos demorados são jobs separados. [Source: `outputs/financas-pessoais/docs/WHATSAPP-INTEGRATION-ARCHITECTURE.md#arquitetura`]
- Modelo canônico inclui `whatsapp_links`, `whatsapp_link_challenges`, `inbound_messages`, `media_objects`, `extraction_jobs`, `transaction_proposals` e `outbound_messages`. [Source: `outputs/financas-pessoais/docs/WHATSAPP-INTEGRATION-ARCHITECTURE.md#modelo-de-dados`]
- `ProposedTransaction` usa tipo, `amountCents`, data, descrição, categoria, confiança, sourceMessageId e evidências; fornecedor e limiar não estão definidos. [Source: `outputs/financas-pessoais/docs/WHATSAPP-INTEGRATION-ARCHITECTURE.md#extração-e-proposta`]
- Não há `accumulated-context.md`; a coerência foi verificada com PRD, SAAS-01, UX, privacy e arquitetura WhatsApp.

## Security and QA

- Matriz NFR-036 integral, mais A/B para vínculo/mensagem/mídia/proposta.
- GET com token válido e inválido, retorno do desafio e ausência de persistência. POST com assinatura, WABA/phone, timestamp, replay e corpo bruto.
- MIME/bytes/redirect/checksum/scan/quarentena/TTL e prompt injection.
- Idempotência do commit versus falha de resposta, reversão e retenção.
- Logs/tickets sem número/conteúdo/mídia/transcrição/financeiro.
- Lint, typecheck, testes, build, E2E Chromium/WebKit/mobile e parecer QA.

## 🤖 CodeRabbit Integration

> **CodeRabbit Integration**: Aplicável à revisão do PR
>
> A revisão via CLI segue o gate de DevOps da publicação. Revisões manuais e testes exigidos pela story continuam obrigatórios.

## [AUTO-DECISION]

- Nome da story? → SAAS-08 (reason: sequência canônica de `SAAS-ARCHITECTURE.md`; nenhuma duplicata WhatsApp).
- Fornecedor/formatos/limites/confiança? → Pendentes (reason: arquitetura exige decisão e medição; não há números aprovados).
- Automação inicial? → Toda proposta exige confirmação (reason: arquitetura define esse modo para a beta inicial).
- Status? → Backlog (reason: contratos, conta oficial, processadores, retenção e suporte faltam).
- ClickUp? → Local apenas.

## Checklist da Story

- [x] FR-056–066, NFR-030–036 e CON-015–018 rastreados.
- [x] CLI first, webhook assíncrono, mídia segura e UI por último.
- [x] Story-draft-checklist aplicada.
- [ ] Conta oficial/API/contratos/processadores aprovados.
- [ ] Privacidade, retenção, formatos/limites e suporte aprovados.
- [ ] Dependências anteriores e ambiente de teste aprovados.

## Story Draft Validation

| Categoria | Status | Evidência ou lacuna |
|---|---|---|
| Goal & Context Clarity | PASS | Canal, benefício e limites claros. |
| Technical Implementation Guidance | PARTIAL | Arquitetura detalhada; fornecedores/limites/contratos faltam. |
| Reference Effectiveness | PASS | Arquitetura/UX/PRD específicos. |
| Self-Containment | PASS | Vínculo, pipeline, modelo, estados e erros resumidos. |
| Testing Guidance | PASS | NFR-036 e cenários adicionais cobertos. |
| CodeRabbit Integration | Pendente na implementação | Registrar escopo, resultado e resolução dos achados na revisão do PR. |

**Assessment:** BLOCKED para integração. Clareza: 9/10. Refinar após gates oficiais, privacidade e processadores.

## File List planejada

- `docs/stories/SAAS-08.story.md`
- `outputs/financas-pessoais/qa/SAAS-D12-OFFICIAL-WHATSAPP-CHANNEL-CONTRACT-PROPOSAL-2026-10-31.md`
- `outputs/financas-pessoais/qa/SAAS-D13-MEDIA-PROCESSING-ELIMINATION-DOSSIER-2026-10-31.md`
- `outputs/financas-pessoais/qa/SAAS-D12-D13-CONTRACTS-QA-REVIEW-2026-10-31.md`
- módulo de vínculo/webhook/fila/mídia/extrator/propostas no monólito, caminhos finais a confirmar;
- persistência das entidades canônicas e CLI operacional;
- PWA para vínculo/propostas/reversão/desvínculo;
- testes de webhook, mídia, A/B, idempotência, E2E e runbook do canal.

## Change Log

| Data | Versão | Alteração | Responsável |
|---|---|---|---|
| 2026-10-15 | 0.1 | Backlog canônico SAAS-08 criado com pipeline seguro e gates oficiais. | River (@sm) |
| 2026-10-31 | 0.2 | Contrato D-12 e ficha eliminatória D-13 preparados; QA aprovou somente a consistência documental, preservando escolhas abertas, texto antes de mídia e NO-GO operacional. | Architect, Data Engineer e QA, sob coordenação |

## Dev Agent Record

Não iniciado.

## QA Results

Checkpoint documental de 31/10/2026: D-12 contém 22 cláusulas e 60 cenários;
D-13 contém 36 critérios, quatro famílias/144 células e 48 cenários. O QA
`cc699ae9…798f92` registrou `PASS / APPROVED_DOCUMENTARY_ONLY`, zero must-fix.
Fontes Meta com `429`/login ficaram `UNVERIFIED_CURRENT`; nenhuma conta,
mensagem, mídia, fornecedor ou runtime foi criado ou testado.
