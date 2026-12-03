# SAAS-01 — especificação de migração de dados

Data: 15/10/2026. Estado: proposta técnica para critérios da story. A execução depende de story aprovada, backup verificado e migration gerada pelo fluxo Drizzle do pacote.

## Objetivo

Substituir a propriedade baseada diretamente no `user_id` externo por `account_id` interno sem perder, mesclar ou atribuir registros a outra pessoa. A migração é aditiva e mantém as tabelas legadas durante a validação.

## Estado de origem

- `cloud_current`: uma linha atual por `user_id`.
- `cloud_history`: versões por `(user_id, revision)`.
- `cloud_mutations`: recibos idempotentes por `(user_id, mutation_id)`.
- cache local e pendências usam namespace por identidade externa.
- leitor bancário hospedado usa proprietário e itens configurados em secrets; ele não será migrado para multiusuário nesta story.

## Estado de destino

Novas tabelas, sem alterar a migration `0000` já aplicada:

| Tabela | Chave | Conteúdo |
| --- | --- | --- |
| `accounts` | `id` UUID | estado, localidade, moeda, fuso e timestamps |
| `auth_identities` | `id` UUID; unique `(provider, subject)` | vínculo com conta e metadados mínimos verificados |
| `account_current` | `account_id` | revisão, snapshot, mutação/hash e atualização |
| `account_history` | `(account_id, revision)` | snapshot, motivo e instante |
| `account_mutations` | `(account_id, mutation_id)` | hash, revisão e instante |
| `migration_ledger` | `(migration_name, legacy_key)` | conta alvo, estado, geração, prova versionada e instante |
| `account_mutation_protocols` | `(account_id, mutation_id)` | correspondência imutável account/legacy, sem payload; FK composta RESTRICT para receipt |

Além das seis entidades de domínio/migração, a implementação de NFR-007 e do contrato de abuso inclui a tabela técnica `rate_limit_buckets` (chave pseudonimizada/categoria/janela/contador/expiração), sem dados financeiros ou identidade bruta. A migration deve criá-la pelo mesmo mecanismo oficial e registrar o arquivo gerado; ela não entra no manifesto de cópia financeira.

As constraints de revisão, motivo e idempotência permanecem equivalentes às tabelas atuais. Todas as foreign keys apontam para `accounts.id`; índices começam por `account_id`.

## Estratégia

### M0 — preflight

1. Bloquear a execução se as migrations esperadas ou bindings não existirem.
2. Registrar contagens, tamanho, revisões e hashes dos registros sem imprimir snapshots.
3. Validar um backup restaurável em ambiente separado.
4. Confirmar feature flags com leitura v2 desligada.

### M1 — schema aditivo

Criar as seis tabelas novas e seus índices. Não modificar nem apagar tabelas legadas. Reexecutar a migration deve ser idempotente pelo mecanismo de migrations, não por DDL durante requests.

### M2 — provisionamento por login comprovado e cópia confirmada

O primeiro login verificado pode resolver/provisionar somente account e identity, conforme ADR-011. A cópia financeira é uma etapa separada e exige confirmação explícita, vinculada no servidor à identidade atual, conta destino e manifesto da origem. Login, leitura GET, flag ligada ou clique de sincronização não substituem essa confirmação (FR-027 e AC6). Em ensaio CLI, a confirmação é opção explícita sobre fixtures sintéticas; nunca varre outras identidades.

Depois do login comprovado e da confirmação válida:

1. Resolver `(provider='chatgpt-sites', subject=userId)`.
2. Em transação, criar `account` e `auth_identity` se ainda não existirem.
3. Buscar o conjunto legado daquele `userId`.
4. Copiar current, history e mutation receipts para as tabelas v2, preservando revisões, timestamps, motivos, hashes e mutation IDs. Preservar `request_hash` byte a byte e identificar sua versão `legacy-user-v1`; a versão `account-v1` pertence a operações novas. Não recalcular hashes de receipts substituindo expectedUserId por expectedAccountId. Receipt não tem FK para history, pois a retenção pode podar o resultado sem permitir replay. Se o resultado aceito tiver sido podado, retry retorna 409 `MUTATION_RESULT_PRUNED`, sem nova revisão ou efeito.
5. Calcular e comparar contagens e hashes canônicos.
6. Gravar `migration_ledger` como `verified` somente após todas as comparações.

Antes de ler/copiar a origem, estabelecer um estado durável de preparação no ledger, respeitado por writers v1 e legados; ele impede escritas concorrentes daquela identidade durante captura, cópia e verificação. O ledger identifica de forma inequívoca migration, identidade/origem, conta destino, confirmação, versão do manifesto/hash e etapa. Os bytes canônicos para comparação são diferentes do algoritmo histórico de request_hash: o manifesto versionado ordena linhas por suas chaves e inclui current, history e todos os receipts. Não reordenar nem rehashar receipts originais.

