# Story FIN-PESSOAL-3 — Nuvem privada, sincronização e recuperação do Fôlego

## Status

Ready for Review

Implementação e QA local concluídos. Publicação privada concluída, D1 e leitura autenticada remota verificados. Gravação/recuperação foram testadas no D1 local; o smoke de gravação hospedada e o iPhone físico não foram exercitados para não inserir fixtures nos registros pessoais.

## Executor Assignment

```yaml
executor: "@dev"
quality_gate: "@qa"
quality_gate_tools:
  - cloud-contract-and-identity-tests
  - d1-cas-and-recovery-tests
  - browser-multi-device-tests
  - npm-quality-gates
  - private-sites-deployment-verification
```

## Story

**Como** Pedro, proprietário do Fôlego,
**quero** guardar meus dados em uma nuvem privada, sincronizá-los entre computador e iPhone e recuperar versões anteriores,
**para** continuar meu controle financeiro nos dois dispositivos e reduzir o risco de perder o histórico.

## Contexto e rastreabilidade

O usuário autorizou nuvem privada, sincronização computador/iPhone e histórico automático de recuperação, conforme missão repassada pelo responsável em 12/10/2026. A FIN-PESSOAL-2 publicou uma PWA privada com persistência exclusiva do dispositivo. Esta etapa altera essa limitação de forma explícita: snapshots financeiros pessoais passam a ser armazenados também na nuvem privada da aplicação, após identificação e fluxo de migração adequado.

| ID | Origem | Escopo |
|---|---|---|
| USR-01 | Pedido atual | Nuvem privada para dados pessoais. |
| USR-02 | Pedido atual | Sincronização entre computador e iPhone. |
| USR-03 | Pedido atual | Histórico automático e recuperação de versões. |
| TEC-01 | Missão do responsável | Identidade autenticada pelo Sites, armazenamento D1 e controle de concorrência CAS. |
| CON-01 | Continuidade do produto | Preservar URL e acesso privado atuais, snapshots locais e demo isolada. |
| CON-02 | Limite da missão | Não afirmar nem implementar conexão bancária real nesta story. |

Dependências: PWA e domínio existentes da FIN-PESSOAL-1; publicação privada da FIN-PESSOAL-2; suporte de backend/identidade e binding D1 no ambiente Sites, a verificar pelo responsável com documentação da plataforma. Nenhuma hipótese de identidade enviada pelo navegador pode ser tratada como autorização.

## Acceptance Criteria

