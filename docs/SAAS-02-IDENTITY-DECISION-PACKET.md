# SAAS-02 — pacote de decisão de identidade, elegibilidade e sessões

> Data da consolidação: 21/10/2026  
> Estado: proposta pronta para decisão; **não aprovada**  
> Escopo: D-02, D-03 e D-04  
> Limite: este documento não seleciona fornecedor, não cria conta externa, não
> contrata serviço, não envia convite e não libera beta ou cadastro público.

## 1. Resultado do gate

SAAS-02 permanece em `Draft`. Há uma proposta técnica e de produto concreta,
mas ainda faltam a escolha do modelo operacional de identidade, a revisão de
Jurídico/Privacidade para usuários de 16 e 17 anos e a aprovação das políticas
de recovery, fatores e sessões. A dependência SAAS-01 também permanece
`In Progress / NEEDS_WORK`; os checkpoints locais existentes não equivalem ao
aceite final de QA.

Este pacote separa quatro gates:

1. **planejamento e mock local:** permite especificar contratos, testes e o
   desenho da story sem SDK, conta, credencial, fornecedor ou pessoa real;
2. **sandbox de candidato:** exige autorização do owner para avaliar o candidato,
   conta de teste, credenciais fora do repositório e leitura dos termos. Esse
   spike produz evidência para a seleção; não exige contrato final prévio;
3. **implementação da SAAS-02:** exige D-02/D-03/D-04 aprovadas, fornecedor
   nominal selecionado e dependência SAAS-01 aceita por QA;
4. **beta externa:** exige também os gates próprios de privacidade, segurança,
   operação, suporte, textos e go/no-go. Nenhum gate anterior libera o seguinte.

## 2. Decisões já confirmadas pelo owner

| Tema | Decisão | Efeito | O que não foi decidido |
| --- | --- | --- | --- |
| Público | beta por convite; cadastro público somente depois de gate posterior | acesso inicial controlado | quantidade, calendário ou abertura pública |
| Idade | mínimo de 16 anos, incluindo pessoas de 16 e 17 anos | casos `<16`, `16`, `17` e `18+` precisam de jornadas e testes distintos | método de aferição, participação do responsável e prova suficiente |
| Responsável | Lahai indicada como responsável formal | nome de referência para a documentação | razão social, CNPJ, endereço, representação e enquadramento jurídico |
| Owner | Pedro é dono e desenvolvedor | owner de produto e implementação | aprovação jurídica ou operacional em nome de terceiros |
| Privacidade | `pedro.guts@gmail.com` | canal documentado | capacidade operacional, SLA ou publicação do canal |

## 3. D-02 — elegibilidade e convites

### 3.1 Proposta de produto

- primeira beta com emissão centralizada pelo owner; convidados não emitem
  novos convites;
- cadastro público fechado até go/no-go específico;
- convite individual, opaco, de uso único, armazenado somente como hash e
  consumido atomicamente;
- estados explícitos: `issued`, `accepted`, `declined`, `expired`, `revoked` e
  `failed`;
- reemissão revoga o convite anterior; replay e dois resgates concorrentes
  convergem para no máximo um aceite;
- email pode indicar o destinatário e apoiar comunicação, mas não prova
  identidade, não autoriza conta e não causa merge;
- menor de 16 anos não pode provisionar conta;
- a jornada de 16/17 fica tecnicamente modelada, porém a ativação externa
  permanece bloqueada até a política versionada de Jurídico/Privacidade.

Os parâmetros de duração e limite de tentativas ficam configuráveis e sem
valor inventado neste gate. O valor final deve ser proposto por
Arquitetura/Segurança, testado e aprovado antes de sair de `Draft`.

### 3.2 Gate de 16 e 17 anos

O recorte de idade do owner é requisito de produto, não uma conclusão jurídica.
A Lei nº 15.211/2025 (ECA Digital) está em vigor e a ANPD publicou orientações
preliminares sobre mecanismos confiáveis de aferição de idade. O próprio
cronograma da ANPD não exclui fiscalização em outros momentos. Portanto, antes
de uma pessoa menor usar a beta, Jurídico/Privacidade deve registrar:

1. aplicabilidade e bases jurídicas ao Fôlego e à Lahai;
2. método proporcional de aferição de idade e sua precisão esperada;
3. participação de responsáveis quando aplicável, sem criar acesso financeiro
   implícito à conta da pessoa de 16/17 anos;
