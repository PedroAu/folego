# SAAS-03 — arquitetura de privacidade e ciclo de dados

> Data: 15/10/2026  
> Estado: contrato técnico proposto; exige story e revisão humana de Privacy/Legal/Security/Product  
> Limite: não aprova base legal, prazo, texto, controlador, operador, transferência, publicação ou tratamento de dados reais

## 1. Objetivo

SAAS-03 torna exportação, correção, exclusão, retenção e atendimento de solicitações capacidades verificáveis por `account_id`. O módulo coordena repositórios, cache local, objetos temporários, integrações, logs e backups sem permitir acesso entre contas ou declarar concluída uma operação parcial. *(FR-005, FR-035–FR-039, FR-054, NFR-006, NFR-026–NFR-029)*

Os contratos jurídicos e de UX permanecem em documentos próprios e não são alterados aqui:

- [DATA-INVENTORY-RETENTION.md](./DATA-INVENTORY-RETENTION.md) — inventário e retenções pendentes;
- [LGPD-PRIVACY-OPERATIONS.md](./LGPD-PRIVACY-OPERATIONS.md) — playbook operacional e direitos;
- [BETA-PRIVACY-NOTICE-DRAFT.md](./BETA-PRIVACY-NOTICE-DRAFT.md) — aviso em rascunho;
- [BETA-TERMS-DRAFT.md](./BETA-TERMS-DRAFT.md) — termos em rascunho;
- [SAAS-UX-SPEC.md](./SAAS-UX-SPEC.md) e [BETA-USER-JOURNEYS.md](./BETA-USER-JOURNEYS.md) — estados e jornadas.

Esses arquivos exigem revisão humana. Arquitetura implementa decisões aprovadas; não determina sozinha base legal, prazo ou redação.

## 2. Decisões arquiteturais e limites

- `[AUTO-DECISION] Definir prazos numéricos de retenção? → Não` (razão: inventário e documentos legais os mantêm pendentes de obrigação, risco, contrato e revisão humana).
- `[AUTO-DECISION] Exclusão física imediata de tudo? → Orquestração por categoria e estado` (razão: backups, auditoria, disputa e conservação aprovada podem ter ciclos distintos; a pessoa deve receber status honesto).
- `[AUTO-DECISION] Tornar exclusão reversível? → deletion_pending até o commit definido; depois, restauração comum não reativa a conta` (razão: reduz acidente sem prometer janela ainda não aprovada).
- `[AUTO-DECISION] Usar tombstone? → Mínimo, pseudonimizado e somente após decisão jurídica/segurança` (razão: evita recriação/restauração indevida, mas também é dado e precisa de finalidade e retenção).
- `[AUTO-DECISION] Gerar exportação síncrona no request? → Só se pequena e medida; arquitetura padrão usa job` (razão: NFR-013 e potencial de múltiplos stores).

## 3. Rastreabilidade

| Requisito | Resposta |
| --- | --- |
| FR-005 | toda solicitação e artefato escopados pelo `account_id` autenticado |
| FR-035 | exportação completa conforme contrato/inventário aprovado |
| FR-036 | exclusão acompanhável por máquina de estados |
| FR-037 | inventário/finalidade/base/retenção como configuração documental aprovada |
| FR-038 | trilha administrativa e de segurança sanitizada |
| FR-039 | categoria e razão aprovadas quando dado permanece restrito |
| FR-054 | CLI de exportação/exclusão e auditoria sanitizada |
| NFR-001–NFR-008 | isolamento, sessão, reauth, borda e logs |
| NFR-011–NFR-013 | backup/restore, jobs e falha inspecionável |
| NFR-021–NFR-025 | gates, ambientes, telemetria e runbooks |
| NFR-026–NFR-029 | minimização, auditabilidade, papéis e atualização de consentimentos |
| CON-001–CON-004 | preservar piloto; sem associação/merge indevido |
| CON-005–CON-007, CON-015–CON-018 | fornecedores futuros não herdam aprovação de privacidade |

## 4. Componentes e fronteiras

```mermaid
flowchart LR
    P[PWA: Central de privacidade] --> API[Privacy API]
    CLI[CLI auditada] --> ORCH[Privacy Orchestrator]
    API --> AUTH[Recent Auth Policy]
    AUTH --> ORCH
    ORCH --> REG[Data Source Registry]
    ORCH --> JOBS[Jobs duráveis]
    JOBS --> DB[(Dados por account_id)]
    JOBS --> OBJ[(Exportações/objetos)]
    JOBS --> EXT[Adapters de operadores]
    JOBS --> BKP[Deletion/Tombstone Registry]
    ORCH --> AUD[Audit sanitizado]
```