1. A API usa identidade autenticada disponibilizada pelo ambiente Sites no servidor e verifica autorização do proprietário em **toda** leitura, escrita, histórico e restauração. Request não autenticada, usuário não autorizado ou identidade forjada por header/body do cliente não acessam os dados. Não há fallback para proprietário fixo quando falta autenticação. Credenciais e detalhes privados do serviço permanecem fora do bundle, cache, logs e backups do cliente. *(USR-01, TEC-01)*
2. O ambiente hospedado persiste snapshot financeiro validado e histórico no D1, isolados pela identidade autorizada. Schema/migrations, binding e contratos ficam documentados e testáveis antes da UI. Leituras e escritas rejeitam schema inválido, valor monetário inválido, IDs duplicados e vínculos órfãos usando as regras existentes do domínio. Migração de banco é verificada no ambiente de publicação, sem inferir execução remota a partir de testes locais. *(USR-01, TEC-01)*
3. Cada gravação informa a revisão esperada e usa **CAS** (compare-and-swap): grava somente se a revisão remota ainda corresponder à versão carregada. Uma gravação bem-sucedida gera nova revisão e histórico de forma consistente; dois clientes com mesma revisão não podem sobrescrever silenciosamente um ao outro. Retry da mesma operação não cria revisões/efeitos duplicados. Resultado de conflito é explícito e preserva alterações locais e versão remota para revisão do usuário. *(USR-02, TEC-01)*
4. Dois contextos autenticados independentes representam computador e iPhone: após alteração salva em um, o outro recupera a revisão atual por abertura/retomada ou atualização explícita documentada. A UI exibe estado de sincronização, última atualização, alterações pendentes e erros; somente confirma salvamento após confirmação remota. Modo offline mantém a cópia local e alterações pendentes; reconexão usa revisão esperada e não descarta alterações ou resolve conflitos automaticamente por “última escrita vence”. *(USR-02)*
5. Ativar a nuvem preserva os registros já existentes no dispositivo. Nuvem vazia não apaga snapshot local não vazio; migração/importação inicial é identificada e validada antes de gravar. Se local e nuvem contiverem dados diferentes, a interface permite revisar e escolher o caminho, mantendo backup/cópia recuperável antes de qualquer substituição. Falha de migração ou de leitura não transforma dados existentes em estado vazio. Troca de identidade não reutiliza dados locais de outra conta como se fossem do novo usuário. *(USR-01, USR-02, CON-01)*
6. A demonstração continua opt-in e separada dos dados pessoais: ativação, edição e saída da demo não leem nem escrevem snapshots/histórico pessoais na nuvem. Exportação/importação pessoal validada permanece disponível; uma importação no modo nuvem obedece ao mesmo CAS e gera histórico. *(CON-01)*
7. Cada salvamento pessoal confirmado mantém uma versão recuperável automaticamente, com retenção das **50 revisões mais recentes por identidade**, conforme contrato arquitetural repassado pelo responsável. Histórico exibe revisão/data e permite selecionar versão validada. Restaurar cria **nova revisão** a partir da versão escolhida, com CAS contra o estado atual e preservação da versão anterior; não reescreve revisões originais. Versão inválida/inexistente, usuário não autorizado ou revisão desatualizada não altera estado. Retenção elimina apenas revisões que excedem o limite, preservando estado atual e versões recuperáveis dentro da janela; limites de tamanho são explícitos e testados. Não prometer recuperação de versões já removidas pela retenção. *(USR-03)*
8. UI e documentação explicam armazenamento local + nuvem, ausência de sincronização instantânea quando aplicável, tratamento de conflito, migração e recuperação. Histórico financeiro não integra o código/pacote de publicação. Service worker não armazena respostas autenticadas da API ou tokens; falhas não expõem stack, segredo ou snapshot completo em logs. A conexão bancária hospedada continua honestamente pendente e o servidor bancário localhost é preservado. *(USR-01–03, CON-01, CON-02)*
9. Testes cobrem identidade ausente/forjada/indevida, isolamento, validação D1, CAS concorrente, retry idempotente, migração local/nuvem vazia, conflito local+nuvem, offline/reconexão, demo, histórico/restauração e retenção. Gates `npm run lint`, `npm run typecheck`, `npm test` e build hospedado passam no pacote; testes funcionais incluem contextos independentes Chromium/WebKit e viewports iPhone. Resultados locais, remotos e aparelho físico são registrados separadamente. *(AC1–8)*
10. A atualização é publicada na **mesma URL privada HTTPS** da FIN-PESSOAL-2, com evidência da ferramenta Sites, acesso proprietário preservado e backend/binding D1 verificados. Smoke remoto verifica autenticação, gravação/leitura de dados sintéticos identificados, atualização entre contextos e recuperação, limpando os dados de teste sem tocar dados reais. Sem evidência remota, reportar sincronização/recuperação como pendente; iPhone físico continua dependente de confirmação real do titular. *(USR-01–03, CON-01)*

## Scope

Inclui backend autenticado para snapshots pessoais, D1, sincronização por revisão, migração preservando dados locais, demo isolada, histórico/restauração, documentação, QA e atualização da publicação privada existente.

Não inclui conexão bancária real, credenciais de bancos, execução de pagamentos/investimentos, compartilhamento com outras pessoas, sincronização por provedor bancário ou aplicativo nativo. O AC9 da FIN-PESSOAL-1 continua pendente; ele não é reclassificado como entregue nesta etapa.

## Tasks / Subtasks

- [x] Preparar story e aplicar story-draft-checklist.
- [x] Validar arquitetura e contratos da nuvem antes da UI (AC: 1–3, 7).
  - [x] Verificar mecanismo server-side de identidade Sites, autorização e binding D1.
  - [x] Documentar schema, revisões, idempotência, retenção e contratos.
  - [x] Implementar migrations/API e testar identidade, validação, CAS e recuperação.
