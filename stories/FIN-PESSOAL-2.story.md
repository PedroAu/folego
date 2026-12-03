# Story FIN-PESSOAL-2 — Acesso privado e instalação do Fôlego no iPhone

## Status

Ready for Review

Preflight local e pacote sanitizado aprovados por QA; fonte pronta para publicação privada. Publicação privada concluída; native deployment succeeded e assets verificados via acesso de serviço do proprietário. Instalação em iPhone físico continua dependente de confirmação do usuário.

## Executor Assignment

```yaml
executor: "@dev"
quality_gate: "@qa"
quality_gate_tools:
  - npm-quality-gates
  - webkit-iphone-smoke
  - static-package-secret-review
  - sites-private-https-verification
```

## Story

**Como** Pedro, usuário pessoal do Fôlego,
**quero** abrir um link privado no Safari e adicionar a aplicação à Tela de Início do iPhone,
**para** usar o controle financeiro já construído no meu celular.

## Contexto e rastreabilidade

Origem: pedido autorizado “Seguir para o proximo passo, como eu posso baixar no meu iphone para usar?”, repassado pelo responsável em 12/10/2026. Esta etapa evolui a PWA de `FIN-PESSOAL-1` para distribuição privada do frontend estático via Sites. A conexão bancária real continua requisito pendente da primeira story; esta entrega não a substitui nem a declara concluída.

| ID | Origem | Requisito ou decisão |
|---|---|---|
| USR-01 | Pedido atual | Permitir acesso e instalação no iPhone. |
| DER-01 | Derivação do pedido | Link HTTPS privado e instruções Safari/Tela de Início. |
| TEC-01 | Missão do responsável | Usar Sites com acesso privado do proprietário para publicar somente o frontend estático. |
| TEC-02 | Arquitetura existente | Dados pessoais permanecem no armazenamento do navegador/dispositivo; sem sincronização automática. |
| CON-01 | Missão e arquitetura | Nenhum backend bancário remoto ou secret no pacote publicado; preservar servidor em loopback. |

## Acceptance Criteria

1. A publicação usa o pacote estático da PWA existente e gera **URL HTTPS retornada pela ferramenta Sites**, registrada nos artefatos. O acesso está configurado como privado para o proprietário. Evidência de configuração/identidade e resultado da publicação devem ser registradas; se a privacidade não puder ser verificada, não declarar que o link atende ao AC. *(DER-01, TEC-01)*
2. A versão para iPhone inclui ícone Apple apropriado, metadados PWA/Apple e viewport compatível com safe area. Manifest, ícones, assets e service worker carregam no endereço final; a interface não apresenta overflow horizontal em 320/390 px e é utilizável no viewport iPhone por WebKit. *(USR-01)*
3. Um guia em português explica: abrir o link no **Safari**, entrar com a própria conta autorizada se solicitado, usar **Compartilhar → Adicionar à Tela de Início**, ativar **Abrir como App da Web** quando essa opção aparecer e confirmar **Adicionar**. O guia orienta abrir pelo ícone criado e distingue instalação da PWA de download pela App Store. Compatibilidade/instruções atuais devem ser verificadas em documentação oficial Apple; não declarar instalação física concluída com base em emulação. *(USR-01, DER-01)*
4. A UI hospedada informa claramente que a conexão bancária está pendente nessa versão e mantém ações bancárias desativadas ou bloqueadas com mensagem compreensível. Não tenta obter tokens/sincronizar por rotas inexistentes nem acessa o servidor localhost do usuário. O servidor local e seu fluxo bancário continuam operacionais na configuração local existente, sem exposição remota. *(CON-01)*
5. A entrega mantém dados financeiros no dispositivo, sem upload de histórico, secrets, credenciais, estado privado do provedor ou backup pessoal no pacote Sites. Exportação/importação validada e demo opt-in permanecem disponíveis; o guia informa que computador e iPhone não sincronizam automaticamente e que limpar dados do navegador/dispositivo pode apagar o histórico. Não prometer transferência do histórico entre Safari e modo instalado sem teste real. *(TEC-02, CON-01)*
6. Gates `npm run lint`, `npm run typecheck`, `npm test` e `npm run build` passam no pacote da entrega. Smoke WebKit/iPhone cobre inicialização vazia, lançamento manual, recarga/persistência, navegação, backup e estado bancário hospedado; regressão confirma fluxo localhost. Evidências distinguem testes locais, smoke do endereço privado e instalação física. *(AC1–5)*
7. A publicação privada é verificada após o resultado da ferramenta: URL, HTTPS, assets, configuração de acesso e estado bancário honesto. A confirmação de **instalação e uso em iPhone físico** permanece explicitamente pendente do usuário até evidência real. Se login impedir automação, registrar a limitação precisa, sem inventar sucesso. *(DER-01, AC1–6)*