| Componente | Responsabilidade |
| --- | --- |
| Data Source Registry | lista versionada de stores, categorias, owner path, export/correct/delete adapter |
| Privacy Request Service | cria, autoriza, acompanha e conclui solicitações |
| Export Builder | produz pacote e manifest de integridade sem misturar contas |
| Correction Coordinator | encaminha edição direta ou fluxo assistido e propaga quando aplicável |
| Deletion Orchestrator | congela mutações, revoga acesso, encerra integrações e executa passos |
| Retention Policy Registry | aplica decisão humana versionada por categoria; sem defaults silenciosos |
| Backup Exclusion/Tombstone | impede reativação em restore comum e dispara purge quando janela expira |
| Operator Adapter | solicita correção/exclusão/revogação a terceiro conforme contrato |
| Audit/Evidence | registra eventos mínimos, hashes/manifests e resultados por etapa |

O registry deve bloquear release se uma nova tabela, cache, objeto, fila ou fornecedor com dado pessoal não declarar comportamento de exportação, correção, exclusão e retenção. *(NFR-029)*

## 5. Modelo conceitual

| Entidade | Campos essenciais | Observação |
| --- | --- | --- |
| `privacy_requests` | ID, account, tipo, estado, escopo, requester, datas, versão de policy | sem conteúdo financeiro bruto |
| `privacy_request_steps` | source, ação, estado, tentativas, erro sanitizado, prova técnica | uma linha por fonte/adaptador |
| `privacy_exports` | objeto privado, hash, tamanho, formato, expiração, downloads | owner + URL curta/one-time |
| `retention_policies` | categoria, evento inicial, regra aprovada, versão, vigência | publicação/config depende de aprovação humana |
| `deletion_tombstones` | referência pseudonimizada mínima, status, restore block, expiração aprovada | não reter email/snapshot por conveniência |
| `operator_actions` | fornecedor, request externo, estado, retry, resultado | IDs externos protegidos |
| `privacy_audit_events` | ação, ator, alvo interno, resultado, correlation ID, policy version | append-only lógico; retenção aprovada |

Schema físico, constraints e índices dependem de Data Engineer. A chave de conta é resolvida pela sessão; body/path não selecionam owner.

## 6. Estados

### 6.1 Solicitação geral

`received → identity_pending → accepted → processing → action_required | completed | partially_completed | rejected`

`rejected` exige motivo aprovado e resposta humana quando aplicável. `partially_completed` não pode ser mostrado como concluído. Reprocessamento preserva o request ID e não duplica exportações, exclusões ou chamadas a operadores.

### 6.2 Encerramento/exclusão

`requested → recent_auth_required → impact_review → deletion_pending → access_revoked → sources_processing → backup_restriction → completed | partially_completed | failed_safe`

`failed_safe` mantém acesso revogado ou restrito conforme risco e oferece investigação; nunca reabre conta automaticamente. O ponto de não retorno, eventual janela de desistência e categorias conservadas dependem de decisão humana aprovada.

## 7. API proposta

Todas as rotas são `private, no-store`, usam correlation ID, CSRF/origin/schema/size e resolvem a conta no servidor. Com a conta ativa, usam o `AccountContext` de SAAS-02. Após a revogação das sessões durante a exclusão, o desenho exige nova verificação da identidade e uma autorização restrita à própria solicitação. Ela permite consultar andamento e solicitar ou baixar a exportação aprovada após autenticação recente, quando aplicável. O resolver deve validar o vínculo da identidade com a conta em exclusão e o escopo da solicitação. Essa autorização não produz uma sessão normal nem acesso financeiro. Exportação e exclusão exigem autenticação recente conforme contrato SAAS-02 e threat model.

| Método/rota | Resultado |
| --- | --- |
| `GET /api/v1/privacy/summary` | categorias, policies aprovadas, operadores efetivos e canal, sem placeholders publicados |
| `POST /api/v1/privacy/exports` | cria solicitação idempotente |
| `GET /api/v1/privacy/exports/{id}` | estado da própria conta |
| `POST /api/v1/privacy/exports/{id}/download` | grant curto/one-time após reauth quando exigida |
| `DELETE /api/v1/privacy/exports/{id}` | revoga objeto temporário |
| `POST /api/v1/privacy/corrections` | registra pedido assistido quando edição direta não basta |
| `GET /api/v1/privacy/requests` | lista solicitações próprias |
| `GET /api/v1/privacy/requests/{id}` | etapas e resultado compreensíveis |
| `POST /api/v1/privacy/deletion` | inicia impact review, sem excluir no primeiro clique |
| `POST /api/v1/privacy/deletion/{id}/confirm` | confirma após reauth e resumo dos efeitos |
| `POST /api/v1/privacy/deletion/{id}/cancel` | somente se policy/estado ainda permitir |

