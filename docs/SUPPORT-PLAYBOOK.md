# Fôlego — playbook de suporte da beta

Data: 15/10/2026  
Estado: processo documental pronto; responsáveis, canais e horários precisam ser aprovados antes da beta externa.  
Escopo: beta privada do SaaS B2C, PWA e futuras integrações oficiais.

## Objetivo

Organizar o atendimento sem expor conteúdo financeiro e sem transformar suporte em mecanismo de autenticação. Este playbook atende aos requisitos de suporte e observabilidade do `PRD-SAAS.md` e não autoriza abertura da beta.

## Papéis

| Papel | Responsabilidade | Definição pendente |
| --- | --- | --- |
| Responsável de suporte | Receber, classificar e acompanhar solicitações | Nome, contato e cobertura |
| Responsável técnico | Investigar falhas por correlation ID e metadados sanitizados | Escala e substituto |
| Responsável de privacidade | Receber solicitações de titular pelo canal aprovado | Identidade e canal |
| Responsável por incidentes | Declarar severidade, coordenar resposta e encerramento | Titular e substituto |
| Responsável de produto | Priorizar correções e comunicar mudanças de comportamento | Titular e substituto |

Uma pessoa pode acumular papéis na beta, mas cada chamado registra qual papel tomou a decisão.

## Canais permitidos

- Canal oficial de suporte: **PENDENTE DE APROVAÇÃO**.
- Canal de privacidade indicado pelo owner: `pedro.guts@gmail.com` — **PENDENTE DE VALIDAÇÃO JURÍDICA E OPERACIONAL ANTES DA BETA EXTERNA**.
- Incidente urgente: canal interno definido no `INCIDENT-RESPONSE-PLAN.md`.
- WhatsApp financeiro futuro não é canal de suporte até story, fornecedor e operação próprios serem aprovados.

Email, nome, telefone ou mensagem recebida não comprovam identidade. Alterações de conta, exportação, exclusão, sessão, banco ou cobrança exigem autenticação no produto e confirmação adicional conforme o fluxo aprovado.

## Classificação

| Classe | Exemplos | Roteamento |
| --- | --- | --- |
| Acesso e sessão | login, convite, recuperação, sessão desconhecida | Identidade; nunca pedir senha, cookie ou token |
| Dados e sincronização | revisão, conflito, pendência, restauração | Técnico; preservar tentativa e correlation ID |
| Cálculo financeiro | resumo, dívida, meta, classificação | Produto; explicar premissas sem aconselhamento financeiro |
| Banco/Open Finance | consentimento, reconexão, revogação, movimento ausente | Banking; separar provedor, instituição e Fôlego |
| Cobrança | assinatura, falha, cancelamento, estorno | Billing; nunca receber cartão completo |
| Privacidade | acesso, correção, exportação, exclusão | Responsável de privacidade |
| Segurança | acesso indevido, phishing, exposição, abuso | Incidente de segurança |
| WhatsApp/mídia | vínculo, proposta, transcrição, arquivo recusado | Messaging; somente quando a fase estiver ativa |

## Dados permitidos no chamado

Registrar somente:

- identificador interno do chamado;
- `account_id` pseudonimizado ou referência interna autorizada;
- correlation ID;
- versão do cliente e ambiente;
- horário aproximado, etapa e código de erro;
- categoria, severidade, estado e decisão;
- confirmação de que o titular foi autenticado pelo fluxo do produto, quando aplicável.

Não copiar para o chamado: snapshot, saldo, descrição de movimento, senha, cookie, token, API key, item ID bancário, número completo, mídia, transcrição, documento ou dados completos de cartão. Anexos financeiros são recusados ou tratados por um fluxo restrito que ainda precisa ser aprovado.

## Fluxo do atendimento

1. Criar protocolo e informar que o chamado foi recebido.
2. Classificar categoria, ambiente e possível severidade.
3. Pedir apenas correlation ID, horário, etapa e mensagem sanitizada.
4. Confirmar identidade dentro do produto para ações sensíveis.
5. Consultar telemetria sanitizada e runbook específico.
6. Registrar hipótese, ação, resultado e risco residual.
7. Escalar segurança, privacidade ou indisponibilidade conforme os critérios abaixo.
8. Responder com estado, próximo passo e limites conhecidos.
9. Encerrar somente após registrar evidência; reabrir se o sintoma reaparecer.

## Escalonamento obrigatório

- Suspeita de acesso entre contas, sessão roubada ou exposição de dados: incidente de segurança imediato.
- Perda ou corrupção de dados, restore que diverge, backup inválido: técnico + continuidade.
- Solicitação de titular: responsável de privacidade; prazo somente após revisão jurídica e operacional.
- Erro sistêmico de cobrança ou reconciliação: billing + produto; suspender automações inseguras.
- Webhook duplicado, inválido ou com assinatura falha: integração correspondente + segurança.
- Orientação médica, jurídica ou financeira personalizada: informar limite do produto e não improvisar resposta especializada.

## Respostas mínimas por estado

- **Recebido:** protocolo, categoria e próximo ponto de atualização.
- **Investigando:** etapa afetada e dados adicionais permitidos, sem prometer prazo não medido.
- **Contornado:** ação temporária, risco residual e como preservar dados.
- **Resolvido:** comportamento esperado, evidência, versão e eventual ação do usuário.
- **Bloqueado por fornecedor:** serviço afetado, alternativa disponível e estado do acompanhamento.
- **Incidente:** comunicação aprovada pelo coordenador; não especular causa ou alcance.

## Métricas sem meta inventada

Medir volume por categoria, tempo até primeira resposta, tempo até solução, reabertura, escalonamentos, solicitações de privacidade, incidentes e causas recorrentes. Metas e horários de cobertura só serão aprovados após capacidade real da equipe e dados da beta.

## Gate antes da beta externa

- [ ] Canal oficial, responsáveis, substitutos e horário definidos.
- [ ] Ferramenta de chamados aprovada com acesso mínimo e retenção definida.
- [ ] Macros revisadas para não solicitar dados sensíveis.
- [ ] Fluxos de identidade, privacidade, banco e cobrança ensaiados.
- [ ] Integração com incidente e continuidade testada por exercício de mesa.
- [ ] Métricas e revisão periódica atribuídas a responsáveis.

