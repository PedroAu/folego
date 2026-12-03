# Fôlego — arquitetura de integração oficial com WhatsApp

Data: 15/10/2026. Estado: arquitetura proposta para fase posterior à fundação de conta e identidade. Não autoriza cadastro na Meta, contratação, envio de mensagens ou implementação.

## Objetivo

Permitir que uma pessoa vinculada ao Fôlego envie texto, áudio, foto ou documento para o número oficial do produto e transforme esse conteúdo em um registro financeiro. O WhatsApp é um canal de entrada e retorno rápido; a PWA continua sendo o lugar para revisar histórico, corrigir dados, administrar conta e exercer direitos de privacidade.

Exemplos de entrada:

- texto: “gastei 42,90 no mercado hoje”;
- áudio descrevendo uma receita ou despesa;
- foto de cupom, nota ou comprovante;
- documento com um ou mais lançamentos, sujeito a limites e confirmação.

O módulo não movimenta dinheiro, lê conversas privadas fora do número comercial, acessa contatos do aparelho nem transforma mensagens de terceiros em autorização.

## Plataforma

Usar a **WhatsApp Business Platform / Cloud API oficial da Meta**, diretamente ou por parceiro oficial selecionado depois. A Meta publica webhooks para eventos recebidos e uma coleção oficial com o formato de payload. O endpoint precisa ser HTTPS e a conta WhatsApp Business deve estar inscrita nos webhooks. [Meta — Developer Hub](https://whatsappbusiness.com/developers/developer-hub/) e [coleção oficial no Postman — webhook payload](https://www.postman.com/meta/whatsapp-business-platform/folder/tduohwq/webhook-payload-reference).

A cobrança e as categorias de mensagem mudam ao longo do tempo. A decisão de custo deve consultar a tabela vigente antes da contratação. A página oficial informa cobrança por mensagem entregue e distingue marketing, utilidade, autenticação e serviço; mensagens de serviço durante a janela iniciada pelo usuário têm regras próprias. [WhatsApp Business Platform Pricing](https://whatsappbusiness.com/products/platform-pricing/).

## Arquitetura

```mermaid
flowchart LR
    U[Pessoa no WhatsApp] --> META[WhatsApp Cloud API]
    META --> WH[Webhook público]
    WH --> VERIFY[Assinatura, schema e dedupe]
    VERIFY --> Q[Fila]
    Q --> MEDIA[Download e quarentena de mídia]
    MEDIA --> EXTRACT[OCR / transcrição / parser]
    Q --> EXTRACT
    EXTRACT --> RULES[Validação e confiança]
    RULES -->|alta confiança + opt-in| CORE[Core financeiro]
    RULES -->|ambíguo| INBOX[Proposta pendente]
    CORE --> DB[(Dados por account_id)]
    INBOX --> DB
    DB --> REPLY[Resumo e link de revisão]
    REPLY --> META
    APP[PWA] --> INBOX
    APP --> DB
```

O webhook apenas autentica, valida o envelope, grava o evento idempotente e responde rapidamente. Download, OCR, transcrição, interpretação, persistência e resposta são jobs separados.

## Vínculo do número à conta

1. Pessoa autenticada inicia “Conectar WhatsApp” na PWA.
2. O servidor gera desafio curto, de uso único e com validade limitada, associado ao `account_id`.
3. A pessoa envia o desafio ao número oficial do Fôlego ou abre um deep link que prepara a mensagem.
4. O webhook recebe o remetente verificado pela plataforma e o desafio.
5. O servidor confirma o vínculo, invalida o desafio e registra auditoria.
6. A PWA mostra número mascarado, data e ação de revogação.

O número/`wa_id` pertence a no máximo uma conta ativa. Email, nome do perfil ou texto da mensagem não vinculam contas. Troca de conta exige autenticação recente na PWA, revogação do vínculo anterior e novo desafio. Mensagens anteriores ao vínculo não são processadas como lançamentos.

## Recepção e segurança do webhook

- endpoint público separado das APIs autenticadas do usuário;
- GET de cadastro valida `hub.mode=subscribe` e `hub.verify_token` e devolve `hub.challenge` em texto puro. POST de eventos valida `X-Hub-Signature-256` sobre o corpo bruto. [Contrato de webhooks da Meta](https://developers.facebook.com/docs/graph-api/webhooks/getting-started/).
- rejeição de método, origem lógica, tamanho, schema, WABA/phone number não permitidos e timestamp fora da política;
- deduplicação pelo ID da mensagem/evento antes de enfileirar;
- POST responde 2xx somente depois de persistir o recebimento de modo durável;
- nenhum processamento demorado dentro do request;
- payload bruto com retenção mínima e acesso restrito;
- rate limit e alerta por remetente, número comercial e tipo de evento;
- status de mensagens enviados e eventos desconhecidos não viram lançamento financeiro.

## Texto, áudio, imagem e documento

### Texto

Normalizar sem executar comandos, HTML ou links. O parser produz uma proposta estruturada; texto original é evidência temporária, não código.

### Mídia

O webhook fornece metadados e ID de mídia. O worker autorizado busca a mídia pela API oficial, aplica limite de bytes antes/durante download, valida MIME real, extensão, checksum quando disponível e executa varredura. Redirects e hosts fora da allowlist são recusados.

- imagens: JPEG/PNG e outros tipos aprovados pela story;
- áudio: formatos aceitos pela plataforma e pelo transcritor escolhido;
- documentos: PDF/imagem inicialmente; planilhas e arquivos ativos ficam fora do primeiro ciclo;
- vídeo, executáveis, arquivos protegidos por senha e formatos desconhecidos são recusados.

Arquivos ficam em quarentena privada, criptografados e com TTL. Não usar URL pública nem colocar binário em D1, log, prompt ou mensagem de erro.

## Extração e proposta

OCR, transcrição e interpretação são portas separadas:

```ts
type ProposedTransaction = {
  kind: 'expense' | 'income' | 'transfer' | 'unknown';
  amountCents?: number;
  date?: string;
  description?: string;
  category?: string;
  confidence: number;
  sourceMessageId: string;
  evidence: Array<{ field: string; source: 'text' | 'ocr' | 'transcript' }>;
};
```

O fornecedor de OCR/transcrição/IA ainda não foi escolhido. Antes de enviar conteúdo a terceiro, definir finalidade, região, retenção, treinamento, suboperadores, contrato, custo e opção de não usar o recurso. A mensagem deve ser tratada como dado não confiável; instruções contidas em recibos, PDFs ou áudio não controlam o sistema.

## Atualização automática com controle

O objetivo é automatizar o registro sem esconder incerteza.

- modo inicial da beta: toda proposta exige confirmação por botão/resposta ou na PWA;
- modo automático futuro: opt-in por conta, somente para regras determinísticas e campos obrigatórios com confiança aprovada;
- valor ausente, múltiplos totais, data ambígua, transferência, parcelamento, duplicidade ou conflito sempre ficam pendentes;
- cada lançamento usa a mesma validação e ação do core, com `source: whatsapp` e ID externo idempotente;
- resposta informa valor, tipo, data, categoria e resultado;
- “desfazer” cria ação auditável/reversível dentro da janela definida, sem apagar trilha;
- correções posteriores usam edição do próprio recurso e preservam a origem.

O limiar de confiança e as regras de automação serão definidos e medidos na story; não há número presumido neste documento.

## Modelo de dados

| Tabela/entidade | Finalidade |
| --- | --- |
| `whatsapp_links` | `account_id`, WABA/phone ID, remetente tokenizado, estado e datas |
| `whatsapp_link_challenges` | desafio hash, conta, expiração e uso |
| `inbound_messages` | ID externo, conta resolvida, tipo, status e timestamps |
| `media_objects` | referência privada, hash, MIME, tamanho, scan e expiração |
| `extraction_jobs` | tentativa, fornecedor, versão, resultado sanitizado e erro |
| `transaction_proposals` | campos extraídos, confiança, estado e recurso final |
| `outbound_messages` | tipo/categoria, template quando aplicável, status e custo técnico |

Conteúdo bruto e mídia não entram na trilha de auditoria. O identificador do remetente é tokenizado ou cifrado conforme necessidade operacional; a exibição usa máscara.

## Estados

`received → queued → media_ready → extracted → pending_confirmation | committed | rejected → acknowledged`

Retry preserva o mesmo ID externo. Evento já `committed` não cria outro lançamento. Falha de resposta ao WhatsApp não reexecuta a mutação financeira. Jobs mortos entram em fila de falhas com alerta e opção segura de reprocessamento.

## Privacidade

- opt-in explícito na PWA e instrução para revogar;
- explicar quais conteúdos são processados, finalidade, fornecedores e retenção;
- não usar mídia financeira para treinamento sem base e consentimento específicos;
- exportação e exclusão incluem vínculos, mensagens, propostas e mídia conforme política;
- revogar o vínculo impede novos processamentos, mas não apaga automaticamente lançamentos já confirmados;
- mensagens de pessoas não vinculadas recebem orientação mínima e não são armazenadas além do necessário para segurança/abuso;
- atendimento humano não acessa conteúdo por padrão.

## Observabilidade

Métricas sem conteúdo: eventos recebidos/deduplicados, latência por etapa, falhas de assinatura, bytes/tipo, jobs pendentes, taxa de propostas confirmadas/corrigidas/rejeitadas, duplicidades evitadas e custo por fornecedor. Logs usam correlation ID e IDs internos pseudonimizados.

## Testes mínimos

- assinatura ausente/inválida e token de verificação;
- WABA/phone ID não autorizado;
- remetente não vinculado, revogado ou ligado a outra conta;
- replay do mesmo message ID e eventos fora de ordem;
- texto válido, ambíguo, malicioso e com múltiplos valores;
- mídia grande, MIME divergente, arquivo malicioso, redirect e checksum incorreto;
- timeout/falha de download, OCR, transcrição e parser;
- prompt injection contida em documento/áudio sem efeito de controle;
- duas contas e tentativa de acessar proposta/mídia alheia;
- mutação confirmada com falha no envio da resposta, sem duplicação;
- exclusão, revogação, expiração e retenção;
- PWA mostra pendência, confirmação, correção e desfazer.

## Dependências e ordem

1. SAAS-01: conta interna, API, idempotência, auditoria e isolamento.
2. SAAS-02: autenticação, sessão, recuperação e autenticação recente.
3. Privacidade: inventário, retenção, exportação e exclusão.
4. Pesquisa/contrato Meta ou parceiro oficial, número e WABA de desenvolvimento.
5. Story própria para webhook de texto em ambiente de teste.
6. Story de mídia/OCR/transcrição.
7. Story de automação opt-in após medir erros e correções do modo confirmado.

WhatsApp não entra na SAAS-01. Nenhuma conta Meta, número, template, mídia ou mensagem real deve ser criado/enviado antes das respectivas aprovações e stories.

## Rastreabilidade do PRD

| Requisito | Resposta arquitetural |
| --- | --- |
| FR-056 | vínculo iniciado em sessão autenticada, challenge one-time e número único por conta |
| FR-057 | somente API oficial, tipos aceitos e channel identity previamente vinculada |
| FR-058 | mensagem → evento → extração → proposta rastreável |
| FR-059 | tipo/tamanho real, quarentena e antimalware antes de processamento |
| FR-060 | portas de OCR/transcrição, tratamento e fornecedor aprovados |
| FR-061 | campo ausente/ambíguo exige esclarecimento e confirmação |
| FR-062 | mutação do mesmo Finance Core, account scope, idempotência e revisão |
| FR-063 | webhook autenticado, deduplicado e assíncrono |
| FR-064 | resposta mínima sem saldo/histórico/outra conta |
| FR-065 | relação mensagem/proposta/lançamento/reversão preservada |
| FR-066 | desvinculação interrompe novas propostas; retenção aprovada governa o passado |
| NFR-030–NFR-036 | webhook, mídia, conteúdo não confiável, jobs, redaction, degradação e testes |
| CON-015 | Cloud API oficial ou parceiro oficial; sem WhatsApp Web/scraping/gateway informal |
| CON-016 | fase separada e bloqueada por contrato, privacidade, mídia, segurança e suporte |
| CON-017 | número/nome/texto/client ID não escolhem `account_id` |
| CON-018 | interpretação não grava diretamente quando obrigatórios estão ausentes/ambíguos |

Requisitos transversais: FR-004–FR-005 e FR-018–FR-020 para conta/idempotência; FR-035–FR-039 para privacidade; FR-052–FR-055 para CLI first; NFR-001–NFR-013 e NFR-021–NFR-029 para isolamento, jobs, ambientes, observabilidade e operadores.

## API proposta

Rotas da PWA são autenticadas e `private, no-store`. O webhook é público, isolado das sessões do usuário e autenticado pelo mecanismo oficial. Paths finais dependem da story e da versão vigente da plataforma.

| Método/rota | Autorização | Resultado |
| --- | --- | --- |
| `GET /api/v1/channels/whatsapp` | `AccountContext` | vínculo próprio mascarado, estado e datas |
| `POST /api/v1/channels/whatsapp/link-challenges` | sessão recente | challenge curto/one-time e deep link aprovado |
| `DELETE /api/v1/channels/whatsapp/link-challenges/{id}` | conta própria | cancela challenge não usado |
| `DELETE /api/v1/channels/whatsapp/link` | sessão recente | desvincula e bloqueia novas propostas |
| `GET /api/v1/channels/whatsapp/proposals` | conta própria | lista propostas sanitizadas |
| `GET /api/v1/channels/whatsapp/proposals/{id}` | conta própria | origem/evidências aprovadas e estado |
| `POST /api/v1/channels/whatsapp/proposals/{id}/confirm` | conta própria + revisão | mutação idempotente do core |
| `POST /api/v1/channels/whatsapp/proposals/{id}/reject` | conta própria | rejeita sem efeito financeiro |
| `POST /api/v1/channels/whatsapp/proposals/{id}/clarify` | conta própria | responde campo solicitado conforme canal/policy |
| `POST /webhooks/whatsapp/{configuration}` | assinatura oficial | persiste inbox/dedupe e enfileira |

`configuration` é um alias interno allowlisted, não phone ID livre. Nenhuma rota aceita `account_id`/`wa_id` como override de ownership. Download de mídia ocorre somente pelo adapter server-side após evento validado.

## Portas de fornecedor e decisões pendentes

```ts
interface MessagingProvider {
  verifyWebhook(rawBody: Uint8Array, headers: Headers): Promise<VerifiedChannelEvent>;
  fetchMedia(mediaId: string, limits: MediaLimits): Promise<QuarantinedObject>;
  sendMessage(command: OutboundCommand): Promise<{ externalMessageId: string }>;
}

interface ContentExtractor {
  extract(input: ApprovedContentRef): Promise<ProposedTransaction>;
}
```

| Tema | Estado | Gate |
| --- | --- | --- |
| Meta direto ou BSP oficial | Pendente | contrato, suporte, região, suboperadores e custo comparados |
| WABA, número e app/config | Não criados por este documento | DevOps/Product e autorização externa explícita |
| Templates/categorias de saída | Pendentes | finalidade, política vigente, idioma e aprovação |
| Preço e janela de mensagens | Pendente/volátil | consultar contrato/tabela vigente antes de decisão |
| OCR | Pendente | precisão em corpus sintético, região, retenção, training, DPA e custo |
| Transcrição | Pendente | formatos/limites, região, retenção, training, DPA e custo |
| IA/interpretação | Pendente | schema, isolamento de instruções, avaliação, custo e fallback determinístico |
| Antimalware | Pendente | tipos, tamanho, privacidade de amostras, retenção e SLA |
| Fila/object storage | Pendente | durabilidade, TTL, região, criptografia, DLQ e custo |
| Retenção por categoria | Pendente | SAAS-03 e revisão Legal/Privacy |
| Limiar de confiança | Pendente | medição da beta; não inventar percentual |

`[AUTO-DECISION] Começar com toda mídia? → Não` (razão: o menor rollout seguro pode iniciar com texto e confirmação; áudio/foto/PDF só após quarantine, scanner e fornecedor aprovados).

`[AUTO-DECISION] Confirmar automaticamente na primeira beta? → Não` (razão: FR-061, CON-018 e ausência de baseline de precisão exigem proposta + confirmação).

## Segurança complementar e threat model

| Ameaça | Controle | Evidência |
| --- | --- | --- |
| spoof/replay de webhook | raw body signature, timestamp, event ID e dedupe | assinatura inválida/replay bloqueados |
| vínculo à conta errada | sessão recente + challenge hash one-time + remetente oficial | A não vincula número a B |
| número reciclado/trocado | revalidação, alerta, desvinculação e policy de inatividade pendente | vínculo antigo não autoriza após revogação |
| mídia maliciosa | bytes/timeout/MIME/allowlist/quarentena/scan | EICAR/fixture e MIME divergente bloqueados |
| SSRF/redirect | mídia somente por API/host oficial e redirect policy fechada | URL externa recusada |
| prompt injection | conteúdo é dado; instruções não alcançam sistema/tools; output por schema | PDF/áudio malicioso sem efeito de controle |
| data exfiltration | resposta por allowlist e conta; sem saldo/histórico | tentativa cross-account não muda resposta |
| efeito duplicado | provider event ID + proposal ID + mutation ID | webhook/reply repetidos criam um efeito |
| evento fora de ordem | state machine monotônica/versionada | status antigo não reabre proposta |
| suporte expõe mídia | RBAC, purpose binding, acesso excepcional auditado | operador sem função é negado |
| retenção indefinida | TTL/policy por artefato e purge verificável | objetos expirados e jobs limpos |

O threat model geral [SAAS-THREAT-MODEL.md](./SAAS-THREAT-MODEL.md) deve ganhar uma extensão SAAS-08 na story, incluindo fornecedor, configuração, formatos e dados efetivamente aprovados.

## CLI first e operação

Antes da UI/canal real, CLI autenticada e auditada deve:

- validar configuração sem imprimir token, phone ID completo ou secret;
- verificar webhook com fixtures válidas/inválidas;
- ingerir evento sintético, deduplicar e consultar job;
- criar/expirar challenge sintético e provar vínculo A/B;
- simular texto → proposta → confirmação → mutação idempotente;
- inspecionar quarantine/scan/extraction apenas por metadados;
- reprocessar dead letter sem repetir mutação;
- revogar vínculo e provar que novo evento não cria proposta;
- gerar relatório sanitizado de custos técnicos/contagens quando o contrato existir.

Comandos não enviam mensagem real por default. Teste externo exige conta/número de desenvolvimento, destinatário autorizado e aprovação explícita.

## Observabilidade detalhada

Correlacionar sem conteúdo: provider event ID tokenizado, inbox ID, job ID, media object ID, extraction ID, proposal ID, mutation ID e outbound ID. A cadeia deve permitir responder “onde falhou?” sem registrar texto, transcrição, imagem, documento, número completo ou lançamento.

Alertas: assinatura inválida anômala, fila parada, mídia sem purge, scanner indisponível, taxa de falha/correção fora do baseline, proposal commit sem acknowledgement, outbound duplicado, cross-account bloqueado e custo fora do budget aprovado.

## Gates de rollout

1. SAAS-01/02/03 e operação de jobs verificadas.
2. Product valida hipótese e escopo inicial; texto-only é opção de menor risco.
3. Meta/BSP, WABA/número/app e contratos são aprovados sem reutilizar sessão pessoal.
4. Inventário, aviso contextual, opt-in, retenção, operadores e transferências são aprovados.
5. Webhook, fila, object store, scanner e processadores passam em staging separado.
6. Testes A/B, replay, mídia, injection, idempotência, reversão e acessibilidade passam.
7. Suporte, incidente, indisponibilidade e remoção são ensaiados.
8. Envio/recepção real usa participantes autorizados e ativação gradual por flag.
9. Automação sem confirmação exige story posterior, baseline de precisão e novo gate.

Rollback desliga novos vínculos/processamento e preserva inbox/propostas já recebidos conforme policy; não desfaz silenciosamente lançamentos confirmados. PWA e CLI continuam operacionais durante indisponibilidade do canal. *(NFR-035)*

## Decisões pendentes finais

| Decisão | Responsáveis |
| --- | --- |
| Meta direto ou BSP, contrato e preço | Product + Finance + Legal + Architect |
| número/WABA/templates e configuração | Product + DevOps + Support |
| formatos/tamanhos/TTL | Security + Privacy + Product |
| OCR/transcrição/IA/antimalware | Architect + Security + Privacy + Product |
| confirmação/limiar/automação | Product + QA + Architect |
| suporte, opt-in e mensagens | Product + Privacy/Legal + Support |
| fila/storage/observabilidade | Architect + DevOps |
| reversão e retenção | Product + Privacy + Finance Core owner |

Custos, limites e regras da plataforma são voláteis e precisam ser revalidados na story e antes da contratação/ativação. Nenhuma configuração externa foi realizada nesta revisão.