- [x] Implementar adaptador de sincronização e migração (AC: 3–6).
  - [x] Preservar snapshot local, revisão base e alterações pendentes.
  - [x] Tratar abertura/retomada, erros/offline e conflito sem perda silenciosa.
  - [x] Garantir namespace de identidade e isolamento da demonstração.
- [x] Implementar UI de estado e recuperação (AC: 4, 5, 7, 8).
  - [x] Oferecer migração/revisão de dados existentes e resolução compreensível de conflito.
  - [x] Mostrar histórico e restaurar criando nova revisão.
  - [x] Atualizar guia/documentação para dados local+nuvem e limites reais.
- [x] Validar e revisar (AC: 9).
  - [x] Rodar gates, testes API/D1 e testes entre contextos Chromium/WebKit.
  - [x] Revisar privacidade, cache, dados sintéticos e regressão bancária localhost.
  - [x] Atualizar File List, checklist, Dev Agent Record e QA Results antes da publicação.
- [ ] Publicar e verificar remotamente (AC: 10).
  - [x] Aplicar/verificar binding/migrations necessários e atualizar o mesmo site privado.
  - [ ] Executar smoke remoto autorizado com dados sintéticos isolados.
  - [x] Registrar URL, versão, privacidade e evidências; manter validação física pendente quando não exercitada.

## Dev Notes

- O core monetário e a validação de snapshot existentes são reutilizados; sincronização não modifica regras de centavos, dívidas, pagamentos e metas. CLI/core já precedem a interface. [Source: `outputs/financas-pessoais/docs/ARCHITECTURE.md#adr-001--pwa-com-domínio-compartilhado`]
- LocalStorage e backup versionado existentes preservam cópia local. A decisão anterior de ausência de nuvem é alterada pelo novo pedido; o responsável deve documentar a evolução de arquitetura e contratos antes de concluir. [Source: `outputs/financas-pessoais/docs/ARCHITECTURE.md#adr-002--dados-pessoais-e-demonstração-isolados`]
- A FIN-PESSOAL-2 registrou URL `https://folego-pedro-financas.sunset-scout-5417.chatgpt.site`, projeto `appgprj_6acd17e23224819180372fdc5c504975` e acesso owner-only. Verificar estado atual na ferramenta antes de publicar, sem tratar registro anterior como verificação atual. [Source: `docs/stories/FIN-PESSOAL-2.story.md#resultado-de-publicação--12102026`]
- Arquivos relevantes: `src/core.ts`, `src/main.ts`, `src/cli.ts`, `src/style.css`, `public/sw.js`, `tests/core.test.ts`, `tests/ui.spec.ts`, `README.md`, `docs/ARCHITECTURE.md`, `.openai/hosting.json`, `published-site/`, `package.json` e `playwright.config.ts`, relativos a `outputs/financas-pessoais/`. Novos módulos cloud/API, migrations D1 e testes recebem caminhos efetivos definidos pelo responsável.
- **CAS** compara revisão conhecida do cliente com revisão atual no servidor antes de gravar. **Idempotência** reconhece tentativa repetida de uma operação já aceita, evitando criar novo efeito após timeout/retry. Histórico e estado atual precisam ser consistentes mesmo quando uma operação falha; contratos/transação devem ser verificados contra as capacidades reais do D1.
- Ausência/falha de identidade ou backend não autoriza vincular todos os clientes a uma conta fixa. Conteúdo de snapshot importado é dado não confiável e recebe validação completa.
- `accumulated-context.md` e `.aiox/gotchas.json` não foram encontrados nas preparações anteriores. Coerência desta etapa vem das FIN-PESSOAL-1/2 e da arquitetura existente; manter as stories anteriores e trabalho concorrente intactos.

### [AUTO-DECISION]

- Armazenamento cloud? → Sites + D1 como escolha técnica da missão (reason: ampliar o site privado já existente com identidade da plataforma; confirmar contratos pelo responsável).
- Conflitos? → CAS com preservação e resolução explícita (reason: vários dispositivos podem partir da mesma revisão; não perder dados por sobrescrita silenciosa).
- Migração automática destrutiva? → Não (reason: snapshots locais preexistentes devem ser preservados e diferenças revisadas).
- Recuperação? → Histórico automático e restauração como nova revisão (reason: recuperar sem apagar a evidência do estado anterior).
- Banco real? → Permanece pendente (reason: pedido atual é persistência/sincronização, sem prover credenciais/consentimento bancário).

