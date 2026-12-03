# SAAS-02 — arquitetura de identidade, onboarding e sessões

> Data: 15/10/2026  
> Estado: contrato arquitetural proposto; exige story, escolha de provedor e revisão Security/Privacy antes de implementação  
> Limite: não abre cadastro público, não cria conta em fornecedor e não altera a sessão do piloto

## 1. Objetivo e contexto brownfield

SAAS-02 substitui a dependência operacional do login do ChatGPT Sites para novos usuários do SaaS por um contrato público de identidade, preservando a conta interna definida em SAAS-01. O domínio continua pertencendo a `account_id`; `(provider, subject)` apenas prova uma identidade ligada à conta. Email, nome, cookie inventado pelo cliente ou header livre nunca autorizam acesso. *(FR-001–FR-008, FR-030, CON-003–CON-004)*

No estado atual, Sites controla login e sessão, e `user_id` ainda é a chave das tabelas implementadas. A SAAS-01 deve entregar `accounts`, `auth_identities`, `AccountResolver`, API v1 e migração aditiva antes do corte de identidade. SAAS-02 não reescreve nem reatribui dados do piloto e não faz merge automático.

## 2. Decisões e pendências

- `[AUTO-DECISION] Escolher IdP agora? → Não` (razão: PRD mantém provedor, custos, região, exportação, SLA e estratégia MFA/passkey pendentes).
- `[AUTO-DECISION] Criar autenticação própria de senha? → Não como default` (razão: aumenta superfície de senha/recovery; comparar provedores gerenciados e passkeys antes).
- `[AUTO-DECISION] Autorizar cadastro público nesta fase? → Não` (razão: beta permanece por convite até privacidade, suporte e operação aprovados).
- `[AUTO-DECISION] Usar email para localizar/mesclar conta? → Apenas contato/recovery aprovado, nunca autorização ou merge` (razão: FR-003, FR-030 e CON-004).

