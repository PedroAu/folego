# Fôlego SaaS — threat model e matriz de isolamento

Data: 15/10/2026. Estado: baseline para SAAS-01. Revisar a cada nova integração, exposição pública ou alteração de identidade, persistência, banco e cobrança.

## Escopo e objetivo

Proteger contas pessoais, registros financeiros, sessões, backups, histórico, consentimentos e integrações contra acesso entre usuários, tomada de conta, alteração indevida, perda e exposição. O modelo cobre PWA, futuro cliente mobile, edge/BFF, D1, cache local e jobs. Open Finance e billing recebem extensões próprias antes de suas stories.

## Ativos

- identidade, sessões e fatores de recuperação;
- movimentos, dívidas, metas, snapshots e histórico;
- backups e exportações;
- vínculos com provedores e consentimentos;
- entitlement e estado de assinatura;
- trilha de auditoria e registros de privacidade;
- secrets, chaves de assinatura e credenciais de infraestrutura.

## Atores e fronteiras de confiança

| Ator/fronteira | Confiança |
| --- | --- |
| Browser/PWA ou futuro app | Não confiável para autorização e plano |
| Rede pública | Não confiável; HTTPS obrigatório |
| Edge/BFF | Confia apenas em identidade verificada pelo adapter |
| Repositórios/jobs | Confiam no `AccountContext` servidor e em eventos autenticados |
| Provedor de identidade | Externo; falha fechada e subject estável |
| D1/backups | Infraestrutura autorizada; acesso mínimo e auditoria |
| Open Finance/billing | Externos; webhooks autenticados e idempotentes |
| Operador/suporte | Privilégio mínimo, ações registradas, sem acesso casual a conteúdo |

## Ameaças e controles

| ID | Ameaça | Controle exigido | Evidência |
| --- | --- | --- | --- |
| T01 | IDOR entre contas | repositórios sempre filtram `account_id`; 404 sem enumeração | testes A lê/grava IDs de B |
| T02 | Header de identidade forjado | somente adapter do runtime cria principal | chamadas diretas retornam 401 |
| T03 | Merge por email | unique provider+subject; merge explícito fora de escopo | mesmo email gera contas separadas |
| T04 | Troca de sessão durante mutação | `expectedAccountId`, CAS e pendência por conta | A pendente após login B é bloqueada |
| T05 | Replay/dupla gravação | mutation ID + hash + receipt durável | retry igual não duplica; diferente dá 409 |
| T06 | CSRF | cookie SameSite, origem, content type e token/header de mutação | requests cross-site recusadas |
| T07 | XSS e conteúdo externo | escape por padrão, CSP, sem HTML bancário/usuário | testes de payload e CSP |
| T08 | Sequestro/fixação de sessão | rotação, revogação, autenticação recente e MFA futuro | testes de sessão revogada/rotacionada |
| T09 | Enumeração/abuso | mensagens neutras, rate limit e alertas | 404/429 sem revelar contas |
| T10 | Vazamento em logs | allowlist de campos e redaction | varredura de logs/fixtures |
| T11 | Cache cruzado/offline | namespace por account, no-store e SW sem `/api` | troca A/B offline e inspeção de caches |
| T12 | Backup/exportação exposta | autenticação recente, arquivo protegido e expiração | download por outra conta recusado |
| T13 | Migração parcial | ledger, hashes, transação, flags e rollback | fault injection por etapa |
| T14 | Snapshot malicioso/grande | schema, limites, parse seguro e escrita após validação | 400/413 preservam origem |
| T15 | Dependência comprometida | lockfile, audit/SCA, revisão de bundle e atualização controlada | relatório por release |
| T16 | Secret em cliente/repo | runtime secret, scanner e menor privilégio | bundle/repo scan sem segredo |
| T17 | Operador excessivo | RBAC administrativo, motivo e auditoria | teste de ação sem função adequada |
| T18 | Restauração indevida | versão pertence à conta; restore cria nova revisão | tentativa cross-account e revision conflict |
| T19 | Disponibilidade/degradação | timeout, retry controlado, fila, backup e modo leitura | testes de falha parcial |
| T20 | Cliente mobile adulterado | servidor revalida tudo; sem segredo no app | chamadas fora do app têm mesma autorização |

## Matriz de isolamento

Cada linha deve receber teste negativo com contas A e B.

| Recurso/operação | Leitura | Criação/alteração | Exclusão/restore | Cache/job |
| --- | --- | --- | --- | --- |
| Conta/perfil | própria | própria | encerramento próprio | namespace próprio |
| Snapshot atual | própria | CAS próprio | substituição própria | pendência própria |
| Histórico | próprio | criado por operação própria | restore próprio | sem cache compartilhado |
| Mutation receipts | nunca expostos | gerados por conta | retenção controlada | dedupe por conta |
| Backup/exportação | própria | gerada sob autenticação recente | expira/apaga | objeto com owner |
| Conexão bancária | própria | item ligado no servidor | revogação própria | job carrega owner persistido |
| Entitlement | próprio | somente billing/admin autorizado | cancelamento por evento válido | webhook idempotente |
| Auditoria | escopo permitido | append-only | retenção definida | sem conteúdo financeiro |
| Privacy request | própria | própria | estado controlado | worker por conta |

## Controles transversais

- CSP compatível com o frontend e sem `unsafe-eval` em produção.
- HSTS no domínio público; cookies seguros quando a sessão própria existir.
- validação de schema, tamanho, método, origem, conteúdo e tempo em cada borda;
- privilégios mínimos para banco, fila, secrets e observabilidade;
- separação de dev/staging/prod e proibição de dados reais em testes;
- backups criptografados e restauração exercitada;
- dependências fixadas por lockfile e advisories tratados como gates explícitos;
- alertas para falhas repetidas de login, 403/409 anormais, migração divergente e fila parada.

## Privacidade nos logs

Permitido: correlation ID, rota normalizada, status, duração, account ID pseudonimizado, código de erro e versão da aplicação. Proibido: email, subject externo, cookie, token, descrição, categoria livre, saldo, snapshot, payload bancário ou conteúdo do backup.

## Gate de SAAS-01

Antes do handoff ao QA, todos os cenários T01–T18 aplicáveis à fundação devem ter teste ou justificativa de não aplicabilidade. T19 exige exercício de falha de identidade/D1 e rollback. T20 é validado no contrato da API mesmo sem app nativo.

Risco residual, aceite e responsável devem ser registrados na story. Um teste unitário isolado não substitui verificação de rota, banco local/staging e dois contextos autenticados.