A API D1 disponível oferece batch, não transação interativa com JavaScript. Hash calculado entre dois awaits não está automaticamente na mesma transação: usar fence durável mais revalidação transacional da origem antes de publicar verified, ou batch condicional equivalente cuja atomicidade seja demonstrada no emulador. Uma linha verified nunca pode preceder a confirmação de todas as cópias/comparações. Falha deixa o estado bloqueado/retomável e a origem preservada, sem liberar writers sobre cópia parcial.

O processo não varre identidades desconhecidas nem atribui dados pela presença de email. Execuções concorrentes convergem pela unique constraint da identidade e pelo ledger.

### M3 — leitura preferencial v2

Para uma identidade com ledger `verified` e `FOLEGO_SAAS_V2_READ_ENABLED=true`, ler v2. As três flags têm default false e valores inválidos falham fechado. Escrita v2 exige leitura v2 habilitada; shadow isolada não habilita v2. Para uma identidade ainda não migrada, manter a leitura legada. Um erro v2 não retorna estado vazio e não cai silenciosamente para um snapshot legado potencialmente divergente. Enquanto a cópia aguarda confirmação, v1 financeiro fica indisponível em vez de expor conta provisionada como vazia sobre dados legados existentes; o piloto legado continua preservado. Nenhuma flag permite ignorar o fence ou tratar preparação como verified. Se o legado ainda for a autoridade e aceitar nova escrita após uma cópia verificada, essa escrita deve invalidar a verificação na mesma transação; v2 permanece bloqueado até nova verificação. Alternativamente, manter ambas as rotas somente leitura durante o ensaio. Não manter ledger verified sobre origem que continuou mudando independentemente.

### M4 — escrita e compatibilidade

Depois de validar M3, as mutações gravam v2. Com `FOLEGO_SAAS_V2_SHADOW_WRITE_ENABLED=true`, o writer calcula hash account canônico e hash legado histórico da requisição bruta validada e usa um único batch D1 para current, history, receipts, projeção e sidecar. Qualquer falha da sombra aborta o batch inteiro; não há commit principal seguido de replicação eventual nem nova execução do efeito financeiro.

O receipt primário é imutável e conserva `hash_version`. O sidecar existe somente para receipt account-v1 aceito com shadow e registra `mapping_version=account-legacy-v1`, vínculo, ambos os hashes, revisão e timestamp do receipt. Sua FK composta não aponta para history; poda não remove receipts nem sidecars. O receipt primário é inserido antes do sidecar para respeitar a FK imediata; `changes()=1` dessa inserção imediatamente anterior, mais os campos do efeito aceito, impede fabricar mapeamento em retry concorrente. A equivalência SQL completa tem anti-joins nos dois sentidos e erro SQL real em divergência, revertendo o batch D1.

Cada efeito financeiro novo incrementa `data_generation`, marca `shadow_state=unverified` e limpa manifesto/source_hash/target_hash na mesma transação. Retry e CAS perdido não alteram geração, prova nem retenção. Verificação calcula `canonical-shadow-v1` em streaming de um snapshot por leitura e páginas pequenas de receipts: `legacyHash`, `projectedHash`, `accountHash`, `protocolsHash`, generation e contagens de current/history/receipts/protocolos. A projeção resolve o hash de cada current pelo receipt correspondente. Todos os receipts, inclusive resultados podados, entram na prova. O manifesto antigo `canonical-json-v1` só é aceito para conjuntos puramente legados sem sidecar ou receipt account-v1; sua validação não é reinterpretada como algoritmo novo.

A publicação da prova exige CAS de generation, run ID, estado, vínculo e conta ativa; um writer concorrente impede publicar manifesto stale. Somente uma comparação canônica completa pode marcar a sombra `consistent`. Escrita exclusiva v2 conserva o efeito, mas não cria sidecar depois; habilitar shadow sobre um conjunto divergente falha fechado, sem reconciliar ou fabricar preimagem.

Depois de migrada a identidade, ambas as rotas seguem a mesma autoridade durável. Desligar flags sobre ledger `verified` bloqueia ambas com 503, sem fallback stale. Rollback primeiro calcula e valida a prova completa sem alterar o ledger; rejeição prévia preserva a autoridade anterior, sem certificar integridade. Só então adquire `rolling_back` por CAS de binding ativo, legacy key, estado, run e geração, congela writers e repete a prova completa. Muda para `rolled_back` somente por CAS da mesma geração/fence. Falha após adquirir a fence conserva bloqueio e dados para retomada explícita; nenhum catch libera `verified` automaticamente. Leituras e replays legados também revalidam status/autoridade no ponto transacional de acesso. O contrato e as regressões estão em [ROLLBACK-REJECTION-DESIGN](../qa/SAAS-01-ROLLBACK-REJECTION-DESIGN.md).

Depois do rollback, novas escritas legadas são legítimas: incrementam generation e invalidam a prova no próprio batch. Re-migração exige novo preflight, confirmação de conta/manifesto/backup e fence `preparing`. Ela verifica a correspondência de todos os receipts primários anteriores, conserva receipts account-v1 e sidecars imutáveis, acrescenta só receipts cloud novos como legacy-user-v1, copia current/history e restaura no current o hash primário do receipt. Não apaga/reclassifica todos os receipts nem exige uma prova antiga consistente sobre dados que o legado voltou legitimamente a alterar.