## Testing

- API/D1: autenticação negada/forjada, isolamento, snapshot inválido, criação inicial, duas gravações concorrentes, retry e rollback/falha sem histórico inconsistente.
- Sync: dois clientes independentes, pull após retomada, escrita remota, erro/offline, reconexão, revisão desatualizada, conflito e preservação de ambos os estados.
- Migração: local vazio/cloud vazio; local preenchido/cloud vazio; local vazio/cloud preenchido; ambos diferentes; falha de leitura e troca de identidade.
- Demo/importação: nenhuma escrita pessoal durante demo; saída preserva dados; importação pessoal válida gera revisão/histórico e inválida não altera estado.
- Recuperação: versões listadas, restauração cria revisão, revisão anterior preservada, CAS stale, versão inexistente/inválida e limite de 50 revisões (a 51ª elimina somente a mais antiga da janela).
- UI: Chromium + WebKit/iPhone viewport, estados claros, teclado e sem overflow; gates npm e build hospedado.
- Remoto: verificar mesma URL e privacidade, identity/binding/migration, smoke sintético de sync/restore. Não gravar dados reais do usuário durante testes e não confundir contextos emulados com iPhone físico.

## 🤖 CodeRabbit Integration

> **CodeRabbit Integration**: Disabled
>
> Não habilitado no core config lido na preparação do projeto; revisão manual/testes são obrigatórios. Registrar revisão adicional efetivamente executada sem assumir disponibilidade.

## Checklist da Story

- [x] Pedido autorizado e mudança de armazenamento rastreados.
- [x] Dependências Sites/D1 e identidade server-side explícitas.
- [x] CAS, migração, demo, histórico e recuperação têm critérios mensuráveis.
- [x] Evidências local/remota/física e pendência bancária separadas.
- [x] Story-draft-checklist aplicada.
- [x] Backend/D1/identidade implementados e testados localmente.
- [x] Sync/migração/conflitos/demo/recuperação validados em dois contextos, incluindo WebKit.
- [x] Gates, File List e revisão atualizados.
- [ ] Publicação privada e smoke remoto verificados.
- [ ] Sync e recuperação confirmados em computador/iPhone físico pelo titular.

## Story Draft Validation

| Categoria | Resultado | Evidência / limite |
|---|---|---|
| Goal & Context Clarity | PASS | Nuvem privada, dois dispositivos e recuperação derivam do pedido atual. |
| Technical Implementation Guidance | PARTIAL | Componentes e invariantes claros; identidade/binding/transação D1 precisam da validação da plataforma pelo responsável. |
| Reference Effectiveness | PASS | Continuidade e paths referenciados em stories/arquitetura existentes. |
| Self-Containment | PASS | Escopo, conflitos, migração, termos e pendências descritos. |
| Testing Guidance | PASS | API, sync, migração, demo, restore e smoke remoto têm cenários definidos. |
| CodeRabbit Integration | N/A | Não habilitado no contexto carregado. |

**Assessment:** READY para implementação e validação técnica dos contratos; clareza 9/10. Aceitação remota depende de identidade, D1 e publicação verificados. Nenhum item de implementação foi marcado como concluído nesta preparação.

## File List

