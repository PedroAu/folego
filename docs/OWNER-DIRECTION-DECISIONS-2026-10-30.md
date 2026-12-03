# Fôlego — direções do owner registradas em 30/10/2026

Data: 30/10/2026, America/Sao_Paulo  
Aprovador: Pedro, owner do produto e desenvolvedor  
Escopo: D-02, D-03, D-04 e D-07

## 1. Evidência e interpretação controlada

Após a apresentação conjunta das quatro escolhas recomendadas, Pedro respondeu
“autorizo”. A coordenação registrou, de modo explícito e antes de editar os
canônicos, a interpretação dessa resposta como aprovação de:

- `D-02: 1` — somente Pedro emite ou reemite convites na primeira beta;
- `D-03: 1` — identidade gerenciada via OIDC como direção operacional;
- `D-04: 1` — proteção adicional obrigatória nas ações sensíveis;
- `D-07: 2` — pontos externos distintos para suporte e privacidade, com
  encaminhamento controlado e canal interno de incidente restrito.

Essas escolhas seguem as recomendações dos pareceres independentes já
apresentados. Se Pedro corrigir a interpretação contextual da palavra
“autorizo”, este registro deve ser versionado e os itens afetados, reabertos;
silêncio futuro não amplia a autorização.

## 2. Efeito de cada direção

| Decisão | Direção aprovada | O que permite | O que permanece aberto |
| --- | --- | --- | --- |
| D-02 | Opção 1: emissão/reemissão exclusiva de Pedro na primeira beta | Refinar a política administrativa e seus testes negativos | identidade administrativa, RBAC, revogação, validade, tentativas, abuso, elegibilidade 16/17, capacidade e aprovação especializada |
| D-03 | Opção 1: OIDC gerenciado | Refinar ficha eliminatória, adapter, contrato e spike futuro sob gate próprio | fornecedor nominal, conta/sandbox, contrato, custo, região, privacidade, saída, spike e aceite Architect/Security/Product |
| D-04 | Opção 1: proteção adicional obrigatória em ações sensíveis | Refinar a matriz de ações e contratos de autenticação recente | métodos, garantia, enrollment, fallback, perda total, parâmetros de sessão/tentativas, suporte e aceite conjunto |
| D-07 | Opção 2: destinos externos distintos para suporte e privacidade | Detalhar filas, handoff, acesso e reconciliação sem transformar o canal de privacidade em suporte | endereços, ferramenta, pessoas, cobertura, capacidade, retenção, exercícios e aceite Operations/Product/Privacy/Security |

## 3. Limites da autorização

Esta autorização é **documental e reversível**. Ela não autoriza:

- implementar a SAAS-02 ou a SAAS-03;
- criar conta, sandbox, credencial, mailbox, canal ou fornecedor;
- instalar SDK, executar spike ou conectar identidade/banco real;
- enviar convites, mensagens ou dados pessoais;
- contratar, publicar, migrar dados, abrir cadastro ou lançar beta;
- tratar D-02, D-03, D-04 ou D-07 como integralmente fechadas;
- alterar os gates próprios de D-01, D-06, D-08 ou D-18.

SAAS-01 permanece com Gate B operacional em `NO-GO`; SAAS-02 e SAAS-03
permanecem `Draft / NO-GO`; a beta externa permanece bloqueada.

## 4. Pareceres que delimitam as escolhas

- `qa/SAAS-02-D02-INVITE-PRODUCT-DECISION-REVIEW.md`
- `qa/SAAS-02-D02-OWNER-DECISION-PO-REVIEW.md`
- `qa/SAAS-02-D03-ARCHITECTURE-DECISION-REVIEW.md`
- `qa/SAAS-02-D04-PRODUCT-POLICY-DECISION-REVIEW.md`
- `qa/SAAS-02-D03-D04-OWNER-DECISION-PO-REVIEW.md`
- `qa/SAAS-03-D07-SUPPORT-OPERATING-MODEL-REVIEW.md`
- `qa/SAAS-03-D07-OWNER-DECISION-PO-REVIEW.md`

Hash deste arquivo deve ser calculado e registrado fora do próprio conteúdo,
evitando autorreferência. Hash comprova os bytes observados, não identidade,
capacidade operacional ou aprovação dos especialistas ainda pendentes.
