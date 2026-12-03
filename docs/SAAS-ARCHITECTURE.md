# Fôlego — arquitetura para SaaS B2C

Data: 15/10/2026. Responsáveis: Orion / AIOX Master, com decisão técnica de Aria / AIOX Architect. Estado: arquitetura proposta para elaboração de produto e stories. Este documento não autoriza implementação, publicação pública, contratação de provedor, cobrança nem migração de dados pessoais.

## Direção do produto

O Fôlego evoluirá de uma aplicação privada para um SaaS de finanças pessoais destinado a pessoas físicas. Cada pessoa terá conta própria e registros isolados. O núcleo continua ajudando a registrar movimentos, organizar dívidas, acompanhar metas e consultar dados bancários autorizados.

O produto não movimenta dinheiro, executa investimentos, contrata crédito, negocia dívidas nem oferece promessa de rentabilidade. Conta compartilhada, orçamento familiar, consultoria financeira regulada e operação empresarial ficam fora desta etapa até existir requisito e validação próprios.

## Recomendação arquitetural

Começar com um **monólito modular**, implantado na borda, e processos assíncronos apenas para webhooks, sincronização bancária e tarefas demoradas. O núcleo financeiro, autenticação, contas, permissões, assinatura, privacidade e APIs permanecem no mesmo produto, separados por módulos e contratos internos.

Essa opção mantém transações, observabilidade e implantação compreensíveis durante o piloto. Microserviços, Kubernetes e eventos entre muitos serviços adicionariam custo operacional antes de haver volume ou equipe que os justifique. Um módulo só deve virar serviço independente quando métricas mostrarem necessidade de escala, isolamento de falha ou ciclo de entrega próprio.

| Camada | Escolha recomendada | Motivo |
| --- | --- | --- |
| Aplicação | PWA responsiva + API/BFF no mesmo projeto | Preserva a experiência existente e reduz superfícies públicas |
| Domínio | Módulos TypeScript com contratos explícitos | Reutiliza o núcleo atual e permite testes sem UI |
| Identidade | Conta interna neutra + adaptadores de provedores | Evita acoplar dados ao ChatGPT Sites ou ao email |
| Persistência | SQL relacional com escopo obrigatório por `account_id` | Facilita integridade, auditoria e exclusão por titular |
| Assíncrono | Fila para webhooks e sincronizações | Responde rápido ao provedor e permite retry controlado |
| Banco/Open Finance | Porta interna + adapter comercial | Permite trocar provedor sem reescrever o domínio |
| Cobrança | Porta interna + webhooks idempotentes | Permite trocar gateway e mantém permissões no servidor |
| Operação | Ambientes dev, staging e produção separados | Reduz mistura de dados, chaves e testes |

```mermaid
flowchart LR
    U[Pessoa usuária] --> EDGE[Aplicação web / BFF]
    EDGE --> AUTH[Identidade e sessões]
    AUTH --> ACCOUNT[Conta interna]
    EDGE --> CORE[Núcleo financeiro]
    EDGE --> ENT[Planos e permissões]
    CORE --> DB[(Banco SQL por account_id)]
    EDGE --> BANK[Porta Open Finance]
    BANK --> PROVIDER[Provedor comercial]
    PROVIDER --> HOOK[Webhook autenticado]
    HOOK --> Q[Fila e jobs idempotentes]
    Q --> BANK
    Q --> DB
    BILL[Gateway de cobrança] --> BILLHOOK[Webhook de cobrança]
    BILLHOOK --> Q
    ENT --> DB
    EDGE --> AUDIT[Auditoria e observabilidade]
    Q --> AUDIT
```

## Estado atual e lacunas

O Fôlego já possui uma base útil: PWA, domínio financeiro, D1, revisão concorrente, histórico, funcionamento offline e isolamento dos snapshots pela identidade autenticada do ChatGPT Sites. Esse isolamento é uma boa evidência para o piloto, mas a identidade externa ainda é a chave primária do armazenamento.

