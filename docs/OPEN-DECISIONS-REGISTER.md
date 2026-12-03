# Fôlego — registro de decisões abertas

Data: 20/10/2026  
Estado: decisões não resolvidas que bloqueiam fases externas.  
Regra: item pendente não é preenchido por inferência; exige owner, evidência e aprovação no gate indicado.

| ID | Decisão | Owner mínimo | Evidência necessária | Gate | Estado |
| --- | --- | --- | --- | --- | --- |
| D-01 | Entidade controladora, contato e canal de privacidade | Owner + Jurídico/Privacidade | identificação e responsabilidade aprovadas | antes da beta externa | Parcial: Lahai indicada como responsável formal e `pedro.guts@gmail.com` como canal de privacidade; identificação cadastral completa e revisão Jurídico/Privacidade pendentes |
| D-02 | Público, idade mínima e política de convites | PM/PO + Jurídico | recorte aprovado e controles definidos | SAAS-02/beta | Parcial; owner escolheu emissão/reemissão exclusiva de Pedro e primeira beta futura 18+, mantendo 16/17 no roadmap. Política executável e revisão Jurídico/Privacidade permanecem pendentes |
| D-03 | Provedor público de identidade e contrato | Architect + Security + Product | requisitos, avaliação técnica/privacidade/custo e saída | SAAS-02 | Parcial; owner escolheu OIDC gerenciada e priorizou a ficha documental Auth0. Auth0 continua apenas candidato, sem seleção, conta ou spike |
| D-04 | Recovery, MFA/passkey, sessão e autenticação recente | Architect + Security + UX | threat model, fluxos, testes e UX aprovados | SAAS-02 | Parcial; owner escolheu step-up obrigatório e preferência de avaliação por passkey com alternativa recuperável aprovada. Método, fallback, recovery, parâmetros e aprovações especializadas pendem |
| D-05 | Banco SaaS: continuar D1 ou migrar para SQL gerenciado alternativo | Architect + Data Engineer + DevOps | benchmark, custo, limites, migration e DR | antes de escala/beta paga | Parcial; B0+B1 source-only autorizados e concluídos com QA `APPROVED_STATIC_ONLY`. Não houve execução. Faltam B2/B3, candidato/ambientes autorizados, benchmark equivalente, custo, migration/rollback e DR exercitado; D1 continua sem aprovação para escala |
| D-06 | Retenção e descarte por categoria, backups e conta excluída | Jurídico/Privacidade + Data + Security | matriz final, obrigação, capacidade e restore testado | SAAS-03/beta | Pendente; capacidade e fontes oficiais atuais foram auditadas com QA estático. Política por categoria, aplicabilidade especializada, implementação e restore testado continuam ausentes |
| D-07 | Canal/ferramenta de suporte, cobertura e responsáveis | Operations + Product | capacidade, acesso, retenção e exercício | beta externa | Parcial; owner escolheu pontos externos distintos e o contrato operacional neutro foi preparado. Destinos, ferramenta, cobertura, responsáveis, retenção, exercícios e aceite operacional pendem |
| D-08 | SLO, RTO, RPO, alertas e capacidade | Operations + Architect + Product | baseline medido, risco, custo e restore/carga | beta externa | Parcial; M0 source-only concluído com QA `APPROVED_STATIC_ONLY`. Auditorias M1 registraram sete bloqueadores e o pacote owner-only M1P está pronto para escolha `D08-M1P:1/2/3`; nenhuma opção foi selecionada. M1/M2, baseline, metas, alertas, restore/carga, risco e custo continuam pendentes |
| D-09 | Provedor e contrato comercial Open Finance | Product + Architect + Privacy + Jurídico | cobertura, contrato, webhooks, consentimento, retenção, suporte e saída | SAAS-04 | Pendente; pesquisa, ficha eliminatória e contrato de ciclo de dados preparados. Pluggy comercial é somente candidato prioritário; Meu Pluggy fica fora do SaaS. Contrato, cobertura, DPA, consentimento, suporte, custo, saída e teste autorizado seguem abertos |
| D-10 | Gateway, oferta, planos, limites, preço e fiscal | Product + Finance/Jurídico + Architect | validação de oferta, contrato, fiscal, suporte e reconciliação | SAAS-05 | Pendente; capacidade, pesquisa, pacote owner-only e ficha eliminatória vendor-neutral preparados. Nenhum gateway, preço, plano, contrato, fiscal ou cobrança foi escolhido |
| D-11 | Política de cancelamento, arrependimento, estorno e inadimplência | Product + Jurídico + Support | texto, fluxo, entitlement e testes | SAAS-05 | Pendente; pesquisa oficial atual e contrato vendor-neutral foram aprovados apenas documentalmente. Política jurídica/financeira, fiscal, suporte, oferta e cobrança de 16/17 continuam abertas |
| D-12 | Conta oficial WhatsApp, opt-in e fornecedor Meta | Product + Architect + Privacy | conta/contrato oficial, templates, consentimento e suporte | SAAS-08 | Pendente; capacidade, pesquisa, pacote owner-only e contrato vendor-neutral preparados. Nenhuma conta/WABA/número/template, opt-in executável, parceiro ou mensagem foi criado |
| D-13 | OCR, transcrição/IA, formatos, limites, região e retenção de mídia | Architect + Security + Privacy | avaliação de fornecedor, antimalware, custo, dados, TTL e fallback | SAAS-08 | Pendente; pesquisa, pacote owner-only e ficha eliminatória de mídia preparados. Fornecedor, região, training, TTL, formatos/limites, scanner, custo e mídia real continuam abertos |
| D-14 | Domínio, marca final e disponibilidade jurídica/comercial | Product + Jurídico | pesquisa e decisão registrada | antes do lançamento público | Direção owner registrada; decisão final pendente. “Fôlego” é somente nome de trabalho até clearance Brand/Legal; nenhum domínio/marca foi registrado |
| D-15 | Necessidade e stack de aplicativo nativo | Product + UX + Architect | evidência da beta sobre PWA, notificações, biometria e distribuição | após beta PWA | Direção owner registrada; decisão final pendente. PWA-first continua válida; iPhone físico e gatilhos medidos precedem qualquer discovery/stack nativa |
| D-16 | Estratégia de analytics/telemetria e consentimentos aplicáveis | Product + Privacy + Security | métricas mínimas, fornecedor, minimização, retenção e opt-out quando aplicável | antes de ativar analytics | Pendente; capacidade auditada e pacote owner-only aprovado documentalmente. Telemetria técnica parcial não equivale a analytics; ativação/coleta continuam NO-GO |
| D-17 | Janela de compatibilidade e corte do legado | Architect + Data + QA + DevOps | ledger verificado, equivalência, rollback e story específica | após SAAS-01 | Pendente / NO-GO para corte; auditoria documental aprovada. Story específica, população/ledger, duas verificações completas e rollback/backup operacional continuam ausentes |
| D-18 | Go/no-go da beta externa | PO + QA + DevOps + Privacy/Operations | checklist integral, riscos aceitos e owners | lançamento da beta | Pendente / NO-GO; auditoria atual registra 0/35 itens obrigatórios fechados e nove bloqueadores high, sem dispensas |

## Responsabilidade de produto e desenvolvimento

Em 20/10/2026, Pedro declarou nesta conversa: “Eu sou o dono e desenvolvedor
do app.” Fica identificado como owner do produto e responsável pelo
desenvolvimento nas decisões e nos handoffs deste projeto. Em 21/10/2026,
Pedro indicou a **Lahai** como responsável formal pelo Fôlego e
`pedro.guts@gmail.com` como canal de atendimento sobre privacidade e dados.

## Evidência de decisão — D-01