4. dados mínimos, retenção, descarte, contestação e atendimento;
5. configurações protetivas e textos compreensíveis para a faixa etária;
6. tratamento de recusa, incerteza e suspeita de informação falsa.

Não se adotará coleta documental ou biometria como padrão apenas por
conveniência técnica. Qualquer serviço externo de aferição será uma decisão
separada de fornecedor, finalidade e retenção.

Fontes oficiais consultadas em 21/10/2026:

- [Lei nº 15.211/2025 — ECA Digital](https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2025/lei/l15211.htm);
- [ANPD — ECA Digital](https://www.gov.br/anpd/pt-br/assuntos/eca-digital);
- [ANPD — orientações preliminares sobre aferição de idade](https://www.gov.br/anpd/pt-br/assuntos/noticias/anpd-publica-orientacoes-preliminares-e-cronograma-para-afericao-de-idade-no-ambiente-digital).

### 3.3 Critérios verificáveis

- testes sintéticos para `<16`, `16`, `17` e `18+`;
- informação obrigatória ausente mantém a conta sem ativação e permite retomada;
- convite revogado, expirado, recusado, reutilizado ou divergente falha sem
  enumerar conta;
- duas aceitações concorrentes não criam duas contas;
- nenhum responsável recebe acesso à conta financeira por consequência do
  procedimento etário;
- cadastro público continua fechado por configuração server-side.

## 4. D-03 — provedor público de identidade

### 4.1 Invariantes que qualquer opção deve cumprir

- `account_id` continua sendo a identidade interna canônica;
- `(provider, subject)` é estável, único e validado no servidor;
- email nunca é chave de autorização ou merge automático;
- o adapter produz `VerifiedIdentity`; o domínio não interpreta cookie, header,
  JWT ou token do fornecedor;
- provisionamento público começa fechado e só consome convite válido;
- Sites permanece como adapter do piloto durante a transição;
- falha do provedor fecha o acesso e nunca aceita header do cliente;
- saída do fornecedor preserva `account_id`, vínculos auditáveis e rollback.

### 4.2 Alternativas atuais

| Alternativa | Evidência técnica atual | Ajustes obrigatórios | Responsabilidade e risco | Parecer |
| --- | --- | --- | --- | --- |
| Provedor OIDC gerenciado, com sessão opaca local | separa protocolo público do domínio e permite manter a revogação sob o BFF | provar runtime Workers/Vinext, convite, subject estável, fatores, exportação, região, suboperadores, custo e saída | reduz operação do protocolo, mas cria dependência contratual e integração dupla | **categoria recomendada para a beta**, condicionada a comparação e contrato |
| Better Auth com D1 | documentação oficial oferece D1, migrations, sessões listáveis/revogáveis e opção para impedir linking implícito | `accountLinking.disableImplicitLinking=true`; sessão database-backed; não expor token; revogação lida da origem autoritativa | reduz novo datastore, mas transfere patching, disponibilidade, email e recovery para a Lahai | candidato técnico de referência e fallback autogerenciado |
| Clerk gerenciado | documentação oficial oferece convite, revogação e modo invite-only | provar compatibilidade com runtime, subject/linking, sessão local, fatores, dados, preço e saída | menor operação inicial; maior acoplamento ao fornecedor e ao seu modelo de UI/sessão | candidato ao spike gerenciado; não aprovado |
| Supabase Auth | documentação oficial oferece MFA e sessões | automatic linking por email conflita com ADR-011; passkeys estão experimentais; introduz store Postgres separado; alguns controles de sessão dependem de plano | integração e migração adicionais; comportamento de linking exige contenção comprovada | não recomendado como primeira opção neste gate |
| Auth0/OIDC gerenciado | documentação oficial exige autenticar as duas identidades em linking manual; há SDK oficial para Hono/Workers e passkeys documentadas | validar convite, fatores, plano, integração Vinext, região, exportação e sessão opaca local | operação gerenciada com dependência comercial | **candidato prioritário do spike**; não aprovado |
| ChatGPT Sites | já preserva o piloto e resolve identidade verificada | não oferece o produto público completo da SAAS-02 | mantém o acoplamento atual | somente compatibilidade temporária |

Não há cotação, contrato, DPA, SLA ou custo aprovado. Números não foram
inventados. A ficha comercial e de privacidade deverá ser atualizada no dia da
decisão porque planos e capacidades mudam.

Fontes técnicas consultadas em 21/10/2026:

- [Better Auth — database e D1](https://better-auth.com/docs/concepts/database),
  [sessões](https://better-auth.com/docs/concepts/session-management) e
  [account linking](https://better-auth.com/docs/reference/options);
- [Clerk — invitations](https://clerk.com/docs/guides/users/inviting) e
  [invite-only](https://clerk.com/docs/guides/secure/restricting-access);
- [Supabase — identity linking](https://supabase.com/docs/guides/auth/auth-identity-linking),
  [MFA](https://supabase.com/docs/guides/auth/auth-mfa),
  [passkeys](https://supabase.com/docs/guides/auth/passkeys) e
  [sessões](https://supabase.com/docs/guides/auth/sessions);
- [Auth0 — account linking](https://auth0.com/docs/manage-users/user-accounts/user-account-linking/link-user-accounts),
  [SDK Hono](https://github.com/auth0/auth0-hono) e
  [passkeys](https://auth0.com/docs/authenticate/database-connections/passkeys).

### 4.3 Recomendação arquitetural

Adotar **OIDC gerenciado com sessão opaca local e adapter vendor-neutral** como
direção da beta. O spike local começa pelo Auth0, candidato prioritário da
revisão arquitetural, e não presume compatibilidade apenas porque existe SDK
para Workers/Hono: Vinext, store local, convite fechado, revogação e saída
precisam passar pela ficha abaixo. Clerk permanece comparador gerenciado.
Manter Better Auth + D1 como alternativa autogerenciada caso a avaliação
comercial, de privacidade ou de compatibilidade rejeite os candidatos
gerenciados.

A escolha pedida ao owner neste gate é o modelo operacional: gerenciado ou
autogerenciado. A escolha nominal do fornecedor só será aprovada após o spike e
a ficha completa, sem contratar nem inserir credenciais no repositório.

### 4.4 Ficha eliminatória do spike

- callback OIDC/PKCE no runtime real de Workers/Vinext;
- `subject` estável e linking automático por email desabilitado ou contornado de
  forma comprovadamente segura;
- convite fechado e consumo server-side;
- revogação imediata e listagem sanitizada de sessões;
- prova de autenticação recente/step-up emitida pelo servidor;
- fator e recovery compatíveis com a política D-04;
- exportação de vínculos, logs, ambientes, secrets e rollback;
- inventário de dados, região, suboperadores, retenção, exclusão e DPA;
- unidade de cobrança e cenários com premissas explícitas;
- falha fechada, rate limit e observabilidade sem PII.

## 5. D-04 — recovery, fatores e sessões

### 5.1 Política proposta para aprovação

| Área | Proposta | Estado |
| --- | --- | --- |
| Método primário | método gerenciado compatível com PWA; favorecer passkey quando a capacidade escolhida estiver estável e houver alternativa | depende do IdP |
| Fator adicional | step-up obrigatório para ações sensíveis; exigência em todo login depende de Security/UX e da capacidade real | proposta |
| Fallback | alternativa aprovada que não dependa de atendimento informal nem de email como autorização | proposta |
| Sessão | ID opaco, hash no servidor, cookie `Secure`, `HttpOnly`, `SameSite=Lax` ou mais restritivo | obrigatório |
| Persistência | database-backed para permitir revogação imediata; cache/stateless não é fonte autoritativa | obrigatório |
| Rotação | login, recovery, elevação de garantia e mudança de privilégio | obrigatório |
| Revogação | logout, usuário, suspensão, recovery e mudança crítica, validada no servidor | obrigatório |
| Autenticação recente | prova server-side de `auth_time`/step-up; nunca `iat`, `createdAt` ou horário do cliente isoladamente | obrigatório |
| Recovery | resposta neutra, challenge one-time armazenado como hash, expiração, tentativas e abuso configuráveis | obrigatório |
| Perda total | procedimento assistido, auditado e aprovado; suporte nunca pede senha, token ou dado financeiro | depende de política humana |

Durações absolutas, inatividade, janela recente, validade do recovery e limites
de tentativa não recebem números neste documento. Segurança deve propor valores
com threat model e UX; Product aprova o atrito; os testes congelam os parâmetros
versionados. Alterá-los depois exige nova versão da política.

### 5.2 Fronteira técnica

```ts
type VerifiedIdentity = {
  provider: string;
  subject: string;
  email?: string;
  emailVerified?: boolean;
  authenticatedAt: string;
  assurance: string[];
};

type VerifiedSession = {
  publicSessionId: string;
  accountId: string;
  identityId: string;
  authenticatedAt: string;
  assurance: string[];
  current: boolean;
  expiresAt: string;
};

interface PublicIdentityAdapter {
  verify(request: Request): Promise<VerifiedIdentity | null>;
  verifyRecentAuth(request: Request, requiredAssurance: string[]): Promise<boolean>;
}
```

Tokens do provedor e tokens de sessão nunca aparecem em `SessionView`, CLI,
logs ou payload da PWA. Um ID público aleatório referencia a sessão para
revogação; o BFF resolve o token internamente.

Se D1 read replication for habilitado, a verificação de revogação lê a origem
autoritativa (`first-primary` ou mecanismo equivalente). KV ou cache eventual
não decide se uma sessão revogada continua válida.

### 5.3 Matriz mínima de ações sensíveis

Autenticação recente e garantia adicional devem ser verificadas no servidor
para: vincular/desvincular identidade, cadastrar/remover fator, revogar todas as
sessões, alterar contato de recovery, iniciar exportação/exclusão, conectar
banco, alterar cobrança e executar recovery assistido. A política final pode
ampliar essa lista, nunca removê-la sem threat model e aprovação.

### 5.4 Critérios verificáveis

- recovery de conta inexistente e existente tem a mesma forma pública;
- challenge expirado, usado, repetido ou com tentativas excedidas falha;
- recovery concluído revoga as sessões anteriores conforme política;
- remoção do último método recuperável é bloqueada;
- sessão revogada falha imediatamente na leitura autoritativa;
- indisponibilidade do IdP não ativa sessão velha, email ou header como fallback;
- troca A→B não envia cache, fila ou mutação de A para B;
- logs, métricas, CLI e bundle não contêm token, cookie, subject ou email;
- nenhum timestamp do cliente satisfaz autenticação recente.

## 6. Contrato CLI-first a detalhar após aprovação

A primeira implementação continua no domínio e na CLI. A story deverá congelar
nomes, RBAC, schema JSON e códigos de saída para operações equivalentes a:

- `identity account inspect --account-id <uuid>`;
- `identity session list --account-id <uuid>`;
- `identity session revoke --account-id <uuid> --session-id <public-id>`;
- `identity account suspend --account-id <uuid> --reason <code>`;
- `identity invite inspect|revoke|reissue`;
- `identity onboarding status --account-id <uuid>`;
- `identity integrity verify`.

Os comandos administrativos exigem identidade administrativa fora do input,
motivo, auditoria e saída sanitizada. Esses nomes são proposta de contrato, não
CLI implementada.

## 7. Plano após a decisão

1. registrar a escolha gerenciado/autogerenciado e os aprovadores;
2. concluir ficha e spike local do candidato sem usuários reais;
3. aprovar ADR do fornecedor e versão das políticas D-02/D-04;
4. atualizar SAAS-02 com paths, schema, rotas, códigos e valores finais;
5. revalidar Product, Architect e Security; manter `Draft` até cumprir a
   dependência SAAS-01 e o gate de desenvolvimento local;
6. implementar domínio/CLI, observabilidade e testes antes da PWA;
7. tratar sandbox, textos jurídicos e beta em gates separados.

## 8. Evidência local deste checkpoint

Antes de alterar documentação, foi capturado
`qa/saas-02-decision-gate/source-baseline.json` e executado no pacote
`outputs/financas-pessoais`:

- lint: PASS;
- typecheck: PASS;
- testes: 398/398 PASS, zero fail/skip/todo;
- build: PASS.

Esse baseline comprova apenas a integridade local anterior ao pacote de decisão.
Não comprova SAAS-02, provedor, operação, capacidade ou beta.

## 9. Decisão requerida

O owner deve escolher uma das direções abaixo:

- **A — identidade gerenciada (recomendada):** validar Auth0 primeiro, com
  sessão opaca local e adapter neutro; comparar Clerk se a ficha reprovar ou
  deixar risco material, e selecionar nominalmente somente depois da evidência;
- **B — Better Auth + D1 autogerenciado:** spike direto no stack atual, aceitando
  que a Lahai responda por atualização, disponibilidade, email e recovery.

Independentemente da escolha, D-02 continua aguardando revisão
Jurídico/Privacidade para 16/17, e a beta externa continua bloqueada.
