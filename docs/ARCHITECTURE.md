# Arquitetura — Finanças pessoais

Criado em 11/10/2026; atualizado em 12/10/2026. Responsável: Aria / AIOX Architect. Estado: decisões locais e evolução para nuvem privada; integração bancária real permanece pendente. Evidências de implantação e aceite pertencem às respectivas stories.

## Origem e decisões

Escopo derivado do pedido de Pedro, de [PRODUCT-BRIEF.md](./PRODUCT-BRIEF.md) e da [story FIN-PESSOAL-1](../../../docs/stories/FIN-PESSOAL-1.story.md): uso pessoal, web e celular, controle de gastos, organização de dívidas, início de investimento e registro por conexão bancária. Pedro informou Inter, Banco do Brasil, Nubank e bancos futuros; não tem conta em um provedor. Renda, dívida, prazo, retorno e orçamento do provedor não foram informados. A story criada pelo SM é o contrato de aceitação; este documento define as decisões técnicas, sem substituir seus critérios nem declarar testes concluídos.

| Decisão / componente | Critérios rastreados |
| --- | --- |
| Núcleo monetário, movimentos e visão mensal | AC1–2, AC8 |
| Vínculos de pagamento, amortização e metas | AC3–5 |
| Snapshot, demonstração e backup | AC6 |
| PWA, responsividade e acessibilidade | AC7; [contrato visual](./DESIGN-CONTRACT.md) |
| Provedor, consentimento, origem e idempotência | AC9, ainda dependente de conexão real |
| Testes e evidências locais separadas das externas | AC10 |

[AUTO-DECISION] Como executar a elicitação do template fullstack? → YOLO, com decisões e limites escritos (razão: missão autônoma delegada, contexto suficiente para uma entrega local reversível).

[AUTO-DECISION] Qual implantação inicial? → ambiente local privado (razão: não há credenciais do provedor, consentimento bancário ou ambiente autenticado para celular configurados).

[AUTO-DECISION] Como conciliar a Constitution CLI First com o pedido de app? → domínio e CLI precedem a interface; o pedido explícito de app funcional autoriza operações na UI, compartilhando o mesmo domínio (razão: instrução direta do usuário prevalece sobre a regra interna de dashboards somente observarem). Não alterar a Constitution nem o framework.

Projeto independente dentro de `outputs/financas-pessoais/`. Preservar os demais outputs e alterações preexistentes. Nenhum commit, publicação, movimentação de dinheiro ou contratação de provedor integra esta entrega.

## ADR-001 — PWA com domínio compartilhado

**Decisão:** TypeScript, Vite, HTML semântico e CSS; Node para CLI e servidor local. Dependências exatas e versão de Node devem constar do package e lockfile gerados na implementação, sem assumir que o preset global do PedroHub se aplica a este output.

Um núcleo de funções puras valida entradas, calcula o mês, registra movimentos, acompanha dívidas, simula quitação e agrega metas. CLI e UI usam esse núcleo. Um adaptador de persistência grava dados locais; um adaptador separado lê bancos pelo servidor. Erros do provedor não contaminam o cálculo financeiro.

**Alternativas:** Next.js/React alinharia o output ao preset do framework, mas adicionaria convenções e dependências desnecessárias para a primeira experiência pessoal. React Native entregaria apps de loja, com dois ambientes de execução e processo de distribuição. A PWA permite uma experiência responsiva única e deixa evolução nativa para quando houver necessidade observada.

**Trade-off:** PWA não equivale a app publicado nas lojas; instalação, permissões e comportamento variam por navegador. O celular não alcança o loopback do computador. A primeira entrega permite revisão local; uso bancário cotidiano em vários dispositivos depende de implantação privada com autenticação e HTTPS.

```mermaid
flowchart LR
    CLI[CLI local] --> D[Domínio TypeScript]
    UI[Web / PWA responsiva] --> D
    D --> B[Persistência do navegador ou arquivo CLI]
    UI --> API[API Node em loopback]
    API --> P[API Pluggy]
    API --> S[Estado privado do provedor]
    UI --> W[Widget oficial Pluggy]
    W --> BANK[Consentimento e autenticação bancária]
```

Não há banco cloud, CDN, serviço de IA ou analytics externo. O escopo não requer microserviços, filas ou Kubernetes. Evolução para vários usuários exige outro modelo de identidade e armazenamento; não basta expor este servidor.

## ADR-002 — Dados pessoais e demonstração isolados

**Decisão:** snapshot local versionado, validado antes de gravar/restaurar; persistência do navegador para UI e arquivo explícito para CLI. LocalStorage é suficiente para o primeiro volume pessoal; IndexedDB permanece alternativa caso o volume observado exija escrita assíncrona. Uma importação de backup pode transferir o snapshot, mas não cria sincronização entre os dois adaptadores.

Entidades conceituais: perfil de planejamento; movimento com data, valor, natureza, categoria e origem; dívida com saldo, taxa fornecida, vencimento e pagamento registrado; meta com alvo e contribuições; referência bancária com item, conta e última consulta. IDs e referências são necessários para alterações e deduplicação. Não armazenar senha bancária, CPF desnecessário ou payload bruto de identidade.

Valores do domínio em centavos inteiros; validar finitude e intervalo seguro. Datas civis de movimentos no formato `YYYY-MM-DD`, sem converter automaticamente para outro dia por fuso. Timestamps de consulta preservam UTC e são exibidos na localidade do usuário. Apenas BRL entra nos totais em reais; moeda não suportada deve ser rejeitada ou sinalizada, sem conversão inventada.