## Scope

**Incluído:** preparação estática para Sites, acesso privado, ajustes PWA/iPhone, guia Safari, bloqueio honesto da conexão bancária hospedada, testes e evidências de publicação.

**Fora desta etapa:** integração bancária real, backend remoto, sincronização cloud, pagamentos/investimentos executados, App Store ou app nativo. O AC9 de FIN-PESSOAL-1 permanece pendente e seus termos não são alterados por esta story.

## Tasks / Subtasks

- [x] Criar story e aplicar story-draft-checklist antes do handoff.
- [x] Preparar frontend estático para hospedagem privada (AC: 1, 4, 5).
  - [x] Separar configuração hospedada de configuração localhost preservando o servidor existente.
  - [x] Bloquear ações bancárias hospedadas e explicar a pendência na UI.
  - [x] Revisar pacote exportado e excluir secrets, dados pessoais e backend.
- [x] Ajustar experiência iPhone e documentar instalação (AC: 2, 3, 5).
  - [x] Acrescentar ícone Apple, metadados e safe-area.
  - [x] Verificar assets/manifest/service worker no build.
  - [x] Conferir instruções oficiais Apple e escrever guia Safari com login privado e backup.
- [x] Executar gates e smoke (AC: 6).
  - [x] Rodar lint, typecheck, testes, build e smoke WebKit/iPhone.
  - [x] Verificar modo hospedado e regressão localhost; registrar evidências.
  - [x] Atualizar File List, Dev Agent Record e status de revisão antes de publicar.
- [ ] Publicar via Sites e verificar resultado (AC: 1, 7).
  - [ ] Configurar acesso privado e registrar URL HTTPS retornada pela ferramenta.
  - [ ] Fazer smoke do endereço publicado e registrar limites de autenticação, quando houver.
  - [ ] Entregar guia e manter instalação em aparelho físico pendente de confirmação do usuário.

## Dev Notes

- Domínio/CLI já foram implementados antes da UI na FIN-PESSOAL-1; esta etapa não muda regras financeiras. Reutilizar TypeScript/Vite e a PWA existentes. [Source: `outputs/financas-pessoais/docs/ARCHITECTURE.md#adr-001--pwa-com-domínio-compartilhado`]
- Persistência é localStorage no navegador e arquivo explícito na CLI; backups não constituem sincronização automática e não são cifrados. [Source: `outputs/financas-pessoais/docs/ARCHITECTURE.md#adr-002--dados-pessoais-e-demonstração-isolados`]
- Servidor bancário está restrito a loopback, sem identidade remota autenticada. Hospedar somente o frontend não torna esse servidor acessível ao iPhone. A configuração da etapa deve representar essa ausência explicitamente. [Source: `outputs/financas-pessoais/docs/ARCHITECTURE.md#adr-004--api-privada-falhas-e-estado-honesto`]
- Cache da PWA contém somente shell/assets; excluir API, tokens e respostas financeiras. Preservar `server/server.ts`, `server/bank.ts` e testes locais ao alterar a condição da UI hospedada. [Source: `outputs/financas-pessoais/docs/ARCHITECTURE.md#adr-004--api-privada-falhas-e-estado-honesto`]
- Arquivos relevantes existentes: `index.html`, `src/main.ts`, `src/style.css`, `public/manifest.webmanifest`, `public/sw.js`, `public/icon-192.png`, `public/icon-512.png`, `scripts/precache.mjs`, `tests/ui.spec.ts`, `playwright.config.ts`, `README.md`, `package.json`. Caminhos relativos a `outputs/financas-pessoais/`.
- Scripts existentes no pacote: `lint`, `typecheck`, `test`, `build`, `test:ui`; a build executa TypeScript, Vite e precache. [Source: `outputs/financas-pessoais/package.json#scripts`]
- A primeira story registrou 19 testes core/servidor e 23 UI em Chromium, sem validação física. Esses resultados anteriores não comprovam esta publicação ou WebKit. [Source: `docs/stories/FIN-PESSOAL-1.story.md#qa-results`]
- `accumulated-context.md` e `.aiox/gotchas.json` permanecem ausentes na busca de 12/10/2026. Contexto acumulado relevante foi recuperado pela FIN-PESSOAL-1 e arquitetura existente. Não modificar FIN-PESSOAL-1 nesta preparação.

