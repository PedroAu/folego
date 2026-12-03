# Fôlego — finanças pessoais

Este repositório contém o código do aplicativo, a documentação de produto e os testes. A configuração de hospedagem fornece apenas os nomes dos bindings para desenvolvimento local.

Primeira versão funcional para Pedro, feita com ECC Product Lens e Frontend Design Direction. Uso pessoal confirmado; bancos prioritários informados: Inter, Banco do Brasil, Nubank e outros no futuro. Nome “Fôlego” é provisório.

## Abrir a versão privada

[Fôlego](https://folego-pedro-financas.sunset-scout-5417.chatgpt.site). Entre com a mesma conta ChatGPT no computador e no iPhone. No celular, abra no Safari e adicione à Tela de Início. O acesso continua exclusivo do proprietário.

A versão de nuvem usa o login do Sites e Cloudflare D1, com registros associados à identidade autenticada. A cópia antiga deste navegador é preservada: em Dados e ajustes, use **Importar registros deste aparelho** quando a nuvem ainda estiver vazia. Se os registros estão em outro aparelho, exporte o JSON nele e importe pelo app. A importação mostra uma confirmação antes de substituir registros.

## Desenvolvimento local

Requer Node >=22.18 com TypeScript nativo e Node SQLite (validado em Node 25.8.1). Em um clone independente, instale as dependências do lockfile e aplique o patch local antes dos comandos de build e teste.

```sh
npm ci --ignore-scripts
npm run patch:apply
npm run build
for migration in drizzle/00*.sql; do
  node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB \
    --local --config dist/server/wrangler.json --persist-to .wrangler/state --file "$migration" || break
done
```

Em uma base vazia, aplique as migrations 0000, 0001 e 0002 em ordem. Em uma base já iniciada, execute apenas as migrations pendentes. Depois de confirmar todas, inicie com `npm run dev`. O preview abre em http://127.0.0.1:5173. Visite `/signin-with-chatgpt?return_to=/` para a identidade sintética `local_seedy`; essa simulação é exclusiva do desenvolvimento loopback e não entra no Worker publicado. O D1 local é independente do hospedado.

Para o modo anterior, exclusivamente local e com adaptador bancário loopback: `npm run build:local && npm run start:local`, endereço http://127.0.0.1:4318. Para HMR desse modo, `npm run bank` e `npm run dev:local` (5178, caminho `/browser.html`).

## O que funciona

- Cadastro, edição, exclusão e classificação de movimentos; resumo por mês e categorias, cálculos em centavos.
- Cadastro/edição de dívidas, atualização do saldo, registro de pagamentos e simulação por maiores juros ou menores saldos. Ausência de taxa bloqueia previsão de prazo.
- Metas, saldo inicial opcional, aportes e previsão sem rendimentos.
- Pagamentos e aportes podem usar um movimento já registrado. Um registro manual vinculado pode ser conciliado com sua importação bancária em Movimentos → Classificar, preservando o saldo da dívida/meta.
- Demonstração opcional com dados fictícios em armazenamento separado. Os dados pessoais são preservados ao entrar/sair.
- Nuvem privada, sincronização ao abrir/retomar o app e a cada 30 segundos enquanto visível, além de Sincronizar agora. Gravações são confirmadas pelo servidor.
- Controle de revisão evita sobrescrever alterações simultâneas; tentativas pendentes têm identificador persistido e podem ser repetidas sem duplicação.
- Histórico automático das últimas 50 versões, incluindo a atual. Restaurar cria uma nova revisão. Backup JSON exportável/importável continua disponível.
- Sem conexão, a cópia consultada fica disponível para leitura. Tentativas não confirmadas permanecem separadas; o app avisa que ainda não foram salvas na nuvem.
- PWA responsiva com ícones, manifest e service worker. Não há app publicado em lojas.

O disponível do mês é receitas − despesas − aportes vinculados a metas. Transferências comuns entre contas próprias não alteram esse total. Resultado antes dos aportes também aparece. Esses valores são fluxo dos registros disponíveis e **não** seu saldo bancário. Importações ainda precisam de classificação de transferências próprias.

## Conexão bancária pessoal — ativação do titular pendente

A versão hospedada tem um leitor server-side do **Meu Pluggy**. O provedor oferece acesso pessoal gratuito para até cinco conexões; os bancos são autorizados no Meu Pluggy e espelhados na aplicação do Dashboard pelo conector MeuPluggy. O Fôlego consulta os itens explicitamente autorizados na configuração privada do servidor. Não utiliza a contratação Business para esse fluxo.

Siga [o passo a passo completo](docs/BANKS.md). A configuração utiliza secrets de runtime `PLUGGY_CLIENT_ID`, `PLUGGY_CLIENT_SECRET`, `PLUGGY_PERSONAL_ITEM_IDS` e `PLUGGY_OWNER_USER_ID`. Os quatro valores ficam no servidor. O código da conta autenticada, necessário ao vínculo do proprietário, aparece em Bancos → Como ativar a conexão. Copie `.env.bank.example` para `.env.bank` para preparar os valores localmente; esse arquivo é ignorado pelo Git e não ativa o site sozinho.

Sem configuração, Bancos mostra a pendência e o guia. Depois da ativação, cada item autorizado oferece Buscar movimentos. Só entram contas BANK em BRL e movimentos efetivados. Paginação, filtro de escopo, origem Banco e deduplicação por identificador externo são verificados; classificações e vínculos financeiros existentes são preservados pelo core. A importação utiliza o salvamento na nuvem com CAS e tentativas pendentes já existentes.

O Meu Pluggy atualiza os espelhos diariamente. Buscar movimentos consulta a última versão disponível; não força uma atualização no banco. Não há webhook ou rotina bancária em segundo plano nesta versão. Remover do Fôlego conserva os movimentos e não revoga consentimento: isso deve ser feito no Meu Pluggy/banco e removendo o itemId dos secrets do servidor.

A conexão **real ainda depende** da conta do titular, credenciais da aplicação, itemIds e consentimento. Testes sintéticos não comprovam cobertura da modalidade do usuário nem sucesso com Inter/BB/Nubank. Consulte o relatório `qa/BANKS-REVIEW.md` para o escopo verificado.

O adaptador Node anterior em `server/bank.ts` permanece no modo loopback para compatibilidade; seu vínculo `.data/bank-owner.json` não se aplica ao leitor pessoal hospedado. Não use esse adaptador Business como substituto do fluxo Meu Pluggy deste guia.

## Celular, armazenamento e privacidade

O mesmo endereço privado funciona no computador e no iPhone. Registros confirmados na nuvem aparecem nos dois ao sincronizar. A instalação via Safari está descrita em `docs/IPHONE.md`; o teste em iPhone físico depende do titular.

O D1 guarda a versão atual e as últimas 50 versões por usuário, mais recibos pequenos para impedir duplicação de operações. A UI nunca escolhe o proprietário no servidor: `expectedUserId` apenas confirma que a sessão continua sendo a conta lida anteriormente. Alterações com revisão antiga ou sessão trocada são rejeitadas antes de gravar. Requests de mutação exigem JSON, header próprio e origem compatível.

O navegador mantém uma cópia para leitura offline e tentativas pendentes por identidade. A cópia legada fica intacta até mesmo depois da migração. Esses arquivos locais e backups JSON não têm criptografia própria do aplicativo; proteja a sessão e os arquivos. O histórico está no mesmo D1 e não substitui uma cópia externa para recuperação de uma perda integral do banco. O limite de uma operação de nuvem é 1 MiB; uma importação maior é recusada com a origem preservada.

Demo usa sessionStorage separado e não envia movimentos para a nuvem. O service worker aceita somente os caminhos estáticos exatos do build, sem query, e verifica seus bytes por SHA-256; `/api` e descendentes, sessão, exportação e rotas desconhecidas ficam fora do cache. Não há analytics nem envio dos registros a modelos de IA. A leitura bancária permanece bloqueada enquanto os secrets do provedor e o vínculo do titular não forem configurados.

## Limites financeiros

Saldo de dívida é uma fotografia informada pelo usuário. Pagamentos reduzem esse saldo no controle simples; não calculam amortização contratual, CET, multa ou renegociação. Use Editar dívida para conferir saldo/encargos com o banco. O simulador adiciona juros mensais conhecidos antes dos pagamentos, cobre mínimos primeiro e aplica o restante à prioridade selecionada. São cenários com valores constantes, sem novas dívidas/tarifas, limite de 600 meses e sem promessas.

Metas registram dinheiro destinado, sem rendimento presumido. Aporte vinculado reclassifica uma saída como transferência. Não há execução de pagamentos, aplicações, negociação de dívidas nem recomendação de ativo específico.

## CLI antes da interface

```sh
npm run cli:bank -- smoke
npm run cli:bank -- status
npm run cli:cloud -- smoke
npm run cli -- help
npm run cli -- init /tmp/financas.local.json
npm run cli -- mutate /tmp/financas.local.json '{"type":"transaction-add","transaction":{"id":"t1","description":"Receita","amountCents":100000,"type":"income","date":"2026-10-11","category":"Renda","source":"manual"}}'
npm run cli -- summary /tmp/financas.local.json 2026-10
npm run cli -- validate /tmp/financas.local.json
npm run cli -- simulate /tmp/financas.local.json 50000 avalanche
```

Todas as operações de domínio expostas pela UI têm ações reutilizáveis em `src/core.ts`: transaction-add/edit/delete/category, reconcile, debt-add/update/delete/pay, goal-add/delete/contribute, bank-sync/disconnect. A CLI usa `mutate <arquivo> '<ação JSON>'`. O arquivo só é escrito após validação; criação usa `wx`, preservando arquivo existente. Arquivo da CLI é independente do navegador; use import/export para transferir dados. Valores são centavos inteiros e `date` usa AAAA-MM-DD.

O backend também é operável por CLI HTTP em loopback, com `X-Finance-App: 1` e JSON. `GET /api/bank/status`, `POST /api/bank/connect-token {}`, `POST /api/bank/sync {"itemId":"UUID"}` e `POST /api/bank/disconnect {"itemId":"UUID"}`. Não imprimir tokens em logs compartilhados.

## Validar

Para os fluxos bancários hospedados, mantenha `npm run dev` rodando e execute `npx playwright test --config playwright.bank.config.ts`. As respostas bancárias nesse teste são sintéticas; o salvamento usa somente o D1 local. O smoke anterior à UI é `npm run cli:bank -- smoke`.

```sh
npm run lint
npm run typecheck
npm test
npm run build
npm run test:ui
npm run test:cloud-ui
```

Os testes UI do modo local exigem build:local, servidor em 4318 e Chromium. A suíte cloud usa o preview Vinext em 5173, D1 local com migrations e identidade sintética; executa Chromium e WebKit. A evidência em `qa/` distingue testes locais de conexão real e uso em dispositivo físico. O framework raiz não tem `package.json`; os gates desta entrega são executados no pacote isolado, sem afirmar validação dos demais projetos.

## Documentos e fontes

- `docs/PRODUCT-BRIEF.md`, `docs/DESIGN-CONTRACT.md`, `docs/ARCHITECTURE.md` e `docs/SAAS-ARCHITECTURE.md`.
- Story: `../../docs/stories/FIN-PESSOAL-1.story.md`.
- [Fluxo Pluggy](https://docs.pluggy.ai/en/docs/quickstart), [Widget](https://docs.pluggy.ai/en/docs/connect-widget/environments), [transações com cursor](https://v2.docs.pluggy.ai/en/reference/transaction/transactions-list-by-cursor).
- [Educação financeira do Banco Central](https://www.bcb.gov.br/cidadaniafinanceira/indexcidadaniafinanceira).

## Preparação para SaaS B2C

A documentação canônica da evolução SaaS está organizada em [`docs/DOCUMENTATION-INDEX.md`](docs/DOCUMENTATION-INDEX.md). A direção usa um monólito modular com conta interna neutra, isolamento obrigatório por conta e filas para webhooks e sincronizações. O Site publicado continua sendo o piloto privado; não há cadastro público, cobrança ou integração bancária comercial ativados.

O contrato de produto está no [`docs/PRD-SAAS.md`](docs/PRD-SAAS.md), a arquitetura unificada em [`docs/FULLSTACK-ARCHITECTURE.md`](docs/FULLSTACK-ARCHITECTURE.md), e a experiência web/mobile em [`docs/SAAS-UX-SPEC.md`](docs/SAAS-UX-SPEC.md). As fases SAAS-01 a SAAS-08 têm stories e contratos próprios; somente a [`SAAS-01`](../../docs/stories/SAAS-01.story.md) está aprovada para desenvolvimento local.

A auditoria em [`docs/SAAS-DOCUMENTATION-READINESS.md`](docs/SAAS-DOCUMENTATION-READINESS.md) registra o pacote documental como concluído para planejamento. A beta externa permanece bloqueada pelos campos e decisões humanas do [`docs/OPEN-DECISIONS-REGISTER.md`](docs/OPEN-DECISIONS-REGISTER.md), pela implementação e pelas evidências reais exigidas no [`docs/BETA-LAUNCH-CHECKLIST.md`](docs/BETA-LAUNCH-CHECKLIST.md).

O pacote também inclui privacidade/LGPD, termos e aviso em rascunho, suporte, incidentes, backup/restore, continuidade, SLO/capacidade, segurança operacional e operação da beta. Esses documentos especificam processo e critérios; não substituem revisão jurídica, contratação de fornecedores, definição de metas, exercícios operacionais ou aprovação de lançamento.

A entrada futura de despesas e receitas por texto, áudio, foto ou documento no WhatsApp oficial está desenhada em [`docs/WHATSAPP-INTEGRATION-ARCHITECTURE.md`](docs/WHATSAPP-INTEGRATION-ARCHITECTURE.md) e na [`SAAS-08`](../../docs/stories/SAAS-08.story.md). Nenhuma conta Meta, processador de mídia ou mensagem real foi configurada nesta etapa.

## Implementação de nuvem — FIN-PESSOAL-3

A migração preserva o mesmo project_id e endereço privado. `npm run build` gera o Worker Vinext e os assets da interface Vite, mantendo o plugin `sites()`. O manifest declara `d1: "DB"` e `r2: null`; Sites aplica a migration antes do deploy. O schema não contém seeds ou dados reais.

Contrato, recuperação e limites: `docs/CLOUD.md` e ADR-008 em `docs/ARCHITECTURE.md`. Evidências da revisão: `qa/CLOUD-REVIEW.md`; publicação privada confirmada: `qa/cloud-deployment.json` e `qa/cloud-published-verification.json`. D1 hospedado e leitura autenticada real verificados; escrita/recuperação foram testadas localmente, e nenhum fixture foi inserido na conta pessoal hospedada. Os testes sintéticos não representam uma conexão bancária real nem instalação física.

## Fundação SaaS — implementação local em andamento

O progresso atual está em [qa/IMPLEMENTATION-GOAL-TRACKER.md](qa/IMPLEMENTATION-GOAL-TRACKER.md).
As novas tabelas são aditivas; a migration `0000` permanece preservada. O fluxo
abaixo usa somente SQLite sintético dentro de `.tmp/saas-01-fixtures/` do pacote.
Ele não opera o D1 hospedado nem recebe credenciais bancárias.

```sh
npm run cli:saas -- help
npm run cli:saas -- provision --synthetic --fixture rehearsal.sqlite --identity fixture-a
npm run cli:saas -- inspect --synthetic --fixture rehearsal.sqlite --identity fixture-a
npm run cli:saas -- preflight --synthetic --fixture rehearsal.sqlite --identity fixture-a
```

O preflight cria e abre uma cópia de backup separada, verifica integridade e
equivalência e retorna `accountId` e `manifest.hash`. A cópia exige os valores
reais retornados pelo ensaio:

```sh
npm run cli:saas -- migrate --synthetic --fixture rehearsal.sqlite --identity fixture-a --confirm-account UUID_DO_PREFLIGHT --confirm-manifest HASH_DO_PREFLIGHT
npm run cli:saas -- verify --synthetic --fixture rehearsal.sqlite --identity fixture-a
npm run cli:saas -- rollback --synthetic --fixture rehearsal.sqlite --identity fixture-a --operator operador-local --reason ENSAIO --correlation-id UUID_DO_ENSAIO
```

Os nomes em maiúsculas são marcadores que devem ser substituídos. A CLI emite
JSON sanitizado; códigos de saída: `0` sucesso, `2` argumento inválido, `3`
bloqueio/conflito e `4` indisponibilidade. `--resume` retoma uma transição
interrompida após inspeção, preservando as condições de confirmação.

As flags `FOLEGO_SAAS_V2_READ_ENABLED`, `FOLEGO_SAAS_V2_WRITE_ENABLED` e
`FOLEGO_SAAS_V2_SHADOW_WRITE_ENABLED` têm default `false`; valores inválidos
falham de forma fechada. Escrita exige leitura habilitada. O estado durável da
conta também controla a autoridade: desligar flags não permite consultar uma
cópia antiga divergente. A configuração `FOLEGO_SAAS_RATE_LIMITS` define buckets
`admission`, `health`, `auth`, `read`, `mutation` e `restore`, cada um com `limit`
e `windowMs` inteiros positivos seguros; configuração antiga com quatro regras
falha fechado. Admission limita globalmente rotas protegidas; health tem teto
público próprio. Auth usa IP confiável antes do provider, quando disponível, e
identidade verificada antes do resolver; leitura/escrita usam identidade e conta,
sem bucket anônimo compartilhado. Não existem números de produção presumidos.
Consulte o [contrato de rate limit](qa/SAAS-01-RATE-LIMIT-DESIGN.md). Sem configuração válida, a API v1
recusa a operação e conserva o piloto com suas flags desligadas.

Com leitura, escrita e shadow habilitadas somente no ensaio autorizado, save e
restore gravam conta e projeção legada no mesmo batch D1. Falha em qualquer
instrução reverte ambos os lados. O sidecar imutável
`account_mutation_protocols` preserva os dois hashes sem guardar snapshots.
A migration aditiva `0002` acrescenta esse sidecar e `data_generation` ao ledger;
as migrations `0000` e `0001` permanecem preservadas.

`verify` calcula `canonical-shadow-v1` com todos os receipts e correspondências;
a publicação exige a mesma geração/fence/conta ativa. `rollback` valida a prova
antes de adquirir fence: rejeição prévia mantém a autoridade existente. Depois
da aquisição por CAS, repete a prova antes de devolver autoridade ao legado;
falhas nessa etapa permanecem bloqueadas até retomada explícita válida.
Novas escritas legadas
incrementam a geração e invalidam a prova; uma re-migração confirmada conserva
os hashes primários e sidecars antigos. Escrita exclusiva v2 sem correspondência
legada continua bloqueando rollback. Ligar a flag depois não fabrica o hash
histórico que faltou.

Cópia de fonte puramente legada com 51+ histories é fiel e não poda durante
verificação, retry ou rollback. O próximo efeito financeiro novo aplica retenção
de 50; com shadow, os dois lados são podados na mesma transação. Receipts e
sidecars permanecem para impedir replay. O desenho está em
[qa/SAAS-01-SHADOW-DESIGN.md](qa/SAAS-01-SHADOW-DESIGN.md), e a evidência local em
[qa/SAAS-01-SHADOW-IMPLEMENTATION.md](qa/SAAS-01-SHADOW-IMPLEMENTATION.md).
PWA v1 e aceite integrado final continuam com evidências próprias. Nenhuma flag
hospedada, publicação ou migração de dados reais foi executada por esse ensaio.

O adapter PWA consulta `/api/capabilities` e resolve a conta autenticada antes de
usar o namespace v2. A seleção não migra dados nem autoriza outra conta.
Na abertura offline, cópias locais precisam ser abertas explicitamente; pendências
permanecem no protocolo/conta de origem. A ponte do banco pessoal conserva as
verificações de usuário e item e acrescenta precondição de conta para autoridade
v1. Contrato e limites estão em
[SAAS-01-PWA-ADAPTER-DESIGN.md](qa/SAAS-01-PWA-ADAPTER-DESIGN.md).
Implementação local em validação; não representa ativação no site publicado.

Cópias de recuperação usam slots limitados por destino, sem gravar ao abrir ou
cancelar uma confirmação. Um slot com outra cópia não é substituído
silenciosamente. Para liberar espaço, o app permite baixar a cópia, selecionar
o arquivo salvo para verificar seus bytes e confirmar a remoção. Falta de quota
preserva o original e bloqueia envios que não consigam guardar a pendência.

### Cache offline e atualização — checkpoint local SAAS-01

O build gera uma release do SW a partir do shell, arquivos estáticos e lógica do
worker. Uma instalação incompleta preserva a versão ativa. A ativação natural
limpa apenas caches próprios antigos, sem apagar `localStorage`, pendências ou
backups e sem forçar recarga de abas abertas. O template `public/sw.js` sem build
não instala; use os scripts oficiais de build/precache.

O root hospedado usa `no-store` e só pode entrar no cache se for exatamente o
shell público conhecido do build. Se a borda modificar esse HTML, a instalação
falha de forma fechada; o worker anterior pode continuar ativo. A compatibilidade
no ambiente publicado precisa de prova própria antes de liberar a versão. Não
retire o digest nem permita HTML de login/personalizado para contornar o gate.

Evidência local: [checkpoint SW/UI](qa/saas-01-sw-checkpoint/results.json) e
[revisão independente](qa/SAAS-01-SERVICE-WORKER-INDEPENDENT.md). Dependências com
advisories continuam pendentes em [auditoria](qa/SAAS-01-DEPENDENCY-BUILD-AUDIT.md).
Testes locais não demonstram instalação em iPhone físico nem operação publicada.