- **Data/aprovador:** 21/10/2026, Pedro, owner do produto e desenvolvedor.
- **Fonte:** respostas diretas nesta conversa: “no nome da lahai” e
  “pedro.guts@gmail.com”.
- **Decisão do owner:** o Fôlego ficará formalmente em nome da Lahai e o canal
  de atendimento sobre privacidade e dados será `pedro.guts@gmail.com`.
- **Limite da evidência:** “Lahai” é a denominação informada pelo owner; este
  registro não presume razão social, CNPJ, endereço, representação legal ou
  enquadramento jurídico que não foram fornecidos e comprovados.
- **Pendências preservadas:** identificação cadastral completa da entidade,
  confirmação de sua responsabilidade como controladora/fornecedora nos textos
  aplicáveis e revisão Jurídico/Privacidade antes da beta externa.
- **Efeito no gate:** D-01 passa a **parcialmente resolvida**. A indicação da
  entidade e do canal permite continuar a preparar a documentação local, mas
  não libera beta externa, publicação, contratação, coleta de dados reais nem
  integração com fornecedor. Nenhum e-mail foi enviado.

## Evidência de decisão — D-02

- **Data/aprovador:** 20/10/2026, Pedro, owner do produto.
- **Fonte:** resposta direta nesta conversa à pergunta sobre quem poderá criar
  conta: “Qualquer pessoa, após uma beta por convite”.
- **Complemento direto do owner:** na mesma data, escolheu permitir menores
  e respondeu “16” à pergunta sobre a idade mínima de cadastro.
- **Decisão de produto:** começar com beta por convite e, posteriormente,
  permitir cadastro público. O produto não ficará restrito para sempre ao
  owner ou aos convidados atuais. Cadastro a partir de **16 anos**, incluindo
  usuários de 16 e 17 anos; menores de 16 ficam fora deste recorte.
- **Alternativas não escolhidas:** somente pessoas convidadas indefinidamente;
  somente o owner e os convidados atuais.
- **Pendências preservadas:** verificação da elegibilidade, tratamento de
  usuários de 16 e 17 anos e participação dos responsáveis, regras operacionais
  de emissão, expiração e revogação dos convites, textos/controles necessários,
  provedor de identidade e critérios do gate de lançamento. Não foram fixados
  data, quantidade de convites ou critérios de ampliação.
- **Efeito no gate:** estratégia de acesso e idade mínima estão decididas.
  A escolha do recorte não define por si só os controles técnicos ou jurídicos.
  D-02 permanece
  parcialmente aberto; esta escolha não autoriza publicação, envio de convites,
  contratação nem abertura pública imediata. SAAS-01 e os gates de
  identidade, privacidade, segurança e operação continuam necessários.

## Evidência de preparação — D-02, D-03 e D-04

- **Data:** 21/10/2026.
- **Artefato:**
  [SAAS-02-IDENTITY-DECISION-PACKET.md](./SAAS-02-IDENTITY-DECISION-PACKET.md).
- **Revisões:** Product/PO, Arquitetura de Identidade e Segurança/QA fizeram
  auditorias independentes somente leitura. Os três pareceres mantiveram a
  story em `Draft` e a beta externa em `NO-GO`.
- **Direção convergente:** adapter neutro, `account_id` canônico, nenhuma fusão
  por email, provisionamento fechado por convite, sessão opaca com revogação
  autoritativa e autenticação recente comprovada no servidor.
- **Recomendação arquitetural:** identidade gerenciada via OIDC, com Auth0 como
  primeiro candidato do spike; Better Auth + D1 é a alternativa
  autogerenciada. Nenhum provedor foi selecionado ou contratado.
- **Proteção 16/17:** a regra de produto foi transformada em casos verificáveis,
  mas não autoriza onboarding externo antes da análise Jurídico/Privacidade do
  ECA Digital, LGPD, aferição proporcional, configurações protetivas, textos e
  participação de responsáveis quando aplicável.
- **Baseline local anterior ao pacote:** lint, typecheck, 398/398 testes e build
  passaram; evidência em `qa/saas-02-decision-gate/`. Esse resultado não prova
  a SAAS-02 nem fecha a dependência SAAS-01.
- **Efeito no gate:** preparação documental em `GO`; D-02/D-03/D-04 continuam
  abertas. Implementação SAAS-02, sandbox, beta e cadastro público permanecem
  sem autorização até seus respectivos gates.

## Evidência de direção do owner — D-02, D-03, D-04 e D-07

- **Data/aprovador:** 30/10/2026, Pedro, owner do produto e desenvolvedor.
- **Fonte:** resposta contextual “autorizo” após a apresentação conjunta das
  opções recomendadas; interpretação explícita registrada antes da edição.
- **Registro versionado:**
  [OWNER-DIRECTION-DECISIONS-2026-10-30.md](./OWNER-DIRECTION-DECISIONS-2026-10-30.md).
- **Escolhas:** `D-02: 1`, emissão/reemissão exclusiva de Pedro na primeira
  beta; `D-03: 1`, direção OIDC gerenciada; `D-04: 1`, proteção adicional
  obrigatória nas ações sensíveis; `D-07: 2`, pontos externos distintos para
  suporte e privacidade, com encaminhamento controlado e incidente interno
  restrito.
- **Efeito no gate:** as preferências do owner deixam de estar pendentes, mas
  os quatro itens permanecem **parciais**. Refinamento documental pode avançar
  com essas direções; parâmetros, contratos, capacidade, evidência e aprovações
  especializadas continuam obrigatórios.
- **Limite:** nenhuma escolha autoriza implementação, spike/sandbox, criação de
  conta, credencial, mailbox ou canal, contratação, envio, dados reais,
  publicação, beta ou cadastro público. Correção posterior do owner reabre e
  versiona o item; silêncio não amplia o aceite.

## Evidência atualizada de preparação — D-02, D-03 e D-04

- **Data:** 31/10/2026.
- **Capacidade local:** `qa/SAAS-D02-D04-IDENTITY-CAPABILITY-REVIEW.md`,
  SHA-256 `38c0f77cec7f109c0b128730b0424ed809c37389f318ec52b65fdecbe63c9352`;
  veredito `NO_GO_FOR_SAAS02_IMPLEMENTATION / D02_D03_D04_PARTIAL`.
  Aceite formal: 0/12 ACs completos; sete parciais e cinco ausentes.
- **Pesquisa oficial OIDC:** `qa/SAAS-D03-OIDC-MANAGED-OFFICIAL-RESEARCH.md`,
  SHA-256 `e6aea1b66b21a59e27b5d71223d26d7a65fe8ca16eeeec3d0084c9fa4e881f6a`.
  Auth0 permanece primeiro candidato de avaliação; Clerk permanece comparador,
  com linking automático por email e maturidade de reverification como gaps
  eliminatórios até prova. Nenhum fornecedor foi selecionado.
- **Pesquisa oficial 16/17:**
  `qa/SAAS-D02-AGE-ELIGIBILITY-OFFICIAL-RESEARCH.md`, SHA-256
  `a0b24641b6e184d25fa7e22de92b896944ef1758252ac730e9ffdff4816706a8`.
  A publicação ANPD de 28/10/2026 sobre fornecedores foi distinguida das
  orientações sobre métodos de aferição etária; o gate Jurídico/Privacidade
  continua aberto e o relatório não é parecer jurídico.
- **QA consolidada:** `qa/SAAS-D02-D04-RESEARCH-AND-CAPABILITY-QA-REVIEW.md`,
  SHA-256 `c9bb748f9d30833b1cb4188d11c5faf6df5867401e5e39fa8db6d88cb3a905b9`;
  `APPROVED` apenas no escopo documental, após fechar Q01.