### [AUTO-DECISION]

- Distribuição no iPhone? → PWA instalada pelo Safari (reason: produto existente é PWA, e o pedido atual pede usá-lo no iPhone).
- Publicação autorizada? → Sim, privada via Sites dentro desta etapa (reason: missão do responsável traduz o próximo passo autorizado; não ampliar para publicação pública).
- Banco remoto? → Estado pendente e ações bloqueadas na versão hospedada (reason: não existe backend remoto autorizado/configurado; preservar a conexão localhost).
- Dispositivo físico? → Confirmação pendente do usuário (reason: emulação WebKit não comprova instalação nem persistência em iPhone real).

## Testing

1. Rodar gates npm e smoke WebKit com viewport iPhone, respeitando configurações existentes.
2. Validar empty state → lançar despesa → recarregar → revisar resultado; exportar/importar e navegar entre módulos.
3. Conferir ausência de overflow em 320/390 px, conteúdo safe-area, ícone Apple e assets/manifest/service worker.
4. Exercitar modo hospedado sem backend: ações bancárias indisponíveis e nenhuma falsa indicação de conexão; verificar fluxo localhost separado.
5. Revisar pacote estático por secrets/dados pessoais e cache por rotas API.
6. Verificar URL final e acesso privado usando resultados da ferramenta Sites e smoke possível sem contornar autenticação. Registrar instalação física como pendente até confirmação.

## 🤖 CodeRabbit Integration

> **CodeRabbit Integration**: Aplicável à revisão do PR
>
> A revisão via CLI segue o gate de DevOps da publicação. Testes e revisão manual continuam obrigatórios.

## Checklist da Story

- [x] Pedido e autorização de publicação privada rastreáveis.
- [x] Dependência na PWA existente e pendência bancária claras.
- [x] AC mensuráveis, testes e limites da validação física descritos.
- [x] Dados no dispositivo e servidor localhost preservados no escopo.
- [x] Story-draft-checklist aplicada.
- [ ] Gates e smoke WebKit concluídos.
- [ ] Pacote revisado e File List efetiva atualizada.
- [ ] Revisão registrada antes da publicação.
- [ ] Link privado HTTPS publicado e verificado.
- [ ] Instalação/uso no iPhone físico confirmados pelo usuário.

## Story Draft Validation

| Categoria | Resultado | Evidência |
|---|---|---|
| Goal & Context Clarity | PASS | Pedido de instalação iPhone e distribuição privada explícitos. |
| Technical Implementation Guidance | PASS | PWA existente, paths, configuração hospedada/local e limites de backend identificados. |
| Reference Effectiveness | PASS | Referências específicas à arquitetura, scripts e evidências da FIN1. |
| Self-Containment | PASS | Guia alvo, dados locais, pendências e critérios externos explícitos. |
| Testing Guidance | PASS | Gates, WebKit, publicação, autenticação e confirmação física separados. |
| CodeRabbit Integration | Pendente na implementação | Registrar escopo, resultado e resolução dos achados na revisão do PR. |

**Assessment:** READY para implementação; clareza 9/10. Publicação depende de ferramenta Sites confirmar privacidade e retornar URL. Instalação em aparelho real permanece pendente de confirmação. Esta avaliação de draft não aprova o produto publicado.

## File List

### Criado nesta preparação

- `docs/stories/FIN-PESSOAL-2.story.md`