- `docs/stories/FIN-PESSOAL-3.story.md`
- `outputs/financas-pessoais/.openai/hosting.json`
- `outputs/financas-pessoais/.gitignore`
- `outputs/financas-pessoais/.env.hosted`
- `outputs/financas-pessoais/package.json`
- `outputs/financas-pessoais/package-lock.json`
- `outputs/financas-pessoais/browser.html`
- `outputs/financas-pessoais/vite.config.ts`
- `outputs/financas-pessoais/vite.browser.config.ts`
- `outputs/financas-pessoais/tsconfig.json`
- `outputs/financas-pessoais/tsconfig.worker.json`
- `outputs/financas-pessoais/cloudflare-env.d.ts`
- `outputs/financas-pessoais/next.config.ts`
- `outputs/financas-pessoais/next-env.d.ts`
- `outputs/financas-pessoais/drizzle.config.ts`
- `outputs/financas-pessoais/src/cloud.ts`
- `outputs/financas-pessoais/src/cloud-cli.ts`
- `outputs/financas-pessoais/src/main.ts`
- `outputs/financas-pessoais/src/style.css`
- `outputs/financas-pessoais/server/cloud.ts`
- `outputs/financas-pessoais/tests/bank.test.ts`
- `outputs/financas-pessoais/tests/cloud.test.ts`
- `outputs/financas-pessoais/tests/cloud-client.test.ts`
- `outputs/financas-pessoais/tests/cloud-ui.spec.ts`
- `outputs/financas-pessoais/playwright.cloud.config.ts`
- `outputs/financas-pessoais/public/sw.js`
- `outputs/financas-pessoais/scripts/precache.mjs`
- `outputs/financas-pessoais/scripts/build-hosted.mjs`
- `outputs/financas-pessoais/README.md`
- `outputs/financas-pessoais/docs/ARCHITECTURE.md`
- `outputs/financas-pessoais/docs/CLOUD.md`
- `outputs/financas-pessoais/docs/IPHONE.md`
- `outputs/financas-pessoais/qa/CLOUD-REVIEW.md`
- `outputs/financas-pessoais/qa/CLOUD-DEPENDENCIES.md`
- `outputs/financas-pessoais/qa/cloud-ui-results.json`
- `outputs/financas-pessoais/qa/cloud-webkit-320.png`
- `outputs/financas-pessoais/qa/cloud-webkit-390.png`
- `outputs/financas-pessoais/app/api/cloud/health/route.ts`
- `outputs/financas-pessoais/app/api/cloud/history/route.ts`
- `outputs/financas-pessoais/app/api/cloud/restore/route.ts`
- `outputs/financas-pessoais/app/api/cloud/snapshot/route.ts`
- `outputs/financas-pessoais/app/chatgpt-auth.ts`
- `outputs/financas-pessoais/app/layout.tsx`
- `outputs/financas-pessoais/app/route.ts`
- `outputs/financas-pessoais/app/shell.d.ts`
- `outputs/financas-pessoais/db/index.ts`
- `outputs/financas-pessoais/db/schema.ts`
- `outputs/financas-pessoais/drizzle/0000_brainy_falcon.sql`
- `outputs/financas-pessoais/drizzle/meta/0000_snapshot.json`
- `outputs/financas-pessoais/drizzle/meta/_journal.json`
- `outputs/financas-pessoais/build/connector-preview-plugin.mjs`
- `outputs/financas-pessoais/build/connector-preview-worker.mjs`
- `outputs/financas-pessoais/build/sites-vite-plugin.LICENSE`
- `outputs/financas-pessoais/build/sites-vite-plugin.ts`
- `outputs/financas-pessoais/build/sites-worker.ts`
- `outputs/financas-pessoais/lib/connector-context.ts`
- `outputs/financas-pessoais/lib/connector-contract.mts`
- `outputs/financas-pessoais/lib/connector-errors.mts`
- `outputs/financas-pessoais/lib/connector-preview.d.ts`
- `outputs/financas-pessoais/lib/connectors.ts`
- `outputs/financas-pessoais/lib/utils.ts`
- `outputs/financas-pessoais/scripts/build-verified.sh`
- `outputs/financas-pessoais/scripts/connector-preview/connector-preview-session.mjs`
- `outputs/financas-pessoais/scripts/connector-preview/host-binding.mjs`
- `outputs/financas-pessoais/scripts/connector-preview/protocol.mjs`
- `outputs/financas-pessoais/scripts/execution-profile.mjs`
- `outputs/financas-pessoais/scripts/install-ci.mjs`
- `outputs/financas-pessoais/scripts/install-ci.sh`
- `outputs/financas-pessoais/scripts/install-pnpm.sh`
- `outputs/financas-pessoais/scripts/npm-install.mjs`
- `outputs/financas-pessoais/scripts/pnpm-install.mjs`
- `outputs/financas-pessoais/scripts/run-framework.mjs`
- `outputs/financas-pessoais/scripts/sites-env.mjs`
- `outputs/financas-pessoais/scripts/sites-env.sh`