Paths são proposta para story. `404` evita enumeração; `409` cobre estado incompatível/idempotência; `423` só deve ser usado se o contrato HTTP do projeto o aprovar, caso contrário código de domínio em `409`.

## 8. Exportação

```mermaid
sequenceDiagram
    participant U as Titular
    participant P as Privacy API
    participant J as Export Job
    participant R as Source Registry
    participant O as Object Store
    U->>P: solicitar + mutation ID
    P->>P: sessão/reauth + account scope
    P->>J: request persistido
    J->>R: coletar fontes declaradas
    R-->>J: dados + manifests por source
    J->>J: validar schema, contagens e hash
    J->>O: objeto privado com TTL pendente/aprovado
    J-->>P: ready ou partial/failed
    U->>P: pedir download
    P-->>U: grant curto/one-time
```

O pacote inclui formato e manifest versionados, origem, datas e explicação de campos. Ele não inclui secrets, hashes de senha, tokens, chaves de provider, dados de outras contas ou registros internos cujo fornecimento não tenha base aprovada. O escopo exato deve refletir inventário e decisão jurídica; backup JSON atual não equivale automaticamente à exportação completa de privacidade.

Object storage, formato final, criptografia adicional, TTL e limite de tamanho estão pendentes. Download nunca entra no service worker, CDN pública, logs ou analytics.

## 9. Correção

- dados financeiros editáveis usam o próprio recurso e preservam revisão/origem;
- identidade/contato usa fluxo SAAS-02 e reauth;
- dado importado pode exigir correção local e/ou orientação sobre a fonte externa;
- metadado de billing/Open Finance/WhatsApp é corrigido via adapter quando contrato permitir;
- toda propagação registra source, resultado e pendência sem copiar conteúdo sensível para auditoria;
- correção não reescreve eventos imutáveis; cria novo estado e preserva prova mínima aprovada.

## 10. Exclusão, tombstones e backups

### 10.1 Ordem segura

1. autenticar recentemente e mostrar efeitos separados: conta, assinatura, bancos, WhatsApp, sessões e dados;
2. criar request idempotente e colocar conta em `deletion_pending`;
3. bloquear novas mutações/integrações e revogar sessões;
4. permitir acompanhamento e oferecer exportação conforme UX/policy aprovadas, pela autorização restrita da seção 7; a exportação não é condição para excluir;
5. cancelar/encerrar integrações segundo seus contratos, sem confundir remoção local com revogação externa;
6. excluir ou restringir dados por source/policy e registrar resultado;
7. remover caches, pendências, objetos temporários e jobs;
8. criar bloqueio/tombstone mínimo se aprovado;
9. marcar backups para não reativação e purge na janela aprovada;
10. concluir somente após reconciliação de todas as etapas ou informar parcialidade.

### 10.2 Backups

Backups são imutáveis durante sua janela e não devem ser editados registro a registro se isso quebrar integridade. O controle mínimo é:

- catálogo de contas excluídas/tombstones separado e protegido;
- restore sempre em ambiente isolado e aplica exclusões antes de liberar uso;
- conta tombstoned não volta a `active` por restauração comum;
- backups expiram e são destruídos conforme policy aprovada;
- teste restaura backup contendo conta excluída e prova que ela continua inacessível;
- acesso ao catálogo/restore é RBAC, com motivo e auditoria.

O prazo e a técnica final, inclusive crypto-erasure, dependem da plataforma, RPO/RTO e revisão Legal/Privacy/Security.

## 11. Cache e dispositivos

Logout e troca de conta bloqueiam acesso à sessão e ao cache anterior. Mutações pendentes ficam no namespace da conta que as originou, indisponíveis à conta atual, até confirmação da sincronização ou descarte explícito pela pessoa. O encerramento elimina somente os namespaces da conta encerrada conforme a política aprovada. O produto explica que arquivos exportados e cópias fora do controle da aplicação precisam ser geridos pela pessoa. Service worker não guarda API, sessão ou exportação. Uma falha de limpeza é evento observável e não autoriza marcar exclusão como completa.