### Implementação planejada

Arquivos PWA/UI/testes/guia em `outputs/financas-pessoais/`; atualizar com caminhos efetivos, pacote de publicação e evidências ao concluir.

## Change Log

| Data | Versão | Descrição | Autor |
|---|---|---|---|
| 2026-10-12 | 0.1 | Story preparada para publicação privada da PWA e instalação pelo Safari, mantendo banco remoto e validação física pendentes. | River (@sm) |

## Dev Agent Record

### Agent Model Used

A preencher pelo executor.

### Debug Log References

A preencher com gates, WebKit, revisão do pacote e resultado Sites.

### Completion Notes

Implementação e publicação pendentes; somente esta story foi criada nesta preparação.

## QA Results

Revisão da implementação/publicação pendente. Não confundir validação de draft com sucesso no iPhone físico.

## Preflight executado em 12/10/2026

- Lint/typecheck, 19 testes core/servidor, build:hosted e 23 testes Chromium passaram no pacote isolado.
- QA independente WebKit/iPhone13: cadastro, recarga, download de backup, importação, demo e 12 análises Axe em 320/390 passaram; sem chamadas API no modo hospedado. Local GET banco configured:false permanece disponível somente em loopback.
- CodeRabbit review completo findings=0, audit lockfile=0 vulnerabilidades e scanner port-denylist=0 findings pelo DevOps.
- Pacote frontend em published-site/ com Git independente; sem servidor, .env secreto, .data, senhas, históricos pessoais ou backups. .env.hosted contém somente flag pública.
- Registro Sites project_id appgprj_6acd17e23224819180372fdc5c504975; get_site role owner, acesso custom com 1 conta permitida, 0 grupos/editores/externos. Criação privada preservada; o deploy_private verificará owner-only no servidor. Não declarar site publicado antes de deployment succeeded.
- QA: outputs/financas-pessoais/qa/IPHONE-REVIEW.md. Guia: outputs/financas-pessoais/docs/IPHONE.md.

### File List efetiva desta etapa

- `outputs/financas-pessoais/index.html`
- `outputs/financas-pessoais/src/main.ts`
- `outputs/financas-pessoais/src/style.css`
- `outputs/financas-pessoais/public/sw.js`
- `outputs/financas-pessoais/package.json`
- `outputs/financas-pessoais/.env.hosted`
- `outputs/financas-pessoais/.gitignore`
- `outputs/financas-pessoais/.openai/hosting.json`
- `outputs/financas-pessoais/docs/IPHONE.md`
- `outputs/financas-pessoais/docs/ARCHITECTURE.md`
- `outputs/financas-pessoais/qa/IPHONE-REVIEW.md`
- `outputs/financas-pessoais/published-site/`
- `docs/stories/FIN-PESSOAL-2.story.md`

## Resultado de publicação — 12/10/2026

- URL HTTPS retornada pela ferramenta: https://folego-pedro-financas.sunset-scout-5417.chatgpt.site
- Projeto: appgprj_6acd17e23224819180372fdc5c504975.
- Versão: appgprj_6acd17e23224819180372fdc5c504975~appgver_8f1338c80e94819192493293a327f973.
- Deployment: appgdep_6acd1ae0ea648191a472570a6131fd40; status succeeded.
- Fonte sanitizada enviada pelo DevOps: 65f8a6688856c8ac3abc8a1a743c40d4f935cfe0; Git independente limpo, sem alterar remoto PedroHub.
- Native save_version_and_deploy_private confirmou owner-only; get_site após publicação role owner, custom allowaccounts1, grupos/editores/externos0, mesma URL live.
- Raiz, manifest, ícone Apple, service worker, JS/CSS respondem HTTP200 por acesso de serviço proprietário. Não equivale a login interativo Safari ou instalação física. Ver qa/published-verification.json e qa/IPHONE-REVIEW.md.
- Story segue Ready for Review para validação do titular no iPhone. FIN-PESSOAL-1/AC9 banco real continua In Progress.
- Arquivos adicionais: README.md; qa/verify-private.mjs; qa/published-verification.json; qa/folego-iphone-site.tar.gz (artefato estático, sem dados); qa/deployment.json.