- **Pacote owner-only:**
  `qa/SAAS-D02-D04-OWNER-DIRECTION-PACKET-2026-10-31.md`, SHA-256
  `0f844828c89fc59ec6ef497fbfc55438dffe8a24905448612e71967f568f3e0c`,
  com recomendações `D02-E:1; D03-P:1; D04-M:1`.
- **QA do pacote:**
  `qa/SAAS-D02-D04-OWNER-DIRECTION-PACKET-2026-10-31-QA-REVIEW.md`, SHA-256
  `91368bd3dbd9de283a94cdfd35c16473eb687edeca9c4bd21d901b23822a5eb6`;
  aprovado somente para direção do owner.
- **Resposta do owner:** em 31/10/2026, Pedro respondeu “autorizo” após a
  interpretação explícita `D02-E:1; D03-P:1; D04-M:1`, limitada ao refinamento
  documental. Recibo versionado em
  `SAAS-D02-D04-OWNER-DIRECTION-RECEIPT-2026-10-31.md`, SHA-256
  `42c04adadf396a623b99c0f15ca9379dfdf2438945ce8e9116f3756baf64e5a0`.
- **Refinamentos autorizados:** política de sequência etária
  `qa/SAAS-D02-AGE-ROLLOUT-POLICY-PROPOSAL-2026-10-31.md`, SHA-256
  `71b48b04bf469410b271540e33e65a6354878376455486b4259c50cf3f615239`;
  dossiê Auth0 `qa/SAAS-D03-AUTH0-DOCUMENTARY-DOSSIER-2026-10-31.md`, SHA-256
  `bfe5ef041f39201136664460f2a7f99bd079964e739e3fe20875235e0cbe36c9`;
  proposta passkey/recovery
  `qa/SAAS-D04-PASSKEY-RECOVERY-POLICY-PROPOSAL-2026-10-31.md`, SHA-256
  `154e4401e2bad0d872c1dcc2f22e73386bb42fb6ead60ce97adb245aa5e13cda`.
- **QA independente:**
  `qa/SAAS-D02-D04-AUTHORIZED-REFINEMENT-QA-REVIEW-2026-10-31.md`, SHA-256
  `8222c7b17ebef93905a80ad19bbd41ed45671fdcb8e5cbcaee10c818170132bc`;
  Q01–Q03 fechados e veredito `APPROVED_DOCUMENTARY_ONLY`.
- **Limites:** a resposta não autoriza conta, sandbox, credencial, SDK/spike,
  contrato, convite real, implementação, publicação ou beta. D-02/D-03/D-04
  continuam parciais; SAAS-02 permanece `Draft / NO-GO` e a dependência
  SAAS-01 segue aberta.

## Evidência atualizada de capacidade — D-06 e D-07

- **Data:** 31/10/2026.
- **D-06:**
  `qa/SAAS-D06-RETENTION-DELETION-RESTORE-CAPABILITY-REVIEW-2026-10-31.md`,
  SHA-256
  `087ce85a39471d0b3187dae7675ffe1c9d2f761f106f48eee59932f6fd55ec24`.
  O levantamento revalidou 38/38 categorias, 11 tabelas e três migrations,
  mas encontrou zero entidades físicas e zero rotas de privacidade. Não há
  implementação/prova completa de exclusão por categoria ou de não
  reintrodução de conta excluída após restore.
- **D-07:**
  `qa/SAAS-D07-SUPPORT-OPERATIONS-CAPABILITY-REVIEW-2026-10-31.md`, SHA-256
  `14193ff2f6965ab22c1842160e944804bb774ed154a4178ce92f77ca8688e2e4`.
  A direção `D-07:2` foi preservada. Das 12 dimensões, nove são apenas
  documentais, três têm primitivas parciais e zero possuem capacidade
  operacional comprovada/aceita.
- **QA independente:**
  `qa/SAAS-D06-D07-CAPABILITY-REFRESH-QA-REVIEW-2026-10-31.md`, SHA-256
  `0761289706520caaed31aefd1ea581fdcef2a6a839b4f49be56cd690478e7691`;
  veredito `APPROVED_STATIC_ONLY`, com zero must-fix.
- **Pesquisa oficial D-06:**
  `qa/SAAS-D06-BRAZIL-RETENTION-DELETION-OFFICIAL-RESEARCH-2026-10-31.md`,
  SHA-256
  `3f94a050a939cb97bc16ebdc505edc01eb684144be872e1aaa07d88843828117`.
  Vinte temas foram confrontados com 13 fontes oficiais; prazos específicos
  foram separados de backup/restore e nenhuma duração geral foi inferida.
  ECA Digital e atos de 2026 entram na revisão futura de 16/17, sem parecer de
  aplicabilidade emitido.
- **Contrato operacional D-07:**
  `qa/SAAS-D07-SUPPORT-OPERATING-CONTRACT-PROPOSAL-2026-10-31.md`, SHA-256
  `c914d9baa069bc16df6edb039eec88590887c64ea8b7e394101b74b354d8a7da`.
  Oito exercícios e cinco gates foram especificados sem escolher endereço,
  ferramenta, SLA ou prazo.
- **QA das propostas:**
  `qa/SAAS-D06-D07-PROPOSALS-QA-REVIEW-2026-10-31.md`, SHA-256
  `f8f2e6e2ac6b1074a48aba42f6184366b85b5c2baa62471801b73dae5ce0d88c`;
  `APPROVED_STATIC_ONLY`, zero must-fix. Consolidação e aplicabilidade das
  fontes continuam sob Jurídico/Privacidade.
- **Limites:** nenhuma auditoria executou banco, exclusão, restore, runtime,
  canal, mailbox, ferramenta, mensagem ou dado real. D-06 continua Pendente,
  D-07 continua Parcial, SAAS-03 continua Draft e a beta permanece `NO-GO`.

## Evidência de preparação — D-05

- **Data:** 30/10/2026.
- **Auditoria técnica:**
  `qa/SAAS-D05-DATABASE-CAPABILITY-REVIEW.md`, SHA-256
  `debbe3e43b7b2d1b76f93b654df94c8023fcefa23697d84848bca3305c3ad19c`.
- **Revisão QA independente:**
  `qa/SAAS-D05-DATABASE-CAPABILITY-QA-REVIEW.md`, SHA-256
  `3259f7c3c4901a0770ab82f60332c88a13a434df3d9579994495b3a74e672bd3`;
  veredito `APPROVED_CAPABILITY_AUDIT_BENCHMARK_REQUIRED`, sem `must-fix` no
  recorte documental.
- **Pesquisa oficial atual:**
  `qa/SAAS-D05-OFFICIAL-PLATFORM-RESEARCH.md`, SHA-256
  `052c31e8ca198869893d9e4eddda75345bdf7db5f1d920e3ecc5e672857012ae`;
  D1 como baseline e PostgreSQL gerenciado via Hyperdrive como família de
  comparação, usando Supabase e Neon apenas como representantes não escolhidos.
- **QA da pesquisa:**
  `qa/SAAS-D05-OFFICIAL-PLATFORM-RESEARCH-QA-REVIEW.md`, SHA-256
  `3be7a94a69240a9b904c94f12de3258b389cc53b22ac6168db0ef9a3356fe31e`;
  veredito `APPROVED_OFFICIAL_FACTS_BENCHMARK_REQUIRED`, com revalidação futura
  obrigatória de preços, planos, SLA, termos, regiões e limites mutáveis.
- **Pacote de decisão B0+B1:**
  `qa/SAAS-D05-BENCHMARK-AUTHORIZATION-PACKET.md`, SHA-256
  `f941f982046ba0036dc164176827c715c719b6adc24f11551aec167bbcbf7acf`;
  pronto para o owner escolher apenas a preparação local desconectada.