## 12. CLI first

Antes da UI, CLI autenticada e auditada deve:

- criar solicitação sintética de exportação/exclusão;
- inspecionar estado e etapas sem conteúdo financeiro;
- executar/reprocessar uma etapa idempotente;
- verificar manifest/contagens/hash de exportação;
- confirmar que tombstone bloqueia restore;
- listar policies versionadas e sources sem imprimir PII;
- gerar relatório de pendências por código e source;
- encerrar request apenas quando invariantes passarem.

CLI de suporte não baixa exportação nem ignora reauth por conveniência. Override administrativo exige RBAC, motivo, segunda aprovação conforme risco e auditoria.

## 13. Segurança e ameaça

- IDOR em request/export/object: owner verificado em cada acesso;
- export URL vazada: token curto/one-time, owner/session binding e `no-store`;
- export injection/zip slip: nomes fixos, serialização segura, sem caminhos fornecidos pelo usuário;
- CSV formula injection se CSV for aprovado: neutralização e aviso;
- request replay: mutation ID + hash + resultado idempotente;
- deletion race: conta `deletion_pending`, lock/version e jobs escopados;
- restore ressuscita conta: tombstone/exclusion registry obrigatório;
- operador não responde: retry limitado, partial state, alerta e intervenção;
- auditoria contém conteúdo: allowlist e scan automatizado;
- suporte abusa acesso: RBAC, purpose binding, aprovação e trilha;
- reauth bypass: policy central server-side, sem flag do cliente.

## 14. Observabilidade

Métricas sem conteúdo: requests por tipo/estado, tempo por source, export size agregado, grants expirados, steps falhos, operator retries, deletion partial, tombstones aplicados, restores bloqueados e backups aguardando purge. Logs: request ID, account pseudonimizada, source, etapa, policy version, resultado, duração e correlation ID.

Alertas: export cross-account bloqueado, objeto público/configuração insegura, partial deletion acima do prazo aprovado, restore com tombstone ausente, source não registrado, falha repetida de operador e logs com campo proibido.

## 15. Testes

- contas A/B: solicitar, listar, baixar, corrigir, cancelar e excluir recurso alheio;
- sessão ausente/revogada e reauth ausente/expirada;
- retry do mesmo request e payload divergente;
- source novo sem adapter/policy bloqueia gate;
- export completa/vazia/grande/falha parcial e manifest divergente;
- grant expirado/replay/URL compartilhada/cache;
- deletion concorrente com mutação, sync bancário, webhook e cobrança;
- falha injetada em cada etapa, reprocessamento sem duplicação;
- cache local/pendência e service worker após logout/encerramento;
- restore de backup anterior à exclusão não reativa conta;
- tombstone expirado somente por policy aprovada;
- operador externo indisponível e resposta parcial honesta;
- logs/telemetria sem email, subject, snapshot, mensagem, token ou conteúdo exportado;
- acessibilidade e clareza da Central de Privacidade conforme UX.

## 16. Gates de saída

- SAAS-01/02 implementadas e verificadas no ambiente aplicável;
- controlador, canal e papéis definidos por humanos responsáveis;
- inventário, finalidade/base e retenção aprovados por categoria;
- aviso/termos e UX revisados, versionados e coerentes com o comportamento;
- object store, backup, observabilidade e operadores avaliados/contratados;
- exportação, correção, exclusão, tombstone e restore exercitados com dados sintéticos;
- suporte, incidente e escalonamento ensaiados;
- testes negativos, auditabilidade e acessibilidade aprovados por QA;
- nenhuma pendência material do inventário apresentada ao usuário como promessa final.

## 17. Decisões humanas pendentes

| Decisão | Responsáveis |
| --- | --- |
| controlador, canal e eventual encarregado | Product + Legal/Privacy |
| base/finalidade por categoria | Legal/Privacy + Product |
| prazos, eventos e exceções de retenção | Legal/Privacy + Security + Operations |
| tombstone e guarda probatória | Legal/Privacy + Security + Architect |
| formato/escopo de exportação e portabilidade | Privacy + Product + Architect |
| janela/reversibilidade da exclusão | Privacy/Legal + Product + UX |
| RPO/RTO e ciclo de backup | Operations + Security + Architect |
| fornecedores, DPA e transferências | Legal/Privacy + Security + Product |
| atendimento e SLA interno | Support + Privacy + Product |

Qualquer mudança de fornecedor, finalidade, dado, policy ou interface que altere o tratamento volta ao registry e à revisão antes de produção. *(NFR-029)*
