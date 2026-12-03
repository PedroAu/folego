# Fôlego — governança da documentação

Data: 15/10/2026  
Estado: política de manutenção documental do piloto e da evolução SaaS.

## Fonte e precedência

1. Pedido e decisão explícita do usuário.
2. Constitution e AGENTS.md para processo e autoridades.
3. PRD aprovado para requisitos `FR-*`, `NFR-*` e `CON-*`.
4. Story válida para autorizar desenvolvimento de uma entrega.
5. Arquitetura e ADRs para decisões técnicas.
6. Especificações de UX, API, dados, segurança e operação.
7. Runbooks, checklists e evidências de execução.

Um documento de planejamento não comprova implementação, publicação, consentimento, contrato, teste real ou operação em produção.

## Autoridades

| Artefato | Owner | Revisores mínimos |
| --- | --- | --- |
| PRD/roadmap | PM | PO, Architect, áreas afetadas |
| Story | SM/PO | Architect/Dev/QA conforme escopo |
| Arquitetura/ADR/API | Architect | Data Engineer, Security, Dev, QA quando aplicável |
| Schema/migration | Data Engineer | Architect, Dev, QA |
| UX/content | UX | PM/PO, Accessibility, Privacy |
| Privacidade/termos | Responsável jurídico/privacidade | Product, Security, Operations |
| Threat model/segurança | Architect/Security | QA, DevOps, Privacy |
| Runbook operacional | Operations/DevOps | QA, Security, Support |
| Parecer de qualidade | QA | executores fornecem evidência |
| Release/publicação | DevOps | autorização e gates aplicáveis |

## Estados documentais

- **Draft:** estrutura útil, decisões ou revisão ainda faltam.
- **Ready for Review:** completo no escopo, aguardando owners/revisores.
- **Approved:** responsáveis registraram aprovação para o uso declarado.
- **Superseded:** substituído, mantendo link para a versão nova.
- **Archived:** histórico, fora do fluxo atual.

Arquitetura pode estar aprovada como direção e ainda ter fornecedor, preço, prazo ou parâmetro operacional pendente. O estado deve explicar esse limite.

## Mudança obrigatória

Atualizar documentos antes de produção quando mudar:

- finalidade, categoria de dado, base aplicável, retenção ou fornecedor;
- identidade, autorização, ownership, sessão ou recuperação;
- schema, API, migration, backup ou rollback;
- consentimento/Open Finance, billing ou canal WhatsApp;
- comportamento financeiro, limites ou linguagem ao usuário;
- ambiente, deploy, observabilidade, SLO/RTO/RPO ou suporte;
- risco, incidente, dependência crítica ou evidência que invalide decisão anterior.

## Rastreabilidade

Cada story aponta para requisitos e documentos de origem. Cada documento de fase registra escopo, fora de escopo, dependências, decisões pendentes, segurança, observabilidade, testes e gate. Cada release aponta para story, commit/artefato, migrations, evidências e veredito QA.

## Revisão

- Antes de iniciar uma story: confirmar atualidade das fontes.
- Antes de staging/beta: executar checklist documental e operacional.
- Após incidente ou mudança de fornecedor: revisar imediatamente os artefatos afetados.
- Periodicidade regular: definir com owners e capacidade; não inventada neste documento.

## Qualidade documental

- Links internos válidos e títulos coerentes.
- Nenhuma afirmação de implementação sem evidência correspondente.
- Fatos, hipóteses, recomendações e decisões pendentes separados.
- Nenhum segredo ou dado pessoal real em exemplo, log ou screenshot.
- Datas, versão, owner e estado visíveis.
- Requisitos rastreáveis e ausência de placeholders silenciosos.
- Campos pendentes bloqueiam o gate correspondente e têm owner de decisão.