- **QA do pacote B0+B1:**
  `qa/SAAS-D05-BENCHMARK-PACKET-QA-REVIEW.md`, SHA-256
  `173457ebb8e3100f5b468c9894fa036c13229950e21aaff23fffde2bc17dc8cc`;
  veredito `APPROVED_FOR_OWNER_B0_B1_DECISION_ONLY`, sem `must-fix` para
  apresentação e sem autorização de implementação/execução.
- **Capacidade atual inventariada:** 11 tabelas, três migrations, CAS, efeito
  financeiro em batch, receipts, sidecar de protocolo, ledger/fences de
  migração, rate limit durável e telemetria técnica delimitada. Evidência H6 é
  local e sintética; não prova capacidade, custo, consistência regional ou DR
  de produção.
- **Efeito no gate:** D-05 continua **pendente** antes de escala/beta paga. Os
  fatos oficiais necessários para enquadrar a comparação foram coletados, mas
  não substituem workload aprovado, adapter equivalente, benchmark, custo total
  reproduzível, migration/rollback e DR/saída exercitados. O
  trabalho D1 local já autorizado pode continuar, mas não equivale a aprovar
  D1 para escala. A escolha exige candidato nominal, fatos oficiais datados,
  benchmark equivalente, custo reproduzível, plano de migration/rollback e DR
  exercitado.
- **Limite:** houve somente leitura de documentação pública oficial. Nenhum
  banco, migration, benchmark, conta/ambiente de provedor, contratação ou dado
  real foi executado/autorizado por essa preparação.

## Evidência de autorização e entrega estática — D-05/B0+B1 e D-08/M0

- **Data/aprovador:** 31/10/2026, Pedro, owner do produto e desenvolvedor.
- **Fonte:** resposta direta “autorizo” após a coordenação delimitar em conjunto
  `D-08/M0` e `D-05/B0+B1` como preparação source-only/static-only.
- **Escopo autorizado:** criar stories e fontes import-inert, contratos,
  adapters por portas injetadas, fixtures, schemas, protocolos e fontes de
  testes; revisão local estática por especialistas e QA.
- **D-08/M0:** a story
  `docs/stories/SAAS-06-D08-M0.story.md` terminou `Done` somente como
  `SOURCE_PREPARED_NOT_EXECUTED / APPROVED_STATIC_ONLY`. O parecer final é
  `qa/SAAS-06-D08-M0-FIXES-QA-REVIEW.md`, SHA-256
  `fbc8d953c5c1a88ca126069af3cce564f47b0567d6137e6389e4c3848fee1cf8`.
- **D-05/B0+B1:** a story `docs/stories/SAAS-D05-BENCHMARK.story.md` terminou
  `Done` somente como `SOURCE_PREPARED_NOT_EXECUTED / APPROVED_STATIC_ONLY`.
  O manifesto final é
  `qa/saas-d05-benchmark-preparation/source-manifest.json`, SHA-256
  `99c645b341642fdce97378a6e6bde566d73e318fd4db0da24c93b2430408a9f7`;
  o QA final é `qa/SAAS-D05-B01-FINAL-FIXES-QA-REVIEW.md`, SHA-256
  `8595ee717718f94c79594165c17fbe2cf6860e6c59bacb5381503f190ec68c3e`.
- **Correções relevantes:** a revisão independente rejeitou versões
  intermediárias e exigiu autoridade server-side, isolamento A/B, shadow e
  receipts coerentes, oráculos por tentativa, schema sem falso verde,
  recomposição de bytes/hash, cópias congeladas antes de `await`, mapeamento
  explícito de rows SQL, verdade de commit separada do cleanup, replay/pruning
  com cardinalidade exata e fence D1 com `RETURNING`. A aprovação final está
  vinculada aos hashes acima; pareceres anteriores permanecem históricos.
- **Não executado:** lint, typecheck, testes, build, imports, SQL, banco, rede,
  provider, credenciais, benchmark, carga, backup/restore, browser ou app.
  A ausência é uma restrição autorizada da fase, não PASS nem waiver.
- **Efeito nos gates:** os recortes de preparação D-08/M0 e D-05/B0+B1 estão
  encerrados. D-08 operacional, SAAS-06, D-05, B2/B3/B4, baseline, SLO/RTO/RPO,
  decisão de banco, migração, DR e beta continuam abertos e exigem novas
  autorizações concretas.

## Evidência de preparação de decisão — D-08/M1P

- **Data:** 31/10/2026.
- **Auditoria Architecture:**
  `qa/SAAS-06-D08-M1-ARCHITECTURE-READINESS-AUDIT-2026-10-31.md`, SHA-256
  `eb34e172562ca1e9395a58e331ffb5ec540ffcf9239e48ceb4009b738aa578b8`;
  veredito `NEEDS_WORK`, com sete bloqueadores para um pacote executável.
- **Auditoria Operations:**
  `qa/SAAS-06-D08-M1-OPERATIONS-READINESS-AUDIT-2026-10-31.md`, SHA-256
  `fb1491049f03d8c659560d0392921b3fe335c04ee3c7c4b5ed18df7c5a4833cb`;
  veredito `NEEDS_WORK`, incluindo conflito dos gates globais, contenção,
  supervisor, receipts, toolchain e cleanup ainda não congelados.
- **Pacote owner-only:**
  `qa/SAAS-06-D08-M1-SOURCE-PREPARATION-OWNER-DIRECTION-PACKET-2026-10-31.md`,
  SHA-256
  `4072b11b95963e5a4086e8d645d27e71e6882bc3c40059031827899daa6f0079`;
  oferece `D08-M1P:1` para autorizar somente uma substory e fontes import-inert,
  `D08-M1P:2` para deferir e `D08-M1P:3` para pedir refino.
- **QA do pacote:**
  `qa/SAAS-06-D08-M1-SOURCE-PREPARATION-PACKET-QA-REVIEW-2026-10-31.md`,
  SHA-256
  `1794620054846330cae42773d9a3edc1e693fb827b3db9223ce08fcee411f80c`;
  veredito `APPROVED_FOR_OWNER_DIRECTION_ONLY`, zero must-fix.
- **Estado:** escolha owner pendente. “Autorizo” genérico não seleciona opção.
  M1 executável permanece `NOT READY`; nenhuma fonte M1P, story, ambiente,
  comando, import, teste, build, package/CI, dado real ou execução foi
  autorizado por esta preparação.

## Evidência de preparação — D-09

- **Data:** 30–31/10/2026.
- **Pesquisa/capacidade:**
  `qa/SAAS-D09-OPEN-FINANCE-CAPABILITY-AND-OFFICIAL-RESEARCH.md`, SHA-256
  `bd6c75c423e047214ba70846edfb845a4bc26af4a2b3641a3ae9c344205533ad`;
  veredito `DIRECTION_READY_ONLY_COMMERCIAL_GATE_OPEN`.
- **QA independente:**
  `qa/SAAS-D09-OPEN-FINANCE-RESEARCH-QA-REVIEW.md`, SHA-256
  `3c1e6612c817e55362fac3fdb2cc117900b5e70dc0793413988d4c9e5bef60fc`;
  veredito `APPROVED_DIRECTION_PACKET_ONLY`.
- **Direção recomendada:** avaliar a Pluggy comercial como candidata
  prioritária, sem seleção, contratação ou teste. A conta pessoal Meu Pluggy e
  seu allowlist não servem como integração SaaS multiusuário.
