# ADR-011 — conta interna, identidade e sessões

Data: 15/10/2026. Estado: aprovado para detalhamento da SAAS-01. Escopo: fundação multiusuário. O provedor público de autenticação ainda não foi selecionado.

## Contexto

O piloto usa o `userId` entregue pelo ChatGPT Sites como proprietário das linhas no D1. Esse desenho já isola visitantes autenticados, mas acopla o domínio financeiro a um provedor externo e não oferece cadastro, recuperação ou MFA próprios para um SaaS.

## Decisão

O proprietário canônico será uma conta interna identificada por `account_id` UUID aleatório, gerado no servidor. Uma identidade autenticada será representada por `(provider, subject)` e ligada a uma única conta. Email, nome e headers enviados diretamente pelo cliente não concedem acesso.

Na SAAS-01, o ChatGPT Sites continua como primeiro adapter de identidade para preservar o piloto. A autenticação pública, recuperação e MFA/passkey pertencem à SAAS-02. O código de domínio recebe apenas um `AccountContext` resolvido no servidor.

```mermaid
sequenceDiagram
    participant C as Cliente
    participant E as Edge/BFF
    participant I as IdentityProvider
    participant A as AccountResolver
    participant R as Repositório
    C->>E: cookie/sessão gerenciada
    E->>I: verificar sessão
    I-->>E: provider + subject verificados
    E->>A: resolver identidade
    A-->>E: account_id + estado
    E->>R: operação com account_id
    R-->>E: dados somente da conta
    E-->>C: resposta sem subject interno
```

## Contratos internos

```ts
type VerifiedIdentity = {
  provider: string;
  subject: string;
  email?: string;
  emailVerified?: boolean;
  authenticatedAt?: string;
};

type AccountContext = {
  accountId: string;
  status: 'active' | 'suspended' | 'deletion_pending';
  identityId: string;
  provider: string;
  authenticatedAt?: string;
};

interface IdentityProvider {
  verify(request: Request): Promise<VerifiedIdentity | null>;
}
```

O adapter é a única camada que interpreta headers/cookies do provedor. Handlers e repositórios não recebem `userId` do browser. Toda operação de negócio exige `AccountContext`.

## Resolução e provisionamento

1. Verificar a sessão pelo adapter confiável do ambiente.
2. Normalizar `provider` e validar `subject` sem truncar ou alterar seu significado.
3. Buscar `auth_identities` pela restrição única `(provider, subject)`.
4. Se não existir e o ambiente permitir provisionamento, criar `accounts` e `auth_identities` na mesma transação.
5. Se existir, carregar a conta e recusar estados diferentes de `active`, salvo rotas próprias de recuperação/privacidade.
6. Registrar evento de auditoria sem incluir token, cookie ou dados financeiros.

Provisionamento automático fica habilitado apenas para o piloto privado durante a SAAS-01. O cadastro público precisa de fluxo explícito na SAAS-02.

## Email, vínculo e merge

- Email verificado pode receber notificações e apoiar recuperação; não é chave de autorização.
- Contas não são unidas automaticamente por email igual, nome igual ou domínio.
- Vincular uma segunda identidade exige sessão recente da conta atual, autenticação completa no novo provedor e confirmação explícita.
- Um `(provider, subject)` já ligado a outra conta impede o vínculo e gera evento de segurança.
- Merge de contas fica fora da SAAS-01. Se for criado depois, precisará de processo reversível, trilha e confirmação dos dois lados.

## Sessões

Durante a SAAS-01, o Sites continua responsável pela sessão externa. O Fôlego não cria um segundo cookie de autenticação. Quando a autenticação própria for adotada:

- cookies serão `Secure`, `HttpOnly` e `SameSite=Lax` ou mais restritivo;
- IDs de sessão serão opacos, rotacionados após login e mudança de privilégio;
- sessões poderão ser listadas e revogadas;
- recuperação, vínculo de identidade, exportação, exclusão e cobrança exigirão autenticação recente;
- MFA/passkey será exigido conforme risco e decisão do PRD;
- logout invalidará a sessão no servidor, não apenas o estado do frontend.

## Autorização

- Repositórios exigem `account_id` como primeiro argumento ou membro obrigatório do contexto.
- Nenhuma consulta financeira admite `account_id` opcional.
- IDs de recursos são sempre resolvidos junto com `account_id`.
- Recurso de outra conta responde 404 quando a existência não deve ser revelada; 403 fica reservado a ação autenticada e conhecida sem permissão.
- Jobs e webhooks carregam um vínculo persistido pelo servidor, nunca uma conta escolhida no payload externo.
- `expectedUserId` do piloto é precondição de troca de sessão, não fonte de autenticação. No contrato novo ele vira `expectedAccountId` durante a compatibilidade.

## Falhas e estados

| Situação | Resultado |
| --- | --- |
| Sessão ausente/inválida | 401, sem provisionar conta |
| Identidade válida sem vínculo e provisionamento fechado | 403 |
| Conta suspensa | 403 e evento auditável |
| Conta em exclusão | acesso limitado ao estado/recuperação prevista |
| `expectedAccountId` diferente | 409 antes de qualquer escrita |
| Identity provider indisponível | 503, sem usar headers não verificados como fallback |

## Evidência exigida

- duas identidades com dados e caches diferentes;
- tentativa de ler, gravar, restaurar e exportar outra conta;
- headers forjados sem identidade do runtime;
- troca de sessão com mutação pendente;
- mesmo email em dois providers sem merge;
- replay de provisionamento concorrente sem duas contas;
- conta suspensa e em exclusão;
- falha do provider sem fallback inseguro;
- eventos sem tokens, headers ou conteúdo financeiro.

## Consequências

O núcleo deixa de conhecer o provedor de autenticação e pode servir PWA e futuro app nativo pela mesma API. A migração exige manter a chave antiga temporariamente e provar o mapeamento antes de cortar a leitura legada. Cadastro público, recovery e MFA continuam bloqueados até a SAAS-02.
