# SAAS-02 — harness sintético de contrato

Estado: **PREPARATION_ONLY**. Implementação: **NO_GO**. Sandbox: **NO_GO**.
Beta: **NO_GO**. SAAS-02 permanece Draft; nenhum AC ou task recebe PASS.

Este harness executa somente um modelo de contrato neutro em memória, com Node
e fixtures sintéticas. Não importa runtime do produto, não implementa integração,
não acessa rede, SDK, credenciais, provedor ou pessoas reais. O domínio `.invalid`
é usado somente para construir objetos Request; não há fetch ou servidor.

Execute no pacote `outputs/financas-pessoais`:

```sh
node --test tests/saas02-identity-contract.test.ts
npm run lint
npm run typecheck
npm test
```

Execute sequencialmente: os scripts npm existentes usam lock exclusivo do guard
braces. Não foram alterados entrypoints, dependências ou configurações.

## O que é observado

- `PublicIdentityAdapter.verify(request)` entrega identidade verificada e
  `verifyRecentAuth(request, requiredAssurance)` entrega prova de autenticação
  recente; o consumidor não interpreta claims de cookies/headers.
- `(provider, subject)` usa lookup exato e único; email igual não une contas;
  A/B/C têm vínculos previamente definidos, sem provisionamento.
- Cliente não escolhe owner. `expectedAccountId` serve somente como precondição
  da conta original e bloqueia divergência A→B.
- Ausência, invalidade, revogação ou indisponibilidade fecha o acesso. Exceções
  são substituídas por códigos fixos, sem detalhe upstream.
- Assurance e authenticatedAt vêm exclusivamente do oráculo privado do adapter.
  Timestamps frescos do cliente, `iat` e `createdAt` não provam autenticação.
- Resultados e eventos têm campos permitidos; não contêm tokens, cookies,
  subject ou email. Strings sentinela são sempre sintéticas.
- `<16`, `16`, `17`, `18+` apenas representam intenção etária do produto. Nenhum
  caso provisiona, ativa externamente ou concede acesso financeiro ao responsável.

`recentProof` é uma resposta sintética do oráculo; não calcula uma janela de
reauth e não aprova parâmetros D-04. Os métodos observados não comprovam OIDC,
assinatura, PKCE, replay, armazenamento, concorrência de banco, rotas, CLI real,
UI, revogação de um provedor ou operação. Requisições são ligadas por referência
privada em WeakMap: copiar claims não copia prova; isso não é protocolo de sessão.

## Decisões pendentes e gates

- **D-02:** verificação de elegibilidade, política Jurídico/Privacidade para
  16/17, responsáveis, convite e textos versionados.
- **D-03:** direção operacional, fornecedor nominal, ambientes e contrato real
  de identidade, incluindo privacidade, portabilidade e operação.
- **D-04:** janela de autenticação recente, fatores/step-up, fallback, recovery,
  duração e revogação de sessões.
- Aceite QA final da SAAS-01 e gates próprios de privacidade, segurança,
  operação, suporte e beta permanecem separados.

Referências: [ADR-011](../../docs/ADR-011-IDENTITY-SESSIONS.md),
[arquitetura](../../docs/SAAS-02-IDENTITY-ARCHITECTURE.md),
[pacote de decisão](../../docs/SAAS-02-IDENTITY-DECISION-PACKET.md),
[story Draft](../../../../docs/stories/SAAS-02.story.md).

## Registro de implementação e IDS

Antes de criar cada arquivo, a busca por similares incluiu `squads/`, os testes
do pacote, `tests/helpers/saas01-d1.ts`, `tests/saas-foundation.test.ts` e o
checkpoint `qa/saas-02-decision-gate/results.json`. Não havia harness
`PublicIdentityAdapter`/`verifyRecentAuth`. `components/` não existe na raiz.

| Arquivo | Decisão | Justificativa |
| --- | --- | --- |
| `tests/helpers/saas02-identity-contract-fixture.ts` | CREATE | Contrato proposto do pacote de decisão; não reutilizar runtime/SDK ou D1 para preparação isolada. |
| `tests/saas02-identity-contract.test.ts` | ADAPT | Reutilizar padrão `node:test`/`node:assert/strict` existente, com imports restritos ao helper. |
| `qa/saas-02-contract-spike/README.md` | CREATE | Registrar execução, alcance e limites específicos deste harness. |
| `qa/saas-02-contract-spike/results.json` | ADAPT | Reutilizar formato local de evidências/gates, sem herdar resultados anteriores nem afirmar aceite da story. |

`[AUTO-DECISION]` Registro de checklist/File List da story → preservar o arquivo
canônico intocado; esta preparação tem somente os quatro arquivos autorizados.
`[AUTO-DECISION]` Política de reauth/idade → manter pendente; nenhum limite
temporal, parecer jurídico ou provedor escolhido por suposição.

As revisões próprias 5.5/6.5 e o DoD limitado à preparação ficam em
`results.json`; não são veredito QA. Os paths de persona `.Codex/...`, gotchas e
os seis arquivos de padrões configurados não estão presentes; foi usada a
persona canônica `.aiox-core/development/agents/dev.md` e os padrões do pacote.