- `outputs/financas-pessoais/qa/verify-cloud.mjs`
- `outputs/financas-pessoais/qa/cloud-deployment.json`
- `outputs/financas-pessoais/qa/cloud-published-verification.json`
- `outputs/financas-pessoais/qa/cloud-published.jpg`
- `outputs/financas-pessoais/qa/CLOUD-DEVOPS.md`
- `outputs/financas-pessoais/qa/folego-cloud-site.tar.gz`

`app/shell.ts`, `public/assets/`, dist e projeção `published-site/` são gerados; nenhum registro financeiro, secret ou runtime D1 integra o source publicado.

## Change Log

| Data | Versão | Descrição | Autor |
|---|---|---|---|
| 2026-10-12 | 0.2 | Backend D1, CAS/recibos, sync/recuperação, UI e migração Vinext implementados; QA local aprovado e publicação em andamento. | Codex + agentes de autoridade |
| 2026-10-12 | 0.1 | Story criada para nuvem privada, sync por revisão, migração preservada e recuperação versionada. | River (@sm) |

## Dev Agent Record

### Agent Model Used

Codex (GPT-6), com agentes SM, Architect, QA e DevOps nos escopos de autoridade da Constitution.

### Debug Log References

ADR-008, `qa/CLOUD-REVIEW.md`, `qa/CLOUD-DEPENDENCIES.md`, `qa/cloud-ui-results.json`; CLI cloud em SQLite temporário, migration local D1 aplicada; gates finais lint/typecheck/build e 37 unitários, 15 UI cloud e 23 UI locais passaram.

### Completion Notes

Implementado State v1 em D1 com proprietário autenticado, precondições de identidade/revisão, recibos persistentes, histórico 50 e restauração como nova revisão. Legado e tentativas inválidas/offline preservados. Demo isolada. Mesmo Site privado será atualizado. Não há conexão bancária real, instalação física ou gravação de dados reais durante QA. Audit residual de ferramentas documentado: 0 critical, 6 high (cadeia glob de build sem patch publicado) e 7 moderate; parecer arquitetural PROCEED_WITH_LIMITS e nenhuma dessas bibliotecas no bundle inspecionado.

## QA Results

QA local APPROVED: 15 UI em Chromium/WebKit, 37 unitários, lint/typecheck, quatro scans Axe em 320/390 sem violações, migração, CAS, offline, retry/restore e demo verificados. Source CodeRabbit sem critical/high, dois minor fora do fluxo cloud. Publicação nativa succeeded, D1 DB com três tabelas e leitura autenticada real via app verificados. AC10 permanece parcial apenas quanto ao smoke de gravação/sync/restore hospedado: não foram criados registros sintéticos na conta pessoal. iPhone físico não foi exercitado.

## Resultado de publicação — 12/10/2026

- URL: https://folego-pedro-financas.sunset-scout-5417.chatgpt.site
- Source commit: `5a028fc51b977a969f63279427aa55b08640e0d1`; archive SHA256 `7e92f671b7c2d0e32e581579495cc75777e48ad92f7848ef5619fc2356050358`.
- Deployment: `appgdep_6acd53f405d8819193dc23505b010409`, `succeeded`, owner-private via native save_version_and_deploy_private.
- Version: `appgprj_6acd17e23224819180372fdc5c504975~appgver_14ace328b01c8191982b7757abfd98cf`.
- Native database overview confirmou binding `DB` e tabelas cloud_current/cloud_history/cloud_mutations. Health remoto HTTP200 ready=true, tables=3. Assets remotos HTTP200 e hashes iguais ao pacote.
- Acesso de serviço sem identidade de visitante recebeu401 em snapshot/history e mutations; headers de identidade forjados sem sessão também401. Nenhuma mutação remota foi realizada pelo smoke.
- Navegador real autenticado exibiu Sincronizado versão0 e histórico sem versões; a tela Dados e ajustes foi aberta como resultado. Leitura remota autenticada comprovada. Gravação/recuperação hospedadas e instalação física permanecem sem teste.
- Evidências: `qa/cloud-deployment.json`, `qa/cloud-published-verification.json`, `qa/verify-cloud.mjs`, `qa/cloud-published.jpg`, `qa/CLOUD-DEVOPS.md`.