O leitor bancário hospedado atual é restrito ao proprietário por `PLUGGY_OWNER_USER_ID` e por uma lista privada de itens. O fluxo Meu Pluggy é documentado pelo fornecedor para uso pessoal, com até cinco conexões e sem uso comercial. Um SaaS precisa da integração comercial regular, onboarding oficial para cada pessoa e vínculo dos itens à conta interna. [Guia oficial do Meu Pluggy](https://docs.pluggy.ai/pt/docs/guides/meu-pluggy-personal-use) e [planos Pluggy](https://www.pluggy.ai/precos).

Ainda faltam cadastro público, autenticação própria, recuperação de conta, MFA ou passkey, assinatura, direitos de privacidade, retenção definida, suporte, operação de incidentes e integração bancária multiusuário. O Site privado atual permanece como piloto e referência; não deve ser tornado público para testar o modelo SaaS.

## Limites de módulos

1. **Identity:** login, sessão, recuperação, MFA/passkey e vínculo de identidades externas.
2. **Accounts:** titular, estado da conta, idioma, moeda, fuso, bloqueio e encerramento.
3. **Finance Core:** movimentos, dívidas, metas, cálculos e importação idempotente.
4. **Banking:** consentimentos, conexões, sincronizações, webhooks e revogação.
5. **Entitlements:** plano, permissões e limites efetivos no servidor.
6. **Billing:** cliente do gateway, assinatura, fatura e eventos idempotentes.
7. **Privacy:** exportação, correção, exclusão, retenção e registro do atendimento.
8. **Audit and Operations:** trilha de eventos, métricas, alertas, suporte e incidentes.
9. **Messaging Ingestion:** vínculo do WhatsApp, webhooks, mídia, extração e propostas de lançamento.

Os módulos se comunicam por funções/ports tipadas dentro do monólito. Eles não acessam tabelas de outro módulo diretamente. Eventos internos são usados quando a resposta imediata não depende da conclusão, sem criar um barramento distribuído nesta fase.

## Identidade e isolamento

Introduzir um `account_id` UUID gerado no servidor e estável. Toda autorização e toda linha de dados de negócio usam esse identificador. A identidade do ChatGPT Sites passa a ser um vínculo externo, e não a chave de propriedade.

- `accounts`: `id`, `status`, `locale`, `currency`, `timezone`, datas de criação/bloqueio/exclusão.
- `auth_identities`: `id`, `account_id`, `provider`, `subject`, email informado/verificado e último login.
- Restrição única em `(provider, subject)`.
- Email serve para comunicação e recuperação quando verificado; não autoriza acesso e não mescla contas automaticamente.
- Vincular uma nova identidade exige sessão recente, prova do segundo provedor e confirmação explícita.
- Sessões podem ser listadas e revogadas. Ações críticas exigem autenticação recente.

O contexto de conta é resolvido no servidor antes do handler de negócio. Repositórios exigem `account_id`; não aceitam consultas sem escopo. Testes negativos devem provar que dois usuários autenticados não conseguem ler, alterar, restaurar, exportar ou sincronizar os dados um do outro.

## Modelo de dados proposto

| Conjunto | Chave e finalidade |
| --- | --- |
| `accounts` | Conta interna e seu ciclo de vida |
| `auth_identities` | Provedor e `subject` ligados à conta |
| `entitlements` | Plano, estado, origem, validade e versão |
| `account_current` | Snapshot atual por `account_id` e revisão |
| `account_history` | Histórico recuperável por conta e revisão |
| `account_mutations` | Idempotência por conta e operação |
| `bank_connections` | Provedor, item externo, consentimento, estado e expiração |
| `bank_sync_runs` | Início, término, cursor, resultado e erro sanitizado |
| `billing_events` | Evento assinado e idempotente do gateway |
| `audit_events` | Ator, conta, ação, alvo, resultado e instante |
| `privacy_requests` | Exportação, correção e exclusão com prazos e estado |

Segredos, tokens, senhas bancárias e dados completos de cartão não entram nessas tabelas. Dados financeiros não devem aparecer em logs, traces ou mensagens de erro. Identificadores externos são metadados privados e recebem acesso mínimo.

## Evolução do banco atual

A migração será aditiva. A migration original não será reescrita.

1. Criar `accounts` e `auth_identities`.
2. Após login verificado, criar uma conta interna e mapear o `subject` atual do ChatGPT Sites.
3. Criar `account_current`, `account_history` e `account_mutations` com `account_id` e copiar somente os dados da identidade comprovada após confirmação explícita, conforme [SAAS-01-DATA-MIGRATION.md](./SAAS-01-DATA-MIGRATION.md), preservando as tabelas legadas.
4. Executar uma janela de compatibilidade com leitura pela nova chave e validação contra a chave legada.
5. Verificar contagens, hashes e isolamento antes de retirar o caminho legado.
6. Manter backup e rollback por etapa.

Uma pessoa convidada recebe outra conta. Contas nunca são unidas por email, nome ou semelhança. Os dados pessoais do piloto não são migrados para uma conta comercial por suposição; o titular escolhe a conta de destino depois de autenticação e prévia de exportação.

## Integração bancária para o SaaS

Substituir o adapter proprietário por um adapter multiusuário sobre a integração comercial regular do provedor. O widget oficial recebe `clientUserId = account_id`, com prevenção de duplicidade e vínculo persistido em `bank_connections`. O browser nunca escolhe a conta proprietária de um item já existente.

O Banco Central informa que o compartilhamento no Open Finance depende de autorização do cliente e pode ser cancelado. O produto deve exibir instituição, finalidade, dados compartilhados, validade e como revogar. [FAQ oficial do Banco Central](https://www.bcb.gov.br/meubc/faqs/p/como-levar-seus-dados-de-um-banco-para-outro).

Fluxo recomendado:

1. API autentica a conta e emite token limitado para o widget.
2. Usuário autoriza no fluxo oficial da instituição.
3. Callback registra apenas o item pertencente ao `account_id` da sessão.
4. Webhook autenticado grava o evento idempotente e responde rapidamente.
5. Job assíncrono busca páginas, valida escopo e grava um lote atômico.
6. UI mostra estado, última tentativa, última atualização conhecida e consentimento.
7. Revogação interrompe novos jobs e remove o item no provedor quando o contrato permitir.

O webhook usa segredo próprio ou assinatura suportada, valida tamanho e esquema, deduplica por ID de evento e responde em menos de dez segundos. O processamento ocorre depois, com retry exponencial, fila de falhas e alerta. [Webhooks Pluggy](https://docs.pluggy.ai/en/reference/webhooks).

## Assinatura e planos

Criar uma porta `BillingProvider`. O gateway é uma decisão posterior; o núcleo só conhece cliente externo, assinatura e eventos normalizados. Webhooks são autenticados, armazenados uma vez e processados de forma idempotente.

`entitlements` é a fonte de verdade para o produto: plano, estado, limites e validade. O frontend pode esconder controles, mas toda permissão é verificada novamente no servidor. O cliente não informa seu próprio plano. Dados de cartão ficam exclusivamente no checkout hospedado do gateway.

Preço, período gratuito e diferenças entre planos permanecem hipóteses. A arquitetura aceita plano gratuito, teste e assinatura paga, mas nenhum valor ou limite comercial foi decidido.

## Privacidade e LGPD

Antes da beta externa, mapear finalidade, base legal, controlador, operadores, encarregado/canal, retenção e transferência internacional de cada categoria de dado. A ANPD orienta que todo tratamento tenha base legal e que dados sejam eliminados ao terminar a finalidade, salvo hipótese de conservação. [Perguntas frequentes da ANPD](https://www.gov.br/anpd/pt-br/acesso-a-informacao/perguntas-frequentes).

O produto precisa oferecer aviso de privacidade claro, inventário de dados, exportação, correção, exclusão, revogação de consentimento bancário e histórico de solicitações. Exclusão deve alcançar snapshots, histórico, cache e vínculos do provedor segundo a política aprovada. Backups seguem janela definida e deixam de restaurar contas excluídas.

A classificação jurídica final, os textos e os prazos precisam de revisão profissional antes do lançamento. A arquitetura registra controles técnicos e não substitui parecer jurídico.

## Segurança mínima para beta

- MFA ou passkey, recuperação segura, rotação e revogação de sessões.
- Cookies `Secure`, `HttpOnly` e `SameSite`; proteção CSRF nas mutações.
- Rate limit por IP, identidade, conta e operação sensível.
- Validação de origem, método, content type, esquema, tamanho e paginação.
- Segredos em cofre/runtime, privilégios mínimos e rotação documentada.
- Criptografia em trânsito e em repouso; backups separados e testados.
- Auditoria de login, vínculo de identidade, exportação, exclusão, cobrança e banco.
- Logs estruturados sem descrições financeiras, saldo, token ou payload bancário bruto.
- Testes de isolamento tenant a tenant para todas as rotas e jobs.
- Inventário de dependências, atualização controlada, SAST e análise de vulnerabilidades no CI.
- Plano de incidente, canal de suporte, contato de privacidade e procedimento de restauração.

## Operação e observabilidade

Separar desenvolvimento, staging e produção por banco, secrets, domínio e conta do provedor. Dados reais não entram em testes. Cada release executa lint, typecheck, testes, build, migrations em staging, smoke e possibilidade de rollback.

Métricas principais: autenticações falhas, sessões revogadas, erros por rota, conflitos de revisão, latência, profundidade da fila, idade da última sincronização, falhas por conector, webhooks duplicados, cobranças divergentes, exportações/exclusões pendentes e restauração de backup. Alertas devem apontar impacto e ação, sem expor dados financeiros.

## CLI First no SaaS

Antes da UI pública, o backend deve permitir operações administrativas seguras por CLI autenticado e auditado:

- provisionar, bloquear e inspecionar conta;
- vincular ou revogar identidade externa;
- inspecionar entitlement sem alterar cobrança;
- registrar, consultar e revogar conexão bancária;
- reprocessar evento idempotente e consultar job;
- solicitar exportação/exclusão e acompanhar seu estado;
- consultar eventos de auditoria por conta e período.

Os nomes finais dos comandos serão definidos na story. Esses comandos não estão implementados neste documento.

## Fases e gates

| Fase | Resultado | Gate para avançar |
| --- | --- | --- |
| 0. Piloto atual | App privado preservado | Backups e limites conhecidos; sem abertura pública |
| 1. Fundação SaaS | `account_id`, identidade neutra e autorização central | Testes de isolamento e migração/rollback aprovados |
| 2. Beta privada | Convites, onboarding, recuperação e registros manuais | Segurança, privacidade e suporte operacional aprovados |
| 3. Open Finance | Integração comercial em sandbox e testes autorizados | Contrato, consentimento, webhooks e revogação comprovados |
| 4. Beta paga | Checkout, assinatura, entitlements e conciliação | Webhooks, cancelamento, estorno e suporte comprovados |
| 5. Lançamento | Cadastro público gradual | Auditoria ampla, monitoramento, capacidade e jurídico aprovados |

## Pacotes candidatos para stories

Estes pacotes são insumos para @sm/@po; não são stories válidas e não autorizam código.

1. **SAAS-01 — Conta e identidade neutra:** criar `account_id`, adapter de identidade, autorização central, migração aditiva e rollback.
2. **SAAS-02 — Autenticação e onboarding:** cadastro, verificação, login, recuperação, MFA/passkey e sessões.
3. **SAAS-03 — Privacidade e ciclo de dados:** inventário, exportação, exclusão, retenção e atendimento.
4. **SAAS-04 — Open Finance multiusuário:** adapter comercial, widget, ownership, webhook, jobs e revogação.
5. **SAAS-05 — Assinatura e entitlements:** gateway, checkout, eventos, planos e cancelamento.
6. **SAAS-06 — Segurança e observabilidade:** rate limits, auditoria, alertas, backups e incidentes.
7. **SAAS-07 — Operação da beta:** convites, suporte, métricas, runbooks e critérios de lançamento.
8. **SAAS-08 — Entrada pelo WhatsApp:** Cloud API oficial, vínculo por conta, texto/mídia, extração, confirmação, automação opt-in e reversão. Detalhes em [WHATSAPP-INTEGRATION-ARCHITECTURE.md](./WHATSAPP-INTEGRATION-ARCHITECTURE.md).

SAAS-01 deve vir primeiro. As outras dependem da conta interna e do mecanismo uniforme de autorização.

## Decisões ainda necessárias

- provedor de identidade e estratégia de MFA/passkey;
- continuar com D1 ou adotar PostgreSQL antes da beta paga, com benchmark e custo comparados;
- provedor e contrato comercial de Open Finance;
- gateway de pagamento, emissão fiscal e política de reembolso;
- entidade controladora, termos, política de privacidade e contato de atendimento;
- domínio do produto, marca final e canal de suporte;
- retenção de históricos/backups e política de contas inativas;
- segmentos, planos, limites, preço e critérios do piloto.

## Parecer

O núcleo atual é aproveitável, e o isolamento já testado reduz o risco da evolução. A mudança estrutural obrigatória é retirar identidade e conexão bancária do modelo de proprietário único. A melhor sequência é preservar o piloto, introduzir `account_id`, provar isolamento e migração, abrir uma beta privada com registros manuais e só depois integrar Open Finance comercial e cobrança.

Nenhum código deve ser iniciado até @sm ou @po converter SAAS-01 em story com critérios de aceitação, dependências, plano de migração, testes negativos e file list. Depois disso, @dev implementa e @qa emite o parecer de qualidade conforme a Constitution do projeto.