**Decisão humana de 20/10/2026:** beta por convite e, posteriormente, cadastro
público, com cadastro a partir de 16 anos, conforme respostas do owner registradas em
[D-02](OPEN-DECISIONS-REGISTER.md#evidência-de-decisão--d-02).
A abertura pública depende dos gates de lançamento; não está ativada nesta fase.

Permanecem pendentes: IdP, fatores permitidos/obrigatórios, duração e renovação de sessão, janela de autenticação recente, detalhes operacionais de convite, verificação da elegibilidade e controles para usuários de 16 e 17 anos/responsáveis, email transacional, recovery assistido, domínio, região, retenção, custos e SLA.

## 3. Rastreabilidade

| Requisito | Resposta arquitetural |
| --- | --- |
| FR-001–FR-004 | conta interna server-side e vínculo único `(provider, subject)` |
| FR-005, FR-008 | `AccountContext` obrigatório; cliente não escolhe conta |
| FR-006 | listar/revogar sessões e auditar mudanças de identidade |
| FR-007 | recovery e proteção adicional aprovados antes de cadastro público |
| FR-030 | sem merge por email; vínculo explícito e recente |
| FR-031–FR-034 | sessão web/PWA; cliente nativo futuro usa contrato público próprio |
| FR-038, FR-052–FR-055 | eventos sanitizados e CLI anterior à UI administrativa |
| NFR-001–NFR-008 | isolamento, sessão inválida, CSRF, secrets, logs, abuso e reauth |
| NFR-014–NFR-016 | onboarding, erros e recovery acessíveis e compreensíveis |
| NFR-021–NFR-025 | gates, ambientes, telemetria, alertas e runbooks |
| NFR-026–NFR-029 | inventário, minimização, operadores e mudança de finalidade |
| CON-001–CON-004 | piloto preservado; migração confirmada; conta neutra; sem email-owner |
| CON-008–CON-014 | PWA/pt-BR/CLI/story/monólito; sem metas inventadas |

## 4. Fronteiras e componentes

```mermaid
flowchart LR
    P[PWA] --> BFF[Identity BFF]
    BFF --> IDP[IdP escolhido]
    BFF --> IA[Identity Adapter]
    IA --> AR[Account Resolver SAAS-01]
    AR --> ACC[(accounts + auth_identities)]
    BFF --> SM[Session Manager]
    SM --> SES[(sessions/factors/recovery)]
    BFF --> AUD[Audit sanitizado]
    AR --> API[API v1]
```

| Componente | Responsabilidade |
| --- | --- |
| `IdentityProvider` adapter | iniciar/validar protocolo do IdP e produzir `VerifiedIdentity` |
| `AccountResolver` | resolver vínculo e estado de conta sem expor `subject` |
| Session Manager | criar, rotacionar, listar, revogar e expirar sessões |
| Factor Manager | registrar/remover/verificar MFA ou passkey conforme política |
| Recovery Service | tokens one-time, limite de abuso e recuperação observável |
| Invitation/Onboarding | convite, aceite versionado e provisionamento controlado |
| Recent Auth Policy | exigir prova recente em operações sensíveis |
| Audit | eventos de login, recovery, fator e vínculo sem token/PII desnecessária |

## 5. Critérios para selecionar o provedor

| Critério | Evidência exigida |
| --- | --- |
| Protocolos | OIDC/OAuth 2.1 aplicável, PKCE para cliente público, cookies/sessões web seguras |
| Fatores | passkey/WebAuthn e/ou MFA com recovery e fallback aprovados |
| Sessões | revogação server-side, rotação, listagem ou suporte a controle equivalente |
| Tenant/account | `subject` estável; email verificado não muda ownership |
| Security | proteção de abuso, logs, incidentes, secrets e assinatura de tokens |
| Privacy | região, suboperadores, retenção, exportação/exclusão e DPA |
| Operação | sandbox/staging separados, observabilidade, SLA e suporte |
| Portabilidade | exportar vínculos e substituir adapter sem migrar `account_id` |
| Custo | unidade de cobrança e cenários medidos, sem pressupor volume |

Seleção exige ADR comparativa e aprovação Architect/Security/Privacy/Product. O provedor ativo é configuração server-side versionada; troca usa dupla validação e plano de rollback, nunca migração por email.

## 6. Contratos internos e modelo conceitual

```ts
type VerifiedIdentity = {
  provider: string;
  subject: string;
  email?: string;
  emailVerified?: boolean;
  authenticatedAt: string;
  assurance?: string[];
};

type SessionView = {
  id: string;
  current: boolean;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  label?: string;
};
```

| Entidade | Conteúdo mínimo | Regra |
| --- | --- | --- |
| `auth_identities` | account, provider, subject, metadados verificados | unique `(provider, subject)` |
| `auth_sessions` | ID opaco/hash, conta, identidade, tempos, estado, contexto mínimo | token bruto nunca persistido em log |
| `auth_factors` | tipo, provider handle, estado, datas | segredo/chave privada fica no provedor/armazenamento seguro |
| `recovery_challenges` | hash, finalidade, expiração, uso, tentativas | curto, one-time e rate-limited |
| `identity_link_challenges` | conta atual, novo provider, nonce, expiração | sessão recente + prova dos dois lados |
| `auth_events` | ação, resultado, conta/identidade pseudonimizadas | sem token, cookie, senha ou snapshot |

Schema físico e índices são responsabilidade conjunta de Architect/Data Engineer na story. Dados de senha não entram no Fôlego se o IdP gerenciado os processar.

## 7. API proposta

Todas as rotas usam HTTPS, envelope de erro do `/api/v1`, `Cache-Control: private, no-store`, correlation ID, schema/tamanho/origin/CSRF quando aplicável e rate limit por IP + identidade + conta.

| Método/rota | Autorização | Resultado |
| --- | --- | --- |
| `POST /api/v1/auth/start` | convite/fluxo aprovado | inicia redirect/challenge sem revelar existência de conta |
| `GET /api/v1/auth/callback` | state/nonce/PKCE | valida IdP e cria/rotaciona sessão |
| `POST /api/v1/auth/logout` | sessão | revoga sessão atual no servidor |
| `GET /api/v1/auth/sessions` | sessão | sessões mascaradas da própria conta |
| `DELETE /api/v1/auth/sessions/{id}` | sessão; recente para ação de risco | revoga sessão própria |
| `POST /api/v1/auth/sessions/revoke-all` | autenticação recente | revoga outras sessões e rotaciona atual conforme política |
| `POST /api/v1/auth/recovery/start` | público com antiabuso | resposta neutra e challenge quando elegível |
| `POST /api/v1/auth/recovery/complete` | token one-time + fator/política | recovery e rotação total |
| `GET /api/v1/auth/factors` | sessão | fatores mascarados/elegibilidade |
| `POST /api/v1/auth/factors/*` | autenticação recente | registra/verifica fator |
| `DELETE /api/v1/auth/factors/{id}` | recente + alternativa segura | remove fator sem lockout |
| `POST /api/v1/auth/identities/link` | recente + nova identidade completa | vínculo explícito |
| `DELETE /api/v1/auth/identities/{id}` | recente + alternativa restante | desvincula sem deixar conta inacessível |

Paths finais dependem da story e capacidades do IdP. Callback nunca recebe `account_id` como owner; state e nonce são validados e vinculados ao browser/fluxo.

## 8. Fluxos

### 8.1 Convite e primeiro acesso

```mermaid
sequenceDiagram
    participant U as Pessoa convidada
    participant F as Fôlego
    participant I as IdP
    participant A as Account Resolver
    U->>F: abrir convite válido
    F->>I: auth request + state/nonce/PKCE
    I-->>F: callback validado
    F->>A: VerifiedIdentity + política de provisionamento
    alt convite/provisionamento inválido
      A-->>U: acesso negado sem enumerar conta
    else permitido
      A-->>F: AccountContext
      F-->>U: sessão rotacionada + onboarding
    end
```

Aceite de termos/aviso só é solicitado com versões humanas aprovadas. Evidência de aceite não é consentimento genérico para banco, WhatsApp, analytics ou treinamento.

### 8.2 Recovery

Recovery usa resposta uniforme, challenge one-time, expiração, limite de tentativas, notificação de segurança e revogação das sessões anteriores. O fluxo não revela se email existe. Mudança de email/fator exige autenticação recente ou processo assistido auditado. O suporte nunca solicita senha, token, backup ou conteúdo financeiro.

### 8.3 Vínculo de segunda identidade

Sessão atual recente inicia o vínculo; o usuário autentica integralmente no novo IdP; o servidor verifica que `(provider, subject)` não pertence a outra conta; confirmação final grava o vínculo e evento. Conflito interrompe o fluxo. Merge de contas permanece fora de escopo.

## 9. Segurança

- cookies opacos `Secure`, `HttpOnly`, `SameSite=Lax` ou mais restritivo; escopo mínimo de domínio/path;
- rotação após login, recovery, elevação de garantia e mudança de privilégio;
- OAuth/OIDC com state, nonce, PKCE e allowlist exata de redirect URI;
- validação de issuer, audience, assinatura, algoritmo, tempo e replay;
- nenhuma chave privada/token em browser, log, analytics ou URL persistida;
- CSRF e reautenticação para vínculo, fator, exportação, exclusão, banco e cobrança;
- recovery rate-limited e resistente a enumeração;
- sessão revogada bloqueia API imediatamente conforme capacidade aprovada;
- sessão de conta suspensa/deletion pending limita acesso ao estado e às ações autorizadas;
- suporte/admin com RBAC, motivo e auditoria; sem impersonation silenciosa.

Threats adicionais: credential stuffing, takeover de email, SIM swap se SMS for considerado, MFA fatigue, passkey perdida, callback injection, session fixation, replay, open redirect, token leakage e vínculo cross-account. Cada um exige teste ou risco residual aceito.

## 10. CLI first e operação

Antes da UI, uma CLI administrativa autenticada e auditada deve permitir, sem imprimir email/subject/token:

- inspecionar estado de conta/identidade por ID interno;
- listar e revogar sessões;
- inspecionar fatores apenas por tipo/estado;
- bloquear/desbloquear provisionamento por convite conforme policy;
- iniciar recovery assistido somente com autorização e motivo;
- verificar integridade de vínculos e detectar identidade duplicada;
- exportar relatório sanitizado de eventos por correlation ID.

Comandos finais, RBAC e mecanismo de autenticação da CLI pertencem à story. Nenhum comando pode selecionar outra conta por input sem autorização administrativa explícita e auditada.

## 11. Observabilidade e resposta

Métricas: login start/success/failure por código, callback inválido, recovery start/complete, fator enroll/challenge/failure, sessões revogadas, bloqueios por abuso, vínculo/conflict e indisponibilidade do IdP. Logs usam correlation ID, provider normalizado, fase, duração, resultado e IDs internos pseudonimizados.

Alertas: pico de falhas/recovery, replay/state inválido, revogação falhando, chave/issuer incompatível, IdP indisponível e vínculo cross-account. Runbook deve definir degradação fail-closed, comunicação e recovery operacional antes da beta.

## 12. Testes e gates

- conta nova por convite; convite expirado/reutilizado;
- mesma identidade concorrente converge para uma conta;
- mesmo email em providers diferentes não mescla;
- subject já ligado bloqueia vínculo;
- state/nonce/PKCE/issuer/audience/assinatura/replay inválidos;
- sessão ausente, expirada, revogada, rotacionada e trocada;
- CSRF/origin/content type e enumeração;
- recovery inexistente retorna forma neutra; token expirado/replay/força bruta;
- fator perdido e remoção sem lockout; reauth expirado;
- duas contas A/B em toda rota de sessão/identidade;
- IdP indisponível não usa header ou sessão velha como fallback;
- logs/bundles sem token, cookie, subject, email ou conteúdo financeiro;
- regressão do piloto e rollback para adapter Sites sem reatribuir dados.

Gate de saída: SAAS-01 verificada; IdP/contrato/DPA selecionados; threat model e UX revisados; privacy/terms aprovados; recovery e suporte ensaiados; testes negativos e acessibilidade aprovados; staging separado; rollback exercitado. Cadastro público continua bloqueado até SAAS-03, SAAS-06/07 e gate de lançamento.

## 13. Compatibilidade e rollout

1. Manter Sites como adapter do piloto.
2. Implementar novo adapter atrás de flag fail-closed em ambiente isolado.
3. Testar contas novas por convite sem tocar dados do piloto.
4. Vincular identidade adicional ao piloto somente em sessão comprovada e com confirmação explícita.
5. Observar erros, recovery e revogação antes de ampliar convites.
6. Retirar adapter Sites apenas em story própria, com exportação/rollback e titular não bloqueado.

## 14. Decisões pendentes

| Decisão | Responsáveis | Gate |
| --- | --- | --- |
| IdP e contrato | Product, Architect, Security, Privacy, DevOps | antes da story/integração |
| MFA/passkey e fallback | Security, Product, UX | antes da beta externa |
| duração/reauth/recovery | Security, Privacy, Support | antes de testes E2E |
| convite e público/idade | Product, Legal/Privacy | antes do onboarding externo |
| email transacional | Product, Privacy, DevOps | antes de recovery real |
| retenção de sessões/eventos | Privacy/Legal, Security | antes de produção |
| host e domínio público | Architect, DevOps, Product | antes de callback real |
| suporte e prova de titularidade | Support, Security, Privacy | antes da beta |

Nenhuma pendência pode ser preenchida por suposição durante implementação. Alteração incompatível de sessão exige ADR, migração e plano de rollback.