- **Limites:** não houve acesso à conta, credenciais, API autenticada,
  autorização de bancos ou comprovação de cobertura de Inter, Banco do Brasil,
  Nubank ou instituições futuras. DPA, contrato, cobertura vigente, integridade
  de webhooks, consentimento/revogação, retenção/exclusão, suporte/SLA, custo e
  saída continuam pendentes.
- **Efeito no gate:** D-09 continua aberto e SAAS-04 permanece `Backlog/NO-GO`.
  O pacote permite somente decisão futura de direção comercial.
- **Ficha eliminatória comercial:**
  `qa/SAAS-D09-COMMERCIAL-OPEN-FINANCE-PROVIDER-DOSSIER-2026-10-31.md`,
  SHA-256
  `d766ed8b2db21c77d9b6957abc7e6f90d31b5e7f1e228476c1782e3bd67e55fc`.
  Foram definidos 18 critérios, 17 fontes oficiais, seis células nominais
  Inter/BB/Nubank por ambiente e 21 ensaios futuros; zero critérios/células
  receberam aceite operacional.
- **Contrato de ciclo de dados:**
  `qa/SAAS-D09-CONSENT-WEBHOOK-DATA-LIFECYCLE-CONTRACT-PROPOSAL-2026-10-31.md`,
  SHA-256
  `7a7f4ad235dad70e6ad8fa6485f293b954fcfded505a48a65b13962763a85bbe`.
  O contrato vendor-neutral contém 48 cenários futuros, oito gates e 15 grupos
  de incógnitas, mantendo pausa/remoção/revogação e consentimento/saúde do
  provider como estados distintos.
- **QA independente:**
  `qa/SAAS-D09-DOSSIER-AND-CONTRACT-QA-REVIEW-2026-10-31.md`, SHA-256
  `297847418f7384a17733fa4800e1439d4f3abbd997907a3823834795b171d810`;
  `PASS / APPROVED_DOCUMENTARY_PACKET_ONLY`, zero must-fix. Nenhuma cobertura,
  conta, sandbox, provider, consentimento ou conexão real foi comprovada.

## Evidência de preparação — D-10 e D-11

- **Data:** 31/10/2026.
- **Capacidade local:** `qa/SAAS-D10-D11-BILLING-CAPABILITY-REVIEW.md`,
  SHA-256 `d3a1026d3a71702bb30884e88db07c2b445b2a004bdb145dfefd624fedaabfc5`;
  veredito `CAPABILITY_AUDITED_DECISIONS_REQUIRED`. A auditoria encontrou 0/12
  ACs completos e nenhuma implementação de entitlement, provider port,
  webhook/inbox, reconciliação, CLI ou UI de billing.
- **Pesquisa oficial:** `qa/SAAS-D10-D11-OFFICIAL-BILLING-RESEARCH.md`,
  SHA-256 `9c0432ecd31bd4bf9b22b19ac56056fd5140868b3256c8eed255d682a7f24bfe`;
  Stripe Brasil, Mercado Pago e Pagar.me/Stone foram analisados somente como
  candidatos representativos, com fatos datados e sem seleção.
- **Prontidão de produto:**
  `qa/SAAS-D10-D11-PRODUCT-DECISION-READINESS.md`, SHA-256
  `0c4e09786d3cf271e27e96e5eee4ca85015dc8ab939fef104bbd43868d5fef02`;
  veredito `DECISION_PACKET_INPUTS_READY_OWNER_DIRECTION_ONLY`.
- **Pacote de decisão corrigido:**
  `qa/SAAS-D10-D11-OWNER-DIRECTION-PACKET.md`, SHA-256
  `77397f1ff881486a9c5946432fd58fdffbaa34250890c190784b38f372e45c4e`.
- **QA final do pacote:**
  `qa/SAAS-D10-D11-OWNER-DIRECTION-PACKET-FIXES-QA-REVIEW.md`, SHA-256
  `915958b4f51a807e8ed12c49a3b1406b6e638101e5c17ca5662b5e777a6e4cd3`;
  veredito `APPROVED_FOR_OWNER_DIRECTION_ONLY`. O QA exigiu que nenhuma opção
  dispense validação de oferta, use cobrança real como pesquisa inicial ou
  pule sandbox/staging/piloto pago controlado.
- **Direções recomendadas:** beta manual gratuita → validação sem transação →
  piloto pago pequeno por convite; um plano inicial; sem trial/cupom; rollout
  gradual. As seis escolhas owner-only permanecem pendentes de resposta.
- **Gates preservados:** preço, limites, fornecedor, contrato, DPA, fiscal/nota,
  cancelamento, arrependimento, reembolso, estorno, chargeback, inadimplência,
  suporte, cobrança de pessoas de 16–17 anos, sandbox, staging, piloto pago e
  produção exigem aprovações/autorizações próprias.
- **Pesquisa oficial específica D-11:**
  `qa/SAAS-D11-BRAZIL-CANCELLATION-REFUND-OFFICIAL-RESEARCH-2026-10-31.md`,
  SHA-256
  `ecfea02e748af5101060757ef975e2006287fef70c6ac8f202336db1d42016ce`.
  Dez fontes e dez temas distinguem contratação remota, arrependimento,
  cancelamento, devolução, contestação e 16/17. O Decreto 13.135/2026 foi
  registrado como publicado e em vacância em 31/10, com vigência calculada em
  02/11; enquadramento do Fôlego não foi presumido.
- **Contrato proposto D-11:**
  `qa/SAAS-D11-CANCELLATION-REFUND-POLICY-CONTRACT-PROPOSAL-2026-10-31.md`,
  SHA-256
  `1819181e846fe56355c9f18b993ed23cd5022470322a68f54985ea675ec368a8`.
  O desenho vendor-neutral mantém estados financeiros separados, entitlement
  server-side, CLI first, concorrência/idempotência e 20 cenários futuros.
- **QA independente:**
  `qa/SAAS-D11-RESEARCH-AND-CONTRACT-QA-REVIEW-2026-10-31.md`, SHA-256
  `0e392d97cd1df31ca13c89ce515d364fcad1f013d3f22ad27dbba89dd5723625`;
  `APPROVED_DOCUMENTARY_ONLY / PASS`, zero must-fix. Vigência, consolidação e
  aplicabilidade devem ser revalidadas no gate que consumir a regra.
- **Ficha eliminatória D-10:**
  `qa/SAAS-D10-BILLING-PROVIDER-ELIMINATION-DOSSIER-2026-10-31.md`, SHA-256
  `1e5898c2d3207770e71a00c3ab1efe6141e3fe7f541bf8188bc2faf46dbd94c4`.
  O dossiê compara três candidatos em 24 critérios/72 células e define 30
  ensaios futuros. Stripe é somente o primeiro candidato documental; Mercado
  Pago e Pagar.me/Stone permanecem comparáveis.
- **QA da ficha:**
  `qa/SAAS-D10-BILLING-PROVIDER-ELIMINATION-DOSSIER-QA-REVIEW-2026-10-31.md`,
  SHA-256
  `24429cc95a7c816c8b78cf574e213ea878aebb41644572922ea241cef4fb3e62`;
  `APPROVED_DOCUMENTARY_ONLY / PASS`, zero must-fix. Nenhum critério recebeu
  PASS operacional e nenhum ensaio/provider foi executado.
- **Efeito:** D-10 e D-11 continuam abertos; SAAS-05 permanece
  `Backlog / NO-GO`. Nenhuma conta, gateway, produto/preço, checkout, cobrança,
  implementação ou dado real foi criado ou utilizado.

## Evidência de preparação — D-12 e D-13

