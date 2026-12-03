# Fôlego SaaS — estratégia web e mobile

Data: 15/10/2026. Estado: decisão para o primeiro ciclo SaaS.

## Decisão

A primeira beta usará uma **PWA responsiva e instalável** como cliente web e mobile. Ela atende desktop, navegador móvel e instalação na tela inicial com uma base de código. O backend expõe API versionada e não depende de APIs exclusivas do browser, preservando o caminho para um aplicativo nativo futuro.

“Mobile” nesta fase significa PWA testada em viewports e aparelhos reais. Não significa aplicativo publicado na App Store ou Play Store.

## Por que esta sequência

- O piloto já possui PWA, service worker, experiência para iPhone e testes responsivos.
- Uma interface reduz divergência de regras, custo de QA e tempo de validação do modelo SaaS.
- A maior mudança atual está em identidade, isolamento, privacidade e operação, não em recursos nativos.
- Uma API estável permite adicionar outro cliente quando houver necessidade comprovada.

## Arquitetura dos clientes

```mermaid
flowchart TB
    WEB[Desktop web] --> PWA[PWA responsiva]
    MOBILE[Safari/Chrome mobile e instalação] --> PWA
    PWA --> API[/API versionada /api/v1/]
    NATIVE[App nativo futuro] -. mesma API .-> API
    API --> DOMAIN[Núcleo e serviços SaaS]
```

O domínio e validações permanecem no servidor/core compartilhado. A UI controla apresentação e estado temporário; não decide ownership, plano, consentimento ou resultado financeiro autoritativo.

## Requisitos da PWA SaaS

- layout sem scroll horizontal em 320, 390 e 1440 px;
- alvos de toque de pelo menos 44 px, teclado, foco visível e reduced motion;
- safe areas, manifest, ícones e instalação documentados;
- rotas protegidas e retorno de login seguro;
- dados confirmados e pendentes separados por `account_id`;
- shell offline permitido; `/api`, sessão, respostas financeiras e exportações fora do service worker;
- estado offline honesto, sem marcar tentativa como sincronizada;
- atualização da aplicação sem descartar mutações pendentes;
- exportação e ações críticas exigem conexão e autenticação recente;
- testes Chromium e WebKit, além de aparelho físico antes da beta externa.

## API preparada para múltiplos clientes

- base `/api/v1` e schemas independentes de componentes visuais;
- autenticação e autorização sempre no servidor;
- erros estruturados e correlation ID;
- idempotência nas mutações e sincronizações;
- compatibilidade declarada e política de descontinuação por versão;
- nenhuma credencial de backend incorporada ao cliente;
- CORS fechado para a PWA; futura autenticação mobile será desenhada para cliente público.

## Quando considerar app nativo

Criar uma discovery específica se dados de uso ou pesquisa mostrarem necessidade de:

- distribuição e descoberta em lojas;
- biometria/passkey com integração nativa específica;
- notificações push como parte essencial da retenção;
- widgets, atalhos, compartilhamento ou background sync além do permitido na PWA;
- armazenamento seguro e offline de maior complexidade;
- restrição de plataforma que impeça um fluxo crítico no navegador.

A preferência por “ter um app” sozinha não escolhe framework. O PRD deve registrar o problema que o cliente nativo resolve.

## Documento exigido antes do nativo

Uma futura arquitetura mobile deve decidir:

- React Native/Expo, Flutter ou nativo e justificativa;
- versão mínima de iOS/Android e matriz de aparelhos;
- OAuth/OIDC para cliente público, PKCE, deep/universal links e logout;
- Keychain/Keystore, cache criptografado e política de screenshots/backups;
- conflito offline, retry, atualização e migração local;
- push, permissões e telemetria opt-in;
- acessibilidade, testes, crash reporting e privacidade;
- assinatura, lojas, revisão, rollout e rollback.

## Fases

| Fase | Cliente |
| --- | --- |
| SAAS-01 | PWA atual adaptada à conta interna; sem mudança visual ampla |
| SAAS-02 | Onboarding, sessão, recuperação e conta na PWA |
| Beta privada | Web desktop e PWA móvel instalável |
| Discovery nativa | Pesquisa de necessidade e protótipo, sem compromisso de implementação |
| App nativo | Story/arquitetura próprias, consumindo API estável |

## Gate

O desenvolvimento SaaS inicial não deve criar projeto React Native/Flutter, pipeline de lojas ou APIs exclusivas para app. O gate mobile da beta é evidência em navegador e PWA instalada em dispositivo físico. Qualquer mudança para app nativo exige PRD atualizado, ADR, story e orçamento operacional próprios.

## Implementação local verificada em 20/10/2026

SAAS-01 implementa cache restrito aos arquivos públicos exatos do build, com hash
de conteúdo e cache por release; atualização natural preserva pending/recovery.
Shell de rede inesperado e qualquer rota fora da allowlist não são persistidos.
O root com no-store só é admitido quando coincide integralmente com o shell
compilado. A borda publicada pode transformar esses bytes: essa compatibilidade
permanece um gate externo aberto, sem relaxamento do digest.

Chromium e WebKit desktop exercitaram SW real, offline, atualização e negativos.
Os resultados não encerram o gate mobile de dispositivo físico nem autorizam
beta externa. Evidências e riscos:
[revisão SW](../qa/SAAS-01-SERVICE-WORKER-INDEPENDENT.md),
[checkpoint consolidado](../qa/saas-01-sw-checkpoint/results.json).