Cópia puramente legada preserva inclusive 51+ histories existentes; verify, retry, CAS perdido e rollback não podam. O próximo save/restore novo aplica retenção 50, com asserção SQL condicionada ao token de efeito novo antes do receipt; quando shadow está habilitada, ambos os lados são podados atomicamente. Prova com receipt account-v1 ou geração financeira posterior exige limite 50. O contrato detalhado e os casos de corrida estão em [SHADOW-DESIGN](../qa/SAAS-01-SHADOW-DESIGN.md).

### M5 — corte e retenção

Remover a leitura legada somente depois de:

- todos os usuários ativos esperados terem ledger `verified`;
- testes de conta trocada, concorrência, restore e offline passarem;
- backup e rollback serem exercitados;
- período de observação definido na story terminar sem divergência.

As tabelas legadas ficam somente leitura pela janela de retenção aprovada. A remoção física exige outra migration e autorização específica.

## Cache e pendências do navegador

- criar namespace v2 por `account_id` somente após resolução autenticada;
- preservar namespaces legados até importação confirmada;
- oferecer prévia e backup antes de transferir dados locais;
- nunca atribuir cache legado automaticamente ao primeiro login encontrado;
- pendência mantém `expectedAccountId`, revisão base e mutation ID;
- troca de conta interrompe envio e não move a pendência;
- service worker continua sem armazenar respostas `/api/`.

## Invariantes

1. Cada identidade externa pertence a no máximo uma conta.
2. Cada linha financeira v2 pertence a exatamente uma conta.
3. Revisões são positivas e crescentes por conta.
4. Um mutation ID tem um único hash e resultado por conta.
5. Restore cria nova revisão; não reescreve história.
6. Snapshot inválido nunca substitui um snapshot válido.
7. Nenhum passo associa dados por email.
8. Falha parcial não marca ledger como `verified`.

## Rollback

- adquirir fence durável e impedir novas escritas durante verificação e troca; desligar leitura/escrita v2 por feature flag sem habilitar leitura legada automaticamente;
- voltar ao adapter legado apenas se não houve mutação exclusiva v2 ou se a sombra foi comprovadamente consistente para current, history e todos os receipts; excluir apenas campos de ownership e metadados de protocolo expressamente definidos no manifesto, preservando hashes originais;
- preservar tabelas v2 para diagnóstico, sem apagá-las durante incidente;
- se houve mutação exclusiva v2, exportar e reconciliar antes de voltar; não escolher “última escrita” automaticamente;
- registrar responsável, motivo, janela e resultado do rollback.

## Matriz de verificação

| Cenário | Evidência esperada |
| --- | --- |
| Conta sem dados | account/identity criadas; current ausente e revisão zero |
| Conta com current/history/receipts | contagens, revisões e hashes idênticos |
| Dois logins simultâneos | uma account e uma identity |
| Mesmo email, subjects diferentes | duas contas independentes |
| Reexecução | ledger reconhecido; nenhuma duplicação |
| Snapshot legado inválido | migração bloqueada; origem preservada |
| Falha entre cópia e ledger | rollback transacional ou retomada segura |
| 51+ versões puramente legadas | cópia, reexecução, verificação e rollback preservam todas as versões; o próximo save/restore novo aceito aplica retenção de 50, com poda atômica dos dois lados quando shadow habilitada; retries e CAS perdido não podam |
| Retry antigo após poda | 409 MUTATION_RESULT_PRUNED; receipt preservado e nenhum efeito/revisão adicional |
| Login sem confirmação | somente provisionamento permitido; nenhuma cópia financeira ou atribuição de cache |
| Escrita concorrente durante cópia | fence/CAS impede cópia verificada sobre origem alterada |
| Falha em instrução intermediária/final da sombra | batch atômico reverte ambos os lados e geração; resposta perdida após commit usa receipt sem repetir efeito |
| Troca A para B | cache/pendência de A não aparece nem grava em B |
| Rollback | leitura legada retorna exatamente o estado anterior ao corte |

## Observabilidade

Métricas agregadas: tentativas, sucessos, falhas por código, divergências e duração. Logs contêm migration name, correlation ID, hash técnico, revisão e IDs internos pseudonimizados; nunca snapshot, descrição, saldo, email ou token.

## Gate

[AUTO-DECISION] Confirmação versus primeiro login → provisionar no login, copiar apenas depois da confirmação (razão: FR-027 e AC6 prevalecem sobre a redação anterior de M2). Retry podado → conflito explícito sem efeito (razão: retenção de 50 revisões e compatibilidade com o legado, mantendo receipt durável).


A story deve definir migration name, feature flags, janela de compatibilidade, comandos CLI de preflight/verificação/rollback e ambiente de ensaio. Produção permanece fora do escopo até QA e DevOps aprovarem evidência em staging.