- **Data:** 31/10/2026.
- **Capacidade local:**
  `qa/SAAS-D12-D13-WHATSAPP-CAPABILITY-REVIEW.md`, SHA-256
  `77934fad3f6d55485f3328cf6f3347c68e6202271e1103fc0656ee1dda4e8e65`;
  veredito `CAPABILITY_AUDITED_DECISIONS_REQUIRED / NEEDS_WORK`. A auditoria
  encontrou 0/14 ACs completos e nenhuma capacidade específica de WhatsApp no
  código atual.
- **Pesquisa oficial Meta:** `qa/SAAS-D12-META-OFFICIAL-RESEARCH.md`, SHA-256
  `80b7aef2de318fa0f4460328f9a7d82f50b87dee76a7f02be1379ce9c84ea4d1`;
  veredito `OFFICIAL_FACTS_COLLECTED_COMMERCIAL_PRIVACY_GATE_REQUIRED`.
- **Pesquisa oficial de mídia/processadores:**
  `qa/SAAS-D13-MEDIA-PROCESSOR-OFFICIAL-RESEARCH.md`, SHA-256
  `2028f436ea118e71b8ba5a8aa7a49adf738f91df95315cc9c83575661dead9c8`;
  veredito `OFFICIAL_FACTS_COLLECTED_PROCESSOR_GATE_REQUIRED`. OCR,
  transcrição e LLM foram mantidos como portas separadas; MIME, magic bytes e
  antimalware isolados não constituem prova de arquivo seguro.
- **Pacote owner-only corrigido:**
  `qa/SAAS-D12-D13-OWNER-DIRECTION-PACKET.md`, SHA-256
  `44f70a1241d498f686b44bf36a58007def2b70fce0f12f9558a004241f85584d`.
- **QA final:**
  `qa/SAAS-D12-D13-OWNER-DIRECTION-PACKET-FIXES-QA-REVIEW.md`, SHA-256
  `ff21b2df75b284d59e74541d2fc2702f8339640108c3c800ec4f33f883ecd6d8`;
  veredito `APPROVED_FOR_OWNER_DIRECTION_ONLY`. O QA removeu a alternativa que
  permitia mídia no primeiro piloto; todas as rotas agora exigem G6 texto-only
  concluído antes de G7 mídia.
- **Gates preservados:** Cloud API/partner, WABA/número, contrato, templates,
  opt-in/base aplicável, DPA/suboperadores/região, suporte/custo, formatos,
  limites, TTL, quarentena/scan, OCR/transcrição/IA, training/retention, sandbox,
  staging, mensagens e mídia reais exigem decisões e autorizações próprias.
- **Efeito:** D-12 e D-13 continuam abertos; SAAS-08 permanece
  `Backlog / NO-GO`. As seis escolhas owner-only permanecem pendentes. Nenhuma
  conta, credencial, configuração, aceite, mensagem, mídia ou processador foi
  utilizado.
- **Contrato D-12:**
  `qa/SAAS-D12-OFFICIAL-WHATSAPP-CHANNEL-CONTRACT-PROPOSAL-2026-10-31.md`,
  SHA-256
  `0b7512f678e218afe6401f3731d9b5f1409ce2f12f66826358f26ed873c1fc55`.
  O contrato contém 22 cláusulas, 60 cenários futuros, 14 operações CLI,
  oito exit codes/gates e 16 grupos de incógnitas. Fontes Meta bloqueadas por
  `429`/login permanecem `UNVERIFIED_CURRENT`.
- **Ficha D-13:**
  `qa/SAAS-D13-MEDIA-PROCESSING-ELIMINATION-DOSSIER-2026-10-31.md`, SHA-256
  `d722af6b0633db68bb8693e46cdd24cc1f9817ecb87ae13ec680de23c2c64c63`.
  Foram definidos 36 critérios para quatro famílias/144 células e 48 cenários
  futuros; nenhuma família, provider, modelo, scanner ou parâmetro foi aceito.
- **QA independente:**
  `qa/SAAS-D12-D13-CONTRACTS-QA-REVIEW-2026-10-31.md`, SHA-256
  `cc699ae92b899a6371b093e32027315124c38eb576721d9eab0fc2a711798f92`;
  `PASS / APPROVED_DOCUMENTARY_ONLY`, zero must-fix. G6 texto-only continua
  obrigatório antes de G7 por família e D12-A–D13-B seguem pendentes.

## Evidência de preparação — D-14 e D-15

- **Data:** 31/10/2026.
- **Pesquisa oficial de marca/domínio:**
  `qa/SAAS-D14-BRAND-DOMAIN-OFFICIAL-RESEARCH.md`, SHA-256
  `abc54ec3a63303be260e4cb42d7b277376b6291dca56cfafc1e72becfaea1de4`;
  veredito `NAMING_RISK_SNAPSHOT_COLLECTED_LEGAL_COMMERCIAL_GATE_REQUIRED`.
  A busca oficial retornou 35 ocorrências para `FOLEGO/FÔLEGO`, inclusive
  registro ativo na classe 36 ligado a crédito/empréstimos; variantes diretas
  de domínio aparecem ocupadas. O snapshot não constitui parecer jurídico nem
  prova registrabilidade/impedimento.
- **Capacidade PWA/nativo:** `qa/SAAS-D15-NATIVE-APP-CAPABILITY-REVIEW.md`,
  SHA-256 `50d7369b6f55696c17b9ed3411cb310e3285950f2276af805cd62dfcbe3168c6`;
  veredito `PWA_FIRST_REMAINS_VALID_NATIVE_EVIDENCE_REQUIRED / NEEDS_WORK`.
  WebKit/headless não prova instalação, sessão, offline, atualização ou troca
  de conta em iPhone físico; push, biometria nativa, share/background, secure
  storage e lojas não estão implementados.
- **Prontidão de produto:**
  `qa/SAAS-D14-D15-PRODUCT-DECISION-READINESS.md`, SHA-256
  `fce94aac242c45bfa43beef6540e59e32ba69c77a932b2288a017ee22d29213a`;
  veredito `DECISION_PACKET_INPUTS_READY_OWNER_DIRECTION_ONLY`.
- **Pacote owner-only:** `qa/SAAS-D14-D15-OWNER-DIRECTION-PACKET.md`, SHA-256
  `707d2256f74ccd669f8845a9c505b60261e3d6962aa23ec703d6973457ea9a28`;
  veredito `DECISION_READY_OWNER_DIRECTION_ONLY`.
- **QA independente:** `qa/SAAS-D14-D15-OWNER-DIRECTION-PACKET-QA-REVIEW.md`,
  SHA-256 `612ded8e22bd3970e9fd938591502cfe6286486c985580fb64bce7b3abf13798`;
  veredito `APPROVED_FOR_OWNER_DIRECTION_ONLY`.
- **Direção recomendada:** manter “Fôlego” como codinome/nome de trabalho até
  clearance Brand/Legal e alternativas; não comprar/registrar antes do gate.
  Manter PWA-first, validar em iPhone físico e iniciar discovery nativa somente
  se métricas/jornadas mostrarem limitação crítica; nenhum framework/plataforma
  é escolhido agora.
- **Direção do owner registrada:** `qa/SAAS-D14-D15-OWNER-DIRECTION-RECEIPT.md`,
  SHA-256 `298fc6624974349b024e01add5898689432d228e24c382896ba68a8bf7d9ba73`.
  Pedro autorizou a recomendação combinada
  `D14-A:1; D14-B:1; D14-C:1; D15-A:1; D15-B:1`. A autorização é apenas de
  direção e não amplia as fronteiras operacionais do pacote.
- **Efeito:** D-14/D-15 continuam pendentes e a beta externa permanece
  `NO-GO`. Nenhum registro, reserva, compra, contato, conta Apple/Google,
  dispositivo ou app nativo foi criado ou utilizado.

## Evidência de preparação — D-16