Backup JSON validado por estrutura e versão, IDs únicos, referências, enumerações, datas e limites numéricos. Validar tamanho antes do parse. Restaurar somente depois de validar o documento inteiro; manter dados anteriores se qualquer passo falhar. Versão desconhecida não é migrada por adivinhação. Documentar a migração quando houver nova versão.

Demonstração é ativada explicitamente e fica em memória ou namespace separado; dados fictícios nunca representam patrimônio pessoal. Sair da demonstração recupera os dados pessoais anteriores. Importações bancárias destinam-se ao estado pessoal.

**Trade-off e segurança:** armazenamento de navegador e backup desta primeira versão não são um cofre cifrado. Quem acessa o perfil do navegador ou o arquivo exportado pode acessar os dados. Limpeza do navegador, quota ou perda do dispositivo podem apagar o histórico. Backup reduz risco de perda, mas exportação simples não oferece sigilo. Não adicionar tokens a backups. Criptografia com recuperação de chave é evolução separada, sem alegar que foi implementada.

## ADR-003 — Conexão bancária pelo servidor e widget oficial

**Decisão:** adapter Pluggy com origem externa fixa `https://api.pluggy.ai`; credenciais `PLUGGY_CLIENT_ID` e `PLUGGY_CLIENT_SECRET` somente no processo servidor. Emitir Connect Token por tentativa e mantê-lo apenas em memória do cliente. A API Key permanece no servidor, com cache até expiração. A documentação diferencia API Key com validade de duas horas de Connect Token com validade de trinta minutos e escopo restrito. [Autenticação oficial](https://v2.docs.pluggy.ai/en/reference/authentication).

O frontend recebe configuração pública mínima e token limitado; nenhuma variável `VITE_*` contém segredo. Vite incorpora essas variáveis ao bundle, portanto prefixá-las com `VITE_` exporia a credencial. [Vite: variáveis de ambiente](https://vite.dev/guide/env-and-mode).

Fluxo: consultar status → solicitar token no servidor → abrir `pluggy-connect-sdk` → consentir/autenticar no widget/banco → receber `onSuccess({ item })` → solicitar importação ao servidor → verificar vínculo do item ao identificador pessoal do servidor → recuperar contas e transações → validar snapshot completo → importar → registrar fonte e instante.

O identificador `clientUserId` é gerado e persistido pelo servidor, nunca escolhido pelo browser para obter acesso a outro item. `clientUserId` e `avoidDuplicates` ficam dentro de `options` no POST do token. Atualização de item exige vínculo existente verificado antes de emitir token específico. O widget oferece suporte a MFA; a aplicação não cria formulários para coletar senhas bancárias. [Widget oficial](https://v2.docs.pluggy.ai/en/docs/connect-widget/introduction).

Descobrir conectores Open Finance por `GET /connectors` e passar seus IDs ao widget. Não prometer cobertura de um banco desconhecido. Usar apenas produtos de leitura necessários, em letras maiúsculas. `includeSandbox` é opção do widget, não do POST do token; sandbox jamais aparece como conta pessoal conectada. [Configuração do widget](https://v2.docs.pluggy.ai/en/docs/connect-widget/environments).

| Chamada externa | Finalidade |
| --- | --- |
| `POST /auth` | Credencial de API, exclusivamente servidor |
| `POST /connect_token` | Token limitado para o widget |
| `GET /connectors` | Descobrir bancos/conectores compatíveis |
| `GET /items/{id}` | Verificar vínculo e estado da conexão |
| `GET /accounts?itemId=…` | Recuperar contas do item autorizado |
| `GET /v2/transactions?accountId=…` | Recuperar movimentos com paginação por cursor |

**Compatibilidade:** a API antiga `GET /transactions` está documentada como obsoleta e com remoção em 31/12/2026. Adotar `/v2/transactions` desde esta entrega. [Aviso de descontinuação](https://v2.docs.pluggy.ai/en/reference/transaction/transactions-list).

`next` é a query completa da próxima página e `null` encerra a leitura. Concatenar somente ao caminho fixo após validação; nunca seguir uma URL externa arbitrária. Se construir a query manualmente, extrair apenas o valor decodificado de `after`; não passar `next` inteiro como cursor. Validar `accountId` em todas as páginas, limitar páginas e volume, detectar cursor repetido e tratar timeout. [Transações por cursor](https://v2.docs.pluggy.ai/en/reference/transaction/transactions-list-by-cursor).

Importação deve ser idempotente por IDs do provedor; não usar descrição/valor/data como identidade única. Registros corrigidos atualizam a mesma transação; falha de paginação preserva o último histórico íntegro e informa incompletude. Sem webhooks locais, exclusões/correções fora da janela importada precisam de reconciliação futura. Transferências internas e pagamento de cartão não podem ser classificados automaticamente como novo gasto sem revisão, pois podem contar duas vezes o mesmo dinheiro. O MVP deve mostrar origem e permitir revisão da classificação.

**Trade-off:** agregador reduz complexidade de conexões com bancos, mas introduz custo, dependência contratual, cobertura e disponibilidade. Nenhuma assinatura, preço ou credencial foi validado neste trabalho. Escolha definitiva do provedor e conexão ao banco real permanecem pendentes.

## ADR-004 — API privada, falhas e estado honesto

**Decisão:** servidor ligado exclusivamente a loopback. UI servida na mesma origem; API não aceita CORS curinga. Requisições de mutação exigem Origin exata, Content-Type JSON, header específico contra CSRF e validação de Host; requisições de outra origem, Origin nula e host não autorizado são recusadas. CLI usa interface própria de domínio e não contorna a proteção do browser. Não usar token de provedor como autenticação da aplicação.

API mínima: GET de status, POST para Connect Token e POST para sincronização. Os nomes finais das rotas e contratos devem acompanhar a implementação. Sem credenciais, status retorna configuração ausente e rotas bancárias falham antes de contatar o provedor. Erros externos não retornam stack, secrets ou resposta bancária bruta. Status conectado exige item confirmado e importação válida; abrir widget ou obter token não é confirmação.

Limitar frequência de emissão/sincronização, corpo das requests e tempo de chamadas externas. Não repetir automaticamente o fluxo de consentimento. Retry de leitura é limitado; tratar 429/indisponibilidade como erro recuperável. Persistir vínculo pessoal do provedor em arquivo privado, fora de dist e Git, com permissões restritas. Sua perda não autoriza adotar arbitrariamente items de outra identidade: documentar recuperação verificada ou reconexão.

Renderizar texto externo como texto ou HTML escapado; nenhuma descrição bancária ou nome fornecido pelo usuário é código. HTTPS obrigatório para operação remota; localhost é exceção de desenvolvimento para Service Workers. Cache da PWA contém somente shell/assets, excluindo `/api`, Connect Token e respostas financeiras. [Service Workers: contextos seguros](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API/Using_Service_Workers).

**Risco residual:** proteções de origem mitigam ataques de sites ao serviço local, mas não autenticam pessoas com acesso ao mesmo computador. Sem login e autorização persistente, o servidor não pode ser exposto em `0.0.0.0`, túnel público ou hospedagem pública para dados reais. Operação no celular exige backend privado autenticado, TLS, política de retenção, revogação e teste real no dispositivo.

## Domínio, UX e observabilidade

Resumo mensal mostra receitas, despesas, resultado e categoria a partir dos movimentos efetivamente disponíveis; saldo calculado do mês não equivale ao saldo bancário instantâneo. Mostrar período, origem e última consulta, inclusive quando offline ou desatualizada.

Plano de dívida explicita taxa informada, saldo, orçamento mensal e hipóteses simplificadas. Taxa desconhecida não vira zero. Pagamento insuficiente para amortizar deve produzir estado impossível/sem previsão, sem loop ilimitado. Registro de pagamento acompanha o planejamento, sem afirmar transferência bancária. O mesmo pagamento não é debitado duas vezes ao cruzar movimento importado e lançamento manual.

Meta de reserva acompanha contribuições reais; simulação futura usa premissas declaradas e não promete retorno nem escolhe ativos automaticamente. Não há execução de investimento, pagamento Pix, boleto, renegociação ou recomendação personalizada de carteira.

UI responsiva organizada por visão mensal, movimentos, dívidas, metas e conexão/configuração. Estado central serializável; serviços de armazenamento e banco separados dos renderizadores. Componentes semânticos, labels visíveis, foco após erros, navegação por teclado, avisos em live region e status que não depende apenas de cor. Campos inválidos preservam entradas para correção.

Observabilidade local: status do provedor, última consulta, volume importado e erro sanitizado. CLI produz resultados estruturados para conferência. Logs técnicos não contêm CPF, transações completas, tokens ou credenciais. Não há coleta externa de telemetria.

## Verificação e evolução

Sequência: story → domínio + CLI verificáveis → adaptadores → UI → testes de integração e revisão → build. A story e a lista de arquivos são atualizadas pela implementação. Executar lint, typecheck, testes e build no output; informar separadamente situação dos gates do repositório geral. Lockfile é a fonte das versões efetivamente usadas.

Testes relevantes: centavos e datas, restauração inválida sem perda, demonstração isolada, cenários de amortização impossível, importação duplicada/corrigida e falha de cursor, segredo ausente, Origin/Host inválidos, item não pertencente ao usuário e segredo ausente do bundle. Testar no browser formulários, teclado, persistência após reload, backup/restore, largura de celular e instalação/offline do shell. Não confundir mocks do provedor com conexão bancária real.

Avaliação do checklist de arquitetura: fronteiras e decisões prontas para implementação local; segurança de servidor público, sincronização entre dispositivos e integração real permanecem abertas. Não há evidência para atestar esses itens como concluídos. PRD geral do PedroHub não é usado como requisito deste produto; brief e story específica dão a rastreabilidade. Templates de componentes e schemas concretos ficam nos arquivos do implementador, sem implementar código neste documento.

Pendências materiais para uso cotidiano: credenciais e plano do provedor; cobertura dos bancos de Pedro; consentimento e teste sandbox/real; ambiente privado HTTPS autenticado acessível ao celular; backup seguro e recuperação do vínculo; reconciliação de transferências/cartões e eventos excluídos; teste em dispositivo real. Não há data ou orçamento de contratação presumidos.

## ADR-007 — Distribuição privada da PWA para iPhone

Data: 12/10/2026. Rastreabilidade: [FIN-PESSOAL-2](../../../docs/stories/FIN-PESSOAL-2.story.md), AC1–7. Pedro autorizou avançar para acesso e instalação no iPhone. Esta etapa amplia a distribuição local descrita acima para publicação privada do frontend estático; o requisito bancário da FIN-PESSOAL-1 continua pendente.

**Decisão:** distribuir a PWA por Sites, com HTTPS e política de acesso privado somente ao proprietário, usando a autenticação da plataforma. Não criar OAuth ou sessões próprias. Login identifica o visitante; a política de acesso do Site deve também restringir o público ao proprietário. Seguir Identity and Secrets do Sites (plugin Sites 1.0.0, `references/identity-and-secrets.md`). O projeto associado é `appgprj_6acd17e23224819180372fdc5c504975`; URL final, publicação e privacidade só são confirmadas pelo retorno da ferramenta e pela verificação posterior, sem presumir endereço ou estado ativo.

O app canônico permanece na raiz de `outputs/financas-pessoais/`. `published-site/` é uma projeção sanitizada do frontend, com Git separado para o processo de publicação. Excluir servidor bancário, estado privado do provedor, credenciais, arquivos pessoais e backups; manter somente fontes/configuração pública e assets necessários à build estática. `.env.hosted` define `VITE_HOSTED_BUILD=1`, flag pública sem segredo. O cliente hospedado bloqueia as chamadas de token e sincronização antes de `fetch`, informa a pendência bancária e não tenta acessar localhost. O servidor original continua exclusivamente em loopback.

**Dados e segurança:** registros continuam no armazenamento local de cada navegador/aparelho; autenticação do Site não cria armazenamento cloud nem sincronização. Backup validado continua sendo transferência explícita. Não presumir compartilhamento de histórico entre Safari e PWA instalada. Proteção de acesso online não cifra o histórico local nem exige novo login para cada abertura de um shell já armazenado offline. Nenhum backend bancário é exposto nesta etapa; D1, upload de histórico e integração bancária remota exigem uma decisão futura com credenciais, consentimento e autorização de dados próprios.

**Trade-off e verificação:** publicar o frontend privado permite acesso HTTPS pelo Safari com menor complexidade, mas mantém registros independentes e banco automático indisponível nessa versão. A instalação ocorre por Compartilhar → Adicionar à Tela de Início; emulação WebKit não comprova instalação física, funcionamento offline ou continuidade do login no iPhone. Validar pacote, build hospedada, assets, política de acesso e URL retornada antes de declarar publicação verificada; registrar confirmação no aparelho separadamente. A autenticação gerenciada acrescenta dependência da plataforma, sem mudar as limitações de backup e persistência do ADR-002.

## ADR-008 — Nuvem privada, sincronização por revisão e recuperação

Data: 12/10/2026. Rastreabilidade: [FIN-PESSOAL-3](../../../docs/stories/FIN-PESSOAL-3.story.md), AC1–10. Pedido autorizado: dados em nuvem privada, sincronização computador/iPhone e recuperação de versões. Esta decisão substitui, para a versão hospedada desta etapa, as restrições anteriores de frontend exclusivamente estático e dados exclusivamente no dispositivo. O backend bancário continua fora da hospedagem e o requisito de conexão real segue pendente.

### Hospedagem e fronteiras

**Decisão:** migrar a raiz canônica de `outputs/financas-pessoais/` para o starter Vinext suportado pelo Sites. Preservar o domínio TypeScript, CLI e interface vanilla `src/main.ts`; `browser.html` é a entrada Vite, cujo bundle vai para `public/assets` e cujo shell literal gerado em `app/` é entregue pelo GET raiz Vinext. A entrada tem nome próprio para evitar que um `index.html` do Vite preceda essa rota. Não reescrever a interface em componentes React. Vinext compila o Worker de rotas API e acesso D1; configurações TypeScript de frontend e Worker são separadas. O projeto `appgprj_6acd17e23224819180372fdc5c504975`, repositório de publicação, URL e política privada do proprietário são preservados; remover somente o modo `static` do manifesto para a migração Worker. Declarar binding D1 `DB` e manter R2 sem uso. `published-site/` passa a projetar as fontes sanitizadas necessárias ao Worker, sem dados reais, backend bancário ou secrets.

Preparar o starter separadamente antes de portar conteúdo; manter os helpers de build, ambiente e identidade da plataforma. Drizzle descreve o armazenamento e gera migrations schema-only, aplicadas localmente para preview e pelo Sites para a base hospedada. Não criar tabelas durante requests nem alterar migrations já aplicadas. Build local não comprova migração remota. Fontes: Storage (plugin Sites 1.0.0, `references/storage.md`), starter Vinext (plugin Sites 1.0.0, `templates/vinext-starter/README.md`) e migração static → Worker (plugin Sites 1.0.0, `references/troubleshooting.md`).

**Trade-off:** Vinext acrescenta dependências e duas etapas de build, mas preserva o frontend e oferece o caminho suportado para identidade, migrations e Worker. D1 é adequado ao snapshot estruturado pessoal; R2 ou tabelas por transação aumentariam a complexidade antes de existir volume observado que as justifique. Nenhum segredo novo é necessário para identidade ou binding D1 gerenciados pelo Sites.

### Identidade e autorização

Toda rota cloud obtém a identidade por `getChatGPTUser()` server-side, a partir dos headers confiáveis injetados pelo dispatch. O `userId` estável dentro deste Site é a chave de proprietário; email é campo de exibição. Body/query nunca escolhem proprietário. Cada consulta, escrita e restauração filtra esse identificador, além da política owner-only do Site. Ausência de identidade retorna 401; visitante sem autorização é recusado pela política privada, e não há fallback para Pedro ou conta compartilhada. Não expor o Worker por caminho que contorne o dispatch nem confiar em headers arbitrários do cliente em produção. Mock de autenticação do starter permanece exclusivo do desenvolvimento loopback.

Token de service access permite alcançar o Site, mas não fornece identidade de visitante: sem identidade, não acessa registros pessoais nem ganha um proprietário presumido. Preservar as rotas de login reservadas ao dispatch; retorno de login usa navegação de nível superior e caminho relativo da mesma origem. Mutações exigem origem exata, JSON e header customizado contra CSRF; rejeitar CORS curinga. Respostas cloud usam `Cache-Control: private, no-store`; service worker não intercepta/cacha API autenticada. Identidade do Sites (plugin Sites 1.0.0, `references/identity-and-secrets.md`).

### Contrato da API

Contratos desta etapa, anteriores à UI; `snapshot` é o `State` v1 canônico produzido por `validateState`. Não adicionar campos desconhecidos ou payload bruto do provedor. `baseRevision` é inteiro seguro não negativo; revisão zero representa ausência de snapshot remoto. `mutationId` é UUID obrigatório, persistido pelo cliente junto à tentativa pendente e reutilizado em retry dessa mesma operação. `expectedUserId` é obrigatório no PUT e restore: compara a conta carregada pelo cliente à identidade autenticada pelo servidor, antes de qualquer mutação. É somente uma precondição, nunca fonte de autenticação ou seleção de proprietário. Troca de conta A → B devolve 409 e preserva os dados de A, sem gravá-los em B. Data de gravação vem do servidor.

| Rota | Entrada | Resultado |
| --- | --- | --- |
| `GET /api/cloud/snapshot` | Identidade server-side | `{ revision: 0, snapshot: null, updatedAt: null, userId }` se vazio; ou `{ revision, snapshot, updatedAt, userId }` |
| `PUT /api/cloud/snapshot` | `{ baseRevision, mutationId, expectedUserId, snapshot }`; `reason` opcional validado | `{ revision, snapshot, updatedAt, userId }` após gravação confirmada |
| `GET /api/cloud/history` | Identidade server-side | `{ history: [{ revision, updatedAt, reason, counts }] }`, até 50, recentes primeiro, sem snapshots completos |
| `POST /api/cloud/restore` | `{ baseRevision, mutationId, expectedUserId, restoreRevision }` | Nova revisão e snapshot validado restaurado, com instante e identidade |

O GET também informa `userId` quando a base estiver vazia para permitir o namespace local correto. Códigos: 400 para envelope/schema inválido; 401 sem identidade; 403 para origem/permissão inválida; 404 para versão não encontrada no histórico próprio; 409 para revisão stale, conta autenticada diferente de `expectedUserId`, reutilização incompatível de `mutationId` ou operação já aceita cujo snapshot saiu do histórico; 413 para limite de tamanho; 503 para binding/base indisponível. Conflito informa a revisão remota atual e preserva a alteração local, sem devolver dados de outra identidade. Nenhuma falha retorna stack, SQL, token ou conteúdo completo em logs.

**Limite:** corpo cloud e snapshot canônico serializado não excedem 1 MiB = 1.048.576 bytes UTF-8; aplicar limite ao stream antes de parse, mesmo sem Content-Length. Validar as mesmas regras de centavos, datas, IDs/vínculos e quantidade do core. O envelope conta no limite total, portanto o espaço útil do snapshot é ligeiramente menor. O limite prudente fica abaixo dos 2.000.000 bytes permitidos para uma string/BLOB/linha D1. [Limites oficiais D1](https://developers.cloudflare.com/d1/platform/limits/). Backup local de até 10 MB permanece local; arquivo maior que o limite cloud deve receber erro e ficar preservado, sem upload parcial ou truncamento.

### Revisões, atomicidade e retenção

Armazenamento implementado em três tabelas: `cloud_current` guarda o snapshot atual por proprietário e revisão crescente; `cloud_history` guarda os snapshots recuperáveis por `(proprietário, revisão)`, com instante e motivo; `cloud_mutations` guarda recibos por `(proprietário, mutationId)` com hash da requisição, revisão aceita e instante, sem snapshot. O UUID e hash distinguem retry igual de reutilização com conteúdo/base diferentes. Os recibos persistem independentemente da poda do histórico, impedindo nova execução de uma operação antiga quando seu snapshot já saiu das últimas 50 versões. Hash não substitui controle de acesso.

Gravar somente se a revisão atual igualar `baseRevision`. CAS, recibo e inserção do histórico da operação vencedora, seguida da retenção, ocorrem em um batch transacional. As statements de recibo/histórico ficam condicionadas à operação que efetivamente venceu; CAS com zero linhas alteradas não lança erro SQL por si só e não autoriza inserir histórico. Não separar leitura da revisão e UPDATE incondicional. Para criação inicial, apenas uma operação com base zero pode criar a revisão 1. Duas requests com a mesma revisão resultam em um sucesso e um conflito; se são retry do mesmo `mutationId` e mesmo conteúdo, ambas reconhecem o mesmo sucesso enquanto o snapshot aceito estiver retido.

Consultar a operação já aceita antes da escrita e novamente após um CAS sem alterações, para lidar com retry concorrente. Repetição compatível retorna a revisão original sem incremento; ID repetido com outro conteúdo é 409. Garantir rollback integral quando uma statement falha. D1 `batch()` oferece execução transacional com rollback em falha; cada `prepare()` contém uma statement parametrizada. [API D1 e batch](https://developers.cloudflare.com/d1/worker-api/d1-database/).

Reter as últimas **50 revisões confirmadas**, incluindo a atual, por proprietário. Pruning exclui somente versões mais antigas da mesma identidade depois de sucesso, sem alterar a revisão crescente nem remover os recibos de `cloud_mutations`. Restaurar lê versão própria válida e grava seu conteúdo como revisão atual + 1, com o mesmo CAS; não reescreve a versão original. História removida não é recuperável por esta API. Retry de operação cujo snapshot foi podado recebe 409 indicando que ela já foi aceita, sem nova gravação; o recibo continua prevenindo duplicação. O histórico não equivale a backup ilimitado ou garantia contra perda do serviço; exportação pessoal continua disponível. Volume máximo dos snapshots históricos é aproximadamente 50 MiB por proprietário, além do snapshot atual, índices e recibos compactos acumulados.

### Cliente, migração e funcionamento offline

O adaptador cloud conserva snapshot local, revisão base, identidade, sinal de alterações pendentes e tentativa em andamento. Tentativas de save e restore são persistidas e retomadas com os mesmos UUIDs após reload/retry, incluindo a precondição de identidade original. Serializar gravações do mesmo cliente; confirmar “sincronizado” somente depois da resposta remota. Abrir, retomar ou atualizar explicitamente faz pull se não houver alterações locais pendentes; sem polling instantâneo ou promessa de tempo real. Mudanças novas enquanto uma gravação está em curso aguardam a revisão confirmada antes de enviar a próxima tentativa.

Estado local deve ser separado por identidade. Registros antigos ainda sem identidade ficam preservados como fonte de migração; nunca os atribuir automaticamente a quem acabou de entrar. Cloud vazia e local não vazio oferecem migração identificada, validada e com cópia recuperável; cloud preenchida e local diferente apresentam conflito com opção de revisão/transferência e backup antes de substituir. JSON inválido no legado ou na tentativa pendente mantém a origem intacta e oferece download para recuperação, sem apagar o arquivo original, enviar conteúdo inválido ou trocar silenciosamente por estado vazio. Nenhum GET que falha produz estado vazio. Não mesclar snapshots divergentes silenciosamente.

Offline mantém dados e alterações pendentes; reconexão confirma identidade e usa revisão base, retornando conflito se outro dispositivo avançou. Não usar “última escrita vence”, atualizar a base para forçar sobrescrita ou iniciar login por fetch. Logout/troca de identidade interrompe os envios e não reaproveita namespace de outra conta. Snapshot remoto invalido é erro recuperável, preservando a cópia local.

Demonstração não consulta nem grava cloud pessoal; sair dela retoma a identidade e os dados anteriores. Importar backup pessoal no modo cloud passa pela mesma validação, CAS e histórico. `connections` existentes podem permanecer como **metadados validados** para compatibilidade do snapshot; não são credenciais ou consentimento e não habilitam banco remoto. Preservá-los evita remover dados de backups silenciosamente. Tokens/segredos seguem proibidos e `HOSTED` continua bloqueando a API bancária, independentemente da sincronização cloud.

### Segurança e evidência de aceite

O armazenamento passa a incluir dados financeiros pessoais no D1, acessíveis à infraestrutura autorizada; a proteção de identidade/TLS não constitui criptografia ponta a ponta. Histórico prolonga a retenção de dados alterados/excluídos por até 50 gravações. Mostrar essa política, manter segredo fora de código/cache/logs e não confundir exclusão de um movimento com apagamento de todas as versões. Autorização cloud não autoriza pagamentos, investimentos ou conexão ao Pluggy.

Testar isolamento por identidade e headers forjados; CAS real concorrente; retry compatível/incompatível e sem duplicação após poda; rollback em falha de histórico; criação com base zero; 51 gravações e pruning; restore com nova revisão e retry após reload; 413 e preservação; migração dos quatro estados local/cloud; troca A → B recusada por `expectedUserId`; recuperação de JSON legado/pendente inválido; demo; offline; service worker sem API; dois contextos independentes Chromium/WebKit. Testes do Worker/D1 local e build precedem alterações UI. Na mesma URL privada, comprovar identity, binding, migration e sync/restore com fixture sintética isolada; limpar somente a fixture, sem alterar histórico real. Se falta identidade no smoke automatizado, não usar bearer como identidade nem inventar aceite. Instalação e sincronização em iPhone físico continuam dependentes de evidência real.

### Dependências e manutenção antes da publicação

Parecer arquitetural em [CLOUD-DEPENDENCIES.md](../qa/CLOUD-DEPENDENCIES.md): audit do lockfile analisado registra 0 critical, 6 high e 7 moderate, propagados de três advisories raiz. Recomendação de prosseguir na publicação privada com limites: APIs apenas de snapshots JSON, sem entradas para globbing/build, OG/Satori ou ZIP; ferramentas de desenvolvimento não são o serviço publicado. A ausência desses caminhos no bundle final e os gates devem ser verificados pelo executor. Isso não equivale a audit limpo ou ausência de risco. Não aplicar os downgrades automáticos de Vinext/Drizzle indicados pelo audit sem prova de compatibilidade; atualizar dependências compatíveis e reavaliar o alcance quando o lockfile, o público ou as entradas mudarem. Conexão bancária continua pendente.

## ADR-009 — Leitura bancária pessoal com Meu Pluggy no Worker

Data: 13/10/2026. Origem: pedido de conectar os bancos ao Fôlego privado já publicado. Decisão arquitetural para implementação; não há credencial, consentimento, item ou conexão real verificados nesta análise. Esta etapa substitui o bloqueio absoluto da API bancária hospedada apenas quando a configuração pessoal abaixo estiver válida; preserva o Node local, a identidade Sites e os contratos cloud do ADR-008.

### Pesquisa verificada e escolha

Para um aplicativo que somente o titular usa, a documentação oficial orienta **Meu Pluggy + conector MeuPluggy**, gratuitamente, até cinco conexões, sem due diligence ou expiração com o trial. O titular conecta e autoriza cada banco no Meu Pluggy; usa a mesma conta no Dashboard e escolhe MeuPluggy na Demo da sua aplicação. Cada banco passa a ter um item espelhado. Esses itens acompanham atualização a cada 24 horas, não aceitam atualização manual e não permitem descobrir a lista por `GET /v2/items`; conservar os IDs obtidos no Dashboard. [Guia oficial de uso pessoal](https://docs.pluggy.ai/en/docs/guides/meu-pluggy-personal-use).

O guia de API do Meu Pluggy cita mais de 50 instituições, incluindo **Nubank, Banco do Brasil e Inter**, os bancos informados por Pedro. Isso confirma cobertura anunciada, não disponibilidade de cada conta/modalidade nem consentimento ativo. Cadastro, autorização e ligação ao Dashboard precisam ser feitos pelo titular nos portais oficiais. [Meu Pluggy: acesso via API](https://meu.pluggy.ai/api-guide).

A página comercial identifica MeuPluggy como **conector 200**, limitado a cinco conexões ativas por titular, sem SLA/contrato comercial. O caminho empresarial de Dados anuncia mínimo a partir de R$ 2.500/mês; não é a escolha para este uso pessoal. Não há compra ou adesão a plano comercial autorizada nesta decisão. Uma futura mudança de produto exige novo onboarding e não pode presumir portabilidade dos itens do modo pessoal. [Planos e diferenças oficiais](https://www.pluggy.ai/precos). Acesso gratuito aos dados não inclui os produtos pagos de enriquecimento/categorização; usar categoria revisável `Importado` e não depender deles. [Contato e plano gratuito](https://docs.pluggy.ai/en/docs/get-started/contact).

**Decisão:** implementar somente leitura dos itens pessoais já autorizados, com instruções e links Meu Pluggy/Dashboard dentro da área Bancos. O Fôlego não cria credenciais bancárias nem substitui a autorização externa. Não emitir token para os conectores empresariais dos bancos nesta etapa. O onboarding embutido pelo widget MeuPluggy pode ser investigado depois, mas o callback com múltiplos itens espelhados não foi validado; o caminho documentado de copiar IDs da Demo é o menor caminho verificável.

**Trade-off:** o fluxo pessoal exige cadastro externo e configuração inicial dos IDs, em troca de evitar contratação empresarial. A atualização é diária e depende do provedor; o botão do Fôlego consulta o último espelho disponível, sem forçar atualização no banco. Não há limite numérico de requisições gratuitas confirmado nesta pesquisa; tratar 429 e indisponibilidade com erro recuperável, sem inventar quota ou garantia de frequência.

### Worker, configuração e autorização

Novo adapter `server/personal-bank.ts`, compatível com Worker: HTTP/fetch, sem `node:fs`, owner-file ou SDK que dependa do processo Node. Preservar `server/bank.ts` local e seus testes; não remover sua checagem de ownership para adaptar o modo pessoal. O adapter hospedado acessa somente a origem fixa `https://api.pluggy.ai` e recusa redirects, URLs arbitrárias e resposta/paginação fora de escopo. Não criar novo schema D1.

Configuração privada obrigatória:

- `PLUGGY_CLIENT_ID` e `PLUGGY_CLIENT_SECRET`: credenciais da aplicação correta do Dashboard, somente runtime secrets do servidor Sites.
- `PLUGGY_PERSONAL_ITEM_IDS`: CSV de no máximo cinco UUIDs únicos, copiados pelo titular dos itens pessoais espelhados na mesma aplicação; validar todos antes de habilitar leitura.
- `PLUGGY_OWNER_USER_ID`: identidade Sites exata do proprietário autorizado; obrigatória, sem fallback para usuário atual, Pedro fixo ou UUID do arquivo local.

Provisionar por mecanismo privado do titular/arquivo ignorado e native runtime secrets do Sites; nunca pedir segredo no chat, criar formulário de segredo no browser ou colocar valores em source, bundle, manifesto, cache, logs ou backup. Não gerar/rotacionar credencial para apenas verificar status. ID de item é metadado privado, não senha, e não prova consentimento sozinho.

Em toda rota bancária: autenticação real server-side → comparar identidade exata a `PLUGGY_OWNER_USER_ID` → validar configuração/allowlist → só então consultar o provedor. Identidade ausente retorna 401; usuário diferente retorna 403 sem enumerar os IDs. A lista é provisionada privadamente, não escolhida/adotada livremente pelo browser. Item recebido no body só pode pertencer à allowlist; credenciais com acesso a um item não bastam para autorizar um visitante do Site.

No provedor, conferir `item.id` exato e metadados de conector brasileiro, não sandbox. O modo MeuPluggy permite conector Direct; **não exigir `isOpenFinance === true` nem `connector.id === 200` em cada item espelhado**, pois o formato/conector retornado dos bancos espelhados ainda precisa ser verificado com dados reais. O vínculo explícito proprietário + allowlist privada substitui, neste modo, a expectativa de `clientUserId` gerado pelo Node local; itens criados pela Demo podem não possuir esse valor. Não aceitar item arbitrário porque `clientUserId` está nulo. Metadado ausente/inconsistente, falta de permissão ou conexão incompleta impedem importação e preservam o histórico.

### Consulta, importação e revogação

Reutilizar `/api/bank/status` (GET autenticado, sem chamada externa) para estado configurado/pendências e IDs permitidos somente ao proprietário. `/api/bank/sync` (POST autenticado) recebe `itemId` da allowlist, verifica o item e lê contas/movimentos. Não devolver secrets ou API Key; nenhuma configuração parcial é estado conectado. Cada consulta obtém uma API Key no servidor e a usa somente durante essa operação, sem persistir no D1 ou devolvê-la ao cliente. O cache do adapter Node anterior não foi transferido ao Worker.

Ler apenas contas `BANK` em `BRL` e movimentos `POSTED`. Contas/cartões/moedas fora do escopo são sinalizados como ignorados; não somar compra do cartão e pagamento da fatura automaticamente. Datas, centavos, tipos e identificadores recebem as regras existentes; reimportação por ID do provedor é idempotente, com revisão de transferências/classificação. Manter `/v2/transactions` com cursor validado, limites de página/volume/tempo e importação integral: o exemplo do guia pessoal ainda usa `/transactions`, que a referência já marca como obsoleto. Compatibilidade das chamadas de leitura do plano pessoal precisa de teste real; recusa do provedor não autoriza downgrade silencioso de escopo. [Transações por cursor](https://docs.pluggy.ai/en/reference/transaction/transactions-list-by-cursor).

Retorno de leitura entra pela ação `bank-sync` existente e depois pelo salvamento cloud com CAS, `expectedUserId` e `mutationId`. Conflito ou falha cloud mantém dados locais pendentes e versão remota, sem sobrescrita. Registro `lastSyncedAt` continua significando instante da consulta/importação do app; não afirmar que o banco foi atualizado nesse instante. Quando disponível e validado, mostrar também atualização do espelho do provedor; sem esse dado, informar frequência diária e idade desconhecida.

No modo hospedado, “desconectar” remove somente o vínculo no app e segue o CAS existente; não executar `DELETE /items` no provedor. Revogação do compartilhamento ocorre no Meu Pluggy/banco pelo titular, com instruções claras. Remover o vínculo local não apaga transações históricas nem revoga consentimento externo; uma allowlist ainda configurada pode voltar a consultar até que o titular revogue ou a configuração seja removida. Nenhum webhook, agendamento externo ou refresh bancário forçado é necessário para este primeiro caminho.

### Evidência necessária

Antes de afirmar banco conectado: configuração válida, titular autenticado, IDs autorizados, consentimento/espelho confirmado e importação real bem-sucedida. Testes de fixture/CLI verificam adapter sem UI, limites, ownership e idempotência, mas não provam acesso real. Verificar também ausência de configuração, outro usuário, item fora da lista, sandbox, país errado, cursor trocado/repetido, timeout, estado incompleto e falha cloud/CAS sem perda. Manter tokens, saldos e descrições fora de evidências públicas. A implementação pode avançar; credenciais, consentimento e validação reais permanecem pendentes do titular e do ambiente.

Histórico: v1.0 — decisões iniciais locais, 11/10/2026; v1.1 — ADR-007, PWA privada para iPhone, 12/10/2026; v1.2 — ADR-008, nuvem privada e recuperação por revisão, 12/10/2026; v1.3 — ADR-009, leitura bancária pessoal com Meu Pluggy, 13/10/2026; v1.4 — ADR-010, preparação SaaS B2C, 15/10/2026.

**Limites efetivos do leitor pessoal:** 4 KiB de corpo de requisição, 1 MiB por página e por resposta normalizada, 8 MiB totais de respostas externas, 40 páginas totais, 50 contas e 5.000 movimentos. Prazo global de 45 segundos e até 15 segundos por fetch. Campos inválidos em um movimento BRL efetivado recusam o lote; moedas fora do escopo e movimentos pendentes são contados como excluídos. O snapshot completo continua limitado a 1 MiB pela API cloud; não truncar a importação para fazê-la caber.

## ADR-010 — Preparação para SaaS B2C

Data: 15/10/2026. Origem: decisão de preparar o Fôlego para pessoas físicas, cada uma com conta e dados isolados.

**Decisão:** preservar o Site privado como piloto e evoluir por um monólito modular. Introduzir uma conta interna por `account_id`, desacoplar identidades externas, aplicar o escopo da conta em todas as operações, adicionar módulos de privacidade e entitlements e mover a leitura bancária para uma integração comercial multiusuário com processamento assíncrono de webhooks. A arquitetura detalhada, fases, segurança, migração e pacotes candidatos para stories estão em [SAAS-ARCHITECTURE.md](./SAAS-ARCHITECTURE.md).

**Alternativas rejeitadas nesta fase:** tornar o Site privado atual público; usar email como chave de autorização; manter o allowlist bancário de um único proprietário; ou dividir prematuramente o produto em microserviços. Esses caminhos ampliam risco de acesso indevido, criam acoplamento ou custo operacional sem requisito de escala comprovado.

**Gate:** SAAS-01 deve ser criada por @sm ou @po antes de qualquer implementação. Dados do piloto não são migrados, mesclados ou vinculados por inferência.