- **Auditoria de capacidade e decisão:**
  `qa/SAAS-D16-ANALYTICS-CAPABILITY-AND-DECISION-READINESS.md`, SHA-256
  `668e6f73f7dc7dd8e9bdd8173e90ddb61243b3b87372111f63b132d5dfb0f436`;
  veredito `CAPABILITY_AUDITED_OWNER_DIRECTION_ONLY / D16_OPEN /
  ACTIVATION_NO_GO`.
- **QA independente da auditoria:**
  `qa/SAAS-D16-ANALYTICS-CAPABILITY-AND-DECISION-READINESS-QA-REVIEW.md`,
  SHA-256 `85c3ff472294f234d42ecf8df7f24987da8d2dbb9afa7d4fc726b7d0185985b8`;
  `APPROVED` exclusivamente documental/estático, sem must-fix.
- **Pacote owner-only:** `qa/SAAS-D16-OWNER-DIRECTION-PACKET.md`, SHA-256
  `12787e788e0d6749e23e389b39d9dfe635d1345ef010cc533227bd58ef5222f6`.
  Recomendação `D16:1`: primeira beta sem analytics opcional de produto/
  marketing e desenho/revisão da telemetria técnica mínima necessária.
- **QA do pacote:** `qa/SAAS-D16-OWNER-DIRECTION-PACKET-QA-REVIEW.md`, SHA-256
  `64cc8e92800a5c91a907db3f6bd21a545bd2ab1a728bb25eb304927c3a5e7aaf`;
  aprovado somente para direção do owner.
- **Limites:** a telemetria técnica local é sanitizada em fonte, mas não prova
  entrega durável, TTL, purge, host capture, consentimento/opt-out, analytics
  de produto, fornecedor ou baseline. Nenhuma opção autoriza provider, conta,
  coleta, finalidade/base, retenção, meta ou ativação. D-16 aguarda escolha do
  owner e gates Product + Privacy + Security + Operations + QA.

## Evidência de preparação — D-17

- **Auditoria de prontidão:**
  `qa/SAAS-D17-LEGACY-COMPATIBILITY-CUT-READINESS.md`, SHA-256
  `b74e619527d87b5ef80fd414ceeae09295235859af202765c74a0b78cbb46849`;
  veredito `NO_GO_FOR_LEGACY_CUTOVER / D17_OPEN`.
- **QA independente:**
  `qa/SAAS-D17-LEGACY-COMPATIBILITY-CUT-READINESS-QA-REVIEW.md`, SHA-256
  `6e2dff37367aeb0f031c6cb99dcbd2840f3f4d71a36b145e32d3431830f09032`;
  veredito `APPROVED_DOCUMENTARY_ONLY`, sem must-fix documental.
- **Efeito:** a compatibilidade permanece ativa e M5/corte não pode começar.
  Faltam conclusão da SAAS-01, story específica, início/janela M3 observados em
  staging, população esperada e ledger integral, duas verificações completas
  consecutivas, rollback exercitado e backup independente com QA/DevOps.
  Evidência histórica/local não foi promovida a prova operacional atual.

## Evidência de preparação — D-18

- **Auditoria QA de go/no-go:**
  `qa/SAAS-D18-EXTERNAL-BETA-GO-NO-READINESS.md`, SHA-256
  `afbee2dc1f5a83759bf8a32dc1f61855fec9bda38d2cf32f131e5da8a04d2b8a`;
  veredito `NEEDS_WORK / NO-GO`.
- **Contagem reproduzível:** 0/35 itens obrigatórios fechados; os sete itens do
  Gate 6 são condicionais à inclusão das integrações e não viraram PASS/N/A por
  silêncio. A lista bruta permanece 0/42.
- **Bloqueadores:** fundação/observabilidade, identidade/recovery, privacidade e
  direitos, backup/DR, baseline/SLO/capacidade, suporte/incidente, iPhone físico,
  release candidato e autoridade operacional. Foram registrados nove
  bloqueadores `high`, sem waiver.
- **Efeito:** D-18 continua pendente e a beta externa permanece `NO-GO`. Não
  houve deploy, publicação, convite, dado real ou ação externa.

## Evidência de decisão — D-B1, D-B2 e D-B3 da SAAS-01

- **Data/aprovador:** 30/10/2026, Pedro, owner do produto e desenvolvedor.
- **Fonte:** autorização direta nesta conversa às recomendações combinadas.
- **D-B1:** Ed25519 detached e com separação de domínio; a chave privada deve
  permanecer offline e não integra o runtime.
- **D-B2:** trust root público instalado fora do repositório, root-owned e
  read-only; instalação, rotação e antirollback ainda precisam de gate próprio.
- **D-B3:** helper nativo mínimo, auditado, assinado e descriptor-relative;
  nenhuma API genérica de path, shell, rede, signer ou installer.
- **Escopo autorizado e realizado:** documentação, arquitetura, implementação
  import-inert, testes sintéticos e análise estática da fonte nativa.
- **Limite preservado:** a autorização não incluiu gerar/instalar chaves,
  instalar trust root, compilar/assinar/executar o helper, smoke, Seatbelt,
  capability preflight, conversor, tentativa 5, integração externa ou dados reais.
- **Evidência:** QA independente
  `APPROVED_AUTHORIZED_DISCONNECTED_GATE_B_IMPLEMENTATION`
  (`b8d51280…21ccf`); gates globais lint/typecheck, 694/694 testes e build PASS.
- **Efeito no gate:** as decisões de desenho D-B1/D-B2/D-B3 estão fechadas; Gate
  B operacional permanece **NO-GO**. Fonte nativa parcial, instalação/antirollback,
  writer exclusion, FD inventory completo, ABI/build/sign/install e wiring
  continuam bloqueadores. Todas as autorizações operacionais são `false`.

## Evidência de decisão — B-NEXT e preparação do plano B-build da SAAS-01

- **Data/aprovador:** 31/10/2026, Pedro, owner do produto e desenvolvedor.
- **Pacote apresentado:**
  `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-C-NEXT-AUTHORIZATION-PACKET.md`,
  SHA-256 `5acbcec94c53de6c31d8861e602a29e58934ad51993fc1baa4be999e59c1620b`.
- **Resposta direta:** `1.` imediatamente após a apresentação integral das
  opções textuais e do hash. A resposta selecionou a opção textual 1; não se
  usa nem retrocria o código inexistente `B-NEXT:1`.
- **Recibo versionado:**
  `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-NEXT-OWNER-DECISION-2026-10-31.md`,
  SHA-256 `74bf2757121caff5260f5ec5a6ccb428513fbe43a09f489c007458b36ca71a04`.
- **Efeito autorizado e concluído:** somente preparar e revisar o plano
  documental B-build. O plano final
  `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-BUILD-LITERAL-PLAN.md`,
  SHA-256 `efac0ef5b27c11b8ce19eaa8a072fe00993e2e976c256dd079d6627a75eba184`,
  separa B0a discovery, B0b pinning e B1 build.
- **Ciclo QA preservado:** o primeiro parecer, SHA-256
  `fc396f9aeed8fba71f9cd7b0d012f9e8b94640fcaa8da3ccf2a08a7a9ac0ad53`,
  bloqueou ambiente implícito. Após remediação, o parecer final, SHA-256
  `f1dbb00a06bd6d10b2f1e3bb6c813c17241a4b145129f37e4aa717386d157d5c`,
  deu `APPROVED_FOR_OWNER_B0A_DECISION_ONLY`, zero must-fix.
- **Fechamento do ciclo documental:** a revisão R2 retirou a story do freeze
  operacional, preservando-a como referência normativa viva. O QA R2, SHA-256
  `a34bec7a051e624ecf1d3529534ecde62e86f0059bb287f8912e01d358284f58`,
  aprovou a fronteira; mudança material de escopo/AC/constraints/status exige
  re-review antes de B0a.
- **Decisão B0a posterior:** Pedro escolheu a opção textual 1 vinculada ao
  plano R2. Recibo
  `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-B0A-OWNER-DECISION-2026-10-31.md`,
  SHA-256 `d4b64f449f5fc1545f3ec897b39b4c8bb508906b53379d3b7b92a904847e5180`.
- **Resultado B0a:** 12/12 comandos de discovery exit 0, uma vez, ordem fixa,
  zero retry. Evidência SHA-256
  `16a231a8a1923ac47c8e71fc21891661b2ff9d4945df3a8e9352ebcfe895509d`;
  QA `PASS` somente como input documental, SHA-256
  `f912a6f7344549b9597c6d9a6a33e57020f481f539eb41b6f6641a53e48bb0ac`.
- **Facts observados:** Darwin arm64, macOS 26.6.2 build 25G83, CLT local,
  Apple Clang 21.0.0, SDK macOS 26.5 e paths literais de `libtool`, `nm` e
  `otool`. Isso não prova identidade por bytes, closure, ABI ou build.
- **Plano B0b final:**
  `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-B0B-PINNING-LITERAL-PLAN-2026-11-03.md`,
  SHA-256 `75ad935065ab98db8f73cf3aa8ad07f0dba5ee0a2afe1a56a88ecd42654334a9`.
  Dois pareceres `NEEDS_WORK` preservaram cinco findings e depois apenas a
  cadeia de symlinks ancestral; o plano final separou inventário, hashes e
  dependency emission.
- **QA B0b R2:** SHA-256
  `837f0dd31850452e02a8c46d2f9051e0861809122c221d7182eab173969a0238`,
  `APPROVED_FOR_OWNER_B0B1A_DECISION_ONLY`, zero must-fix.
- **Próxima decisão própria:** B0b-1a pode ser apresentado ao owner. Permite no
  máximo 16 comandos BSD `stat` para inventariar tipos/paths/targets de
  symlink; não permite qualquer hash ou Clang.
- **Limite preservado:** nenhum `stat` B0b, hash de toolchain/SDK, dependency
  emission, temporário, cópia, teste, build, compilação, helper, smoke,
  instalação, signing, trust ou gate C/D/E/F foi executado/autorizado.
  B0b-1b/B0b-2/B0c/B1/B2 permanecem bloqueados; AC11/T10 seguem
  `OPEN_NEEDS_WORK`; Gate B operacional e SAAS-01 permanecem
  `NO-GO`/`In Progress`.
- **Resultado B0b-1a posterior:** 16/16 BSD `stat` exit 0, uma vez, zero retry,
  registrados no recibo SHA-256
  `af211f1aaf93d280835c754304ecbe6739cd570878654be02bf824dcab3b2a14`
  e evidência SHA-256
  `a51c5ff33de91aa470c84ff2393ebd93a55f4dc295273e4872940fb8c28bed7b`.
- **Facts B0b-1a:** `nm→llvm-nm`, `otool→llvm-otool` e
  `MacOSX.sdk→MacOSX26.5.sdk`; target e bytes ainda não aprovados/hasheados.
  QA `PASS / B0B1A_PATH_CHAIN_RECORDED`, SHA-256
  `539f18ffcbf2a0945b4496f4d7c018e630774fa7894bfdaa278242304c8acd40`.
- **Plano 1b final:** SHA-256
  `dee3b2d05001872d0741736b33cd8fddb238326b52c5b48f48190627c58d758d`;
  reobserva três origins e 16 targets/cadeias em B0b-1b-a, zero hashes. Seis
  hashes pertencem a B0b-1b-b, bloqueado por evidência/QA/hash/owner próprios.
- **QA 1b R2:** `APPROVED_FOR_OWNER_B0B1B_A_DECISION_ONLY`, zero must-fix,
  SHA-256 `0fa74b14a277e83013610326f95b55b8588b7263cb063d6d5e3a28f5d3b223a8`.
- **Próxima decisão própria:** B0b-1b-a pode ser apresentado ao owner; permite
  somente 19 BSD `stat`, zero hash. B0b-1b-b/B0b-2 e posteriores permanecem
  sem autorização.
- **Decisão B0b-1b-a posterior:** Pedro vinculou o SHA-256 integral do plano à
  opção `B0B-1B-A-AUTORIZAR` e ao filename literal. Recibo SHA-256
  `e1b89c317ddc0165289684065dcf2d3053f0ed5caef795ed078e3480e72a9180`.
- **Resultado B0b-1b-a:** 19/19 BSD `stat` exit 0, uma vez, ordem fixa, zero
  retry e zero hashes. Evidência SHA-256
  `9f610b3203408fdc9c0fdfa50e43ecbcfff42efc8c2ce118da7b62bc034bd6d1`.
- **QA B0b-1b-a:** `B0B1B_A_RESOLVED_CHAIN_RECORDED`, SHA-256
  `53e925174ff41e7369666fcc90b4d67e47a791272cab1066c8fba6ed25c53908`.
  O veredito registra somente a cadeia literal e não autoriza hashes.
- **Próxima decisão própria:** B0b-1b-b pode ser apresentado separadamente ao
  owner, vinculando plano, evidência 1b-a e QA pelos respectivos filenames e
  SHA-256. Até nova resposta `B0B-1B-B-AUTORIZAR`, os seis `shasum` permanecem
  `NOT_AUTHORIZED`; B0b-2 e posteriores permanecem `NO-GO`.
- **Registro posterior de 01/12/2026:** o owner respondeu `autorizo` à pergunta
  específica contendo os três filenames/hashes e o escopo dos seis comandos.
  O executor capturou os seis hashes uma vez, mas o QA concluiu
  `NEEDS_WORK / B0B1B_REJECTED` para promoção: a resposta não repetiu a fórmula
  literal exigida pelo plano. A captura e o parecer estão em
  `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-B0B-1B-B-HASH-EVIDENCE-2026-12-01.json`
  e `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-B0B-1B-B-HASH-QA-REVIEW-2026-12-01.md`.
  Não repetir ou promover retroativamente; reconciliar o desvio com
  owner/arquitetura/QA. B0b-2 e posteriores, AC11/T10 e SAAS-01 seguem abertos.
- **Recuperação prospectiva preparada:** o plano
  `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-RECOVERY-R1-R2-LITERAL-PLAN-2026-12-01.md`,
  SHA-256 `c3939424367278b9aef2f0971d26ce60dcbece73bada553d664f733de12840e7`,
  recebeu QA `APPROVED_FOR_OWNER_R1_DECISION_ONLY` no parecer
  `qa/saas-01-worker-sink-checkpoint/ATTEMPT-5-GATE-B-RECOVERY-R1-R2-PLAN-QA-REVIEW-2026-12-01.md`,
  SHA-256 `3e92a0e3c27ee0c33b677cefac123f0c585e50c709e8c179efcbca1363ed7935`.
  R1 exige decisão literal nova para 19 `stat`; R2 exige outra decisão após
  QA R1. Nenhum dos dois está autorizado ou executado. B0b-2+ segue NO-GO.

## Processo

1. Criar ou vincular ADR/story quando a decisão alterar produto, arquitetura ou tratamento de dados.
2. Registrar alternativas, evidência, decisão, trade-offs, aprovadores e data.
3. Atualizar documentos afetados e requisitos/consentimentos aplicáveis.
4. Fechar o item somente depois de verificar que a evidência corresponde ao gate.
5. Reabrir quando fornecedor, finalidade, risco, custo ou evidência mudar materialmente.

