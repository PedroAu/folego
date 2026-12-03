# Fôlego — pesquisa de mercado e engenharia reversa pública

Data da consulta: **15/10/2026**  
Responsável: **Atlas / AIOX Analyst**  
Escopo: SaaS B2C de finanças pessoais para pessoas físicas no Brasil, com experiência web e mobile e conexão bancária/Open Finance quando aplicável.

## Sumário executivo

Os três comparáveis selecionados foram **Organizze**, **Mobills** e **Nunto**. A seleção não representa um ranking de liderança ou participação de mercado. Eles foram escolhidos por aderência funcional ao Fôlego, presença verificável no Brasil, cobertura web/mobile, conexão bancária observável, modelo comercial público e quantidade suficiente de documentação primária para examinar fluxos sem criar fatos.

O mercado observado já trata lançamentos manuais, cartões, categorias, relatórios, conexão bancária e assinatura como recursos esperados. O espaço mais promissor para o Fôlego está na combinação que não aparece completa nos três produtos: **organização diária + plano de quitação de dívidas + meta de reserva + explicação simples do impacto das decisões**, com privacidade e origem dos dados visíveis.

A principal recomendação de produto é manter o piloto simples: web responsiva instalável no celular, registros manuais e importação controlada, adicionando aplicativo nativo somente quando evidências de uso justificarem recursos específicos do aparelho. Organizze e Mobills demonstram o valor da cobertura nativa em produtos maduros; Nunto demonstra que uma PWA pode ser usada para entrada no mercado. Isso é uma implicação da pesquisa, não uma decisão arquitetural.

A conexão automática deve entrar apenas por integração comercial regular, consentimento explícito e isolamento por conta. O Banco Central descreve agregadores de finanças pessoais como um benefício do Open Finance e informa que o ecossistema já conectava 65 milhões de contas e somava mais de 100 milhões de autorizações em agosto de 2026; esses números medem o ecossistema, **não** o mercado endereçável do Fôlego nem usuários de aplicativos de finanças pessoais. [Banco Central — cinco anos de Open Finance](https://www.bcb.gov.br/detalhenoticia/20800/noticia/https%3A/www3.bcb.gov.br/mec-circulante) e [FAQ do Open Finance](https://www.bcb.gov.br/meubc/faqs/s/open-finance).

A pesquisa de nome encontrou um risco anterior ao lançamento: já existem produtos brasileiros de finanças usando **Fôlego**, inclusive um aplicativo de controle financeiro pessoal com esse nome no Google Play e na App Store e uma plataforma web no mesmo segmento. A busca pública do INPI também retornou sinais idênticos e semelhantes em classes relacionadas a serviços financeiros. Isso não determina, por si só, impedimento jurídico, mas torna necessária uma decisão de nome e uma busca profissional de anterioridade antes de investir em marca, domínio, lojas ou campanha.

O WhatsApp é um canal de entrada plausível, pois já há produtos brasileiros que publicam lançamentos por texto, áudio e foto. A integração deve funcionar como **canal autenticado para criar rascunhos**, com confirmação ou desfazer, enquanto a web/PWA permanece como fonte de verdade para revisão, consentimentos, exportação e exclusão. A Cloud API da Meta suporta esse fluxo por webhooks e mídia, mas introduz cobrança por mensagem entregue, regras de opt-in, janela de atendimento, templates e processamento adicional de arquivos.

## Objetivo e limites

Esta pesquisa responde:

1. Quais três produtos públicos são mais úteis para comparar com o Fôlego?
2. Como eles conduzem cadastro, organização manual, conexão bancária, uso web/mobile e assinatura?
3. Quais capacidades são padrão, quais diferenciais são observáveis e quais lacunas podem orientar o Fôlego?
4. Quais padrões aparentes de arquitetura e operação podem ser derivados das superfícies públicas?

Limites da análise:

- Não houve acesso autenticado, assinatura, descompilação, interceptação de tráfego, cópia de código ou teste de segurança dos concorrentes.
- “Engenharia reversa” significa decompor jornadas, proposta, capacidades, dependências e modelo comercial que os próprios produtos publicam.
- Uma página comercial prova apenas o que a empresa declara. Não prova qualidade, disponibilidade, satisfação, escala ou eficácia.
- Arquitetura interna só é marcada como fato quando publicada pela empresa. O restante aparece como **inferência** ou **hipótese**.
- Preços e planos podem mudar. Os valores abaixo são retratos das fontes consultadas em 15/10/2026.
- Não foi calculado TAM, SAM ou SOM. Não há, nas fontes primárias consultadas, base suficiente para estimar quantos brasileiros pagariam pelo Fôlego sem inventar conversão ou ticket.

## Método de seleção

Foi criada uma lista inicial com produtos brasileiros que se apresentam publicamente como gerenciadores de finanças pessoais e oferecem conexão bancária/Open Finance. A seleção aplicou seis critérios, cada um pontuado de 1 a 5.

| Critério | Peso | Evidência procurada |
| --- | ---: | --- |
| Aderência ao núcleo do Fôlego | 25% | Transações, contas, cartões, categorias, planejamento, metas ou dívidas |
| Automação bancária | 20% | Jornada e limites de Open Finance descritos publicamente |
| Cobertura web e mobile | 15% | Web responsiva/PWA ou apps Android e iOS com sincronização |
| Modelo comercial observável | 15% | Planos, cobrança, teste e cancelamento publicados |
| Confiança e operação | 15% | Privacidade, suporte, exclusão, consentimento ou infraestrutura descritos |
| Valor de contraste | 10% | Um padrão distinto capaz de informar decisões do Fôlego |

### Resultado da triagem

| Produto | Núcleo 25% | Banco 20% | Web/mobile 15% | Comercial 15% | Confiança 15% | Contraste 10% | Nota ponderada |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Organizze | 5 | 5 | 5 | 5 | 5 | 4 | **4,90** |
| Mobills | 5 | 4 | 5 | 4 | 4 | 5 | **4,50** |
| Nunto | 4 | 5 | 4 | 5 | 5 | 5 | **4,60** |

As notas apenas ordenam utilidade para esta pesquisa. Nunto aparece depois de Mobills no relatório para comparar primeiro os dois produtos com aplicativos nativos e, por último, o contraste PWA. Outros produtos encontrados, como Calen, Optio, Vértice, Pluma, Fing e Visor, permanecem candidatos a uma rodada futura; não foram descartados por baixa qualidade, e sim por limite de três e menor ganho incremental nesta análise.

## Visão comparativa

Legenda: **F** = fato explícito na fonte; **I** = inferência a partir de várias evidências; **NE** = não encontrado nas fontes consultadas.

| Dimensão | Organizze | Mobills | Nunto |
| --- | --- | --- | --- |
| Proposta pública | Controle financeiro completo e simples **(F)** | Controle e planejamento financeiro em um único lugar, associado a ecossistema de produtos financeiros **(F)** | Organizar passado, presente e futuro com projeções **(F)** |
| Cadastro | Facebook, Gmail ou email/senha; escolha de nome e perfil **(F)** | Google, email, Apple ou Facebook; pergunta objetivo antes do cadastro **(F)** | Nome, email e senha; criação sem cartão **(F)** |
| Web | Sim **(F)** | Sim **(F)** | Aplicação web **(F)** |
| Mobile | Android e iOS nativos **(F)** | Android e iOS, além da web **(F)** | Web responsiva instalável na tela inicial; app nativo não encontrado **(F/NE)** |
| Sincronização entre dispositivos | Dados sincronizados entre web e apps **(F)** | Assinatura vale em web/iOS/Android e dados permanecem na plataforma **(F)** | Mesma aplicação web responsiva **(F)** |
| Open Finance | Belvo; PF/PJ conforme plano; importação assistida **(F)** | Integração automática; Belvo identificada no aviso de privacidade **(F)** | Leitura, autorização no banco, 3 ou 10 bancos conforme plano **(F)** |
| Entrada manual | Contas, cartões, recorrências e parcelas **(F)** | Receitas, despesas, contas e cartões manuais **(F)** | Completa nos planos sem Open Finance **(F)** |
| Categorias/orçamento | Categorias, subcategorias, limites e alertas **(F)** | Categorias, subcategorias, orçamento e alertas **(F)** | Categorias, regras e projeções; orçamento por categoria não encontrado **(F/NE)** |
| Metas | Módulo dedicado não encontrado **(NE)** | Objetivos/metas explícitos **(F)** | Módulo dedicado não encontrado **(NE)** |
| Dívidas | Registro pode ser feito como lançamento; módulo dedicado não encontrado **(NE)** | Conteúdo educativo sobre dívidas; módulo operacional dedicado não comprovado **(NE)** | Parcelas/recorrências; módulo dedicado não encontrado **(NE)** |
| Investimentos | Visualização via Open Finance, sem recomendação **(F)** | Conteúdo e produtos financeiros; escopo atual do gerenciador precisa ser confirmado **(F/NE)** | Não aparece como foco principal nas páginas consultadas **(NE)** |
| Monetização | Somente assinatura declarada **(F)** | Free/Premium/Pro, conteúdo, marketplace e produtos financeiros **(F)** | Freemium + assinatura **(F)** |
| Suporte | Chat, ajuda no produto e email **(F)** | Central/conteúdo e email de suporte **(F)** | Email publicado **(F)** |

## 1. Organizze

### Proposta e público observáveis

**Fato.** O Organizze se apresenta como gerenciador financeiro para contas, cartões, receitas, despesas, relatórios, limites de gastos, categorias e alertas. Oferece web, Android e iOS. A empresa declara que os dados ficam sincronizados entre web e aplicativos. [Visão geral](https://ajuda.organizze.com.br/hc/pt-br/articles/6105543338771-O-que-%C3%A9-o-Organizze) e [cobertura mobile/web](https://ajuda.organizze.com.br/hc/pt-br/articles/6105658318227-Voc%C3%AAs-t%C3%AAm-aplicativo-para-celular).

**Inferência.** O público primário é a pessoa que quer um livro-caixa pessoal estruturado, com diferentes graus de automação. A separação entre Plano Manual e Planos Conectados faz da automação bancária um upgrade compreensível.

### Jornada pública reconstruída

1. A pessoa inicia no site e cria cadastro por Facebook, Gmail ou email e senha.
2. Escolhe como quer ser chamada e pode completar perfil.
3. Configura conta, cartão, categorias e alertas ou abre a área de Conexão Bancária.
4. Na conexão, informa dados do titular, escolhe a instituição e o prazo de compartilhamento e segue para o ambiente bancário.
5. Depois do consentimento, volta ao Organizze, vê as carteiras encontradas e confirma a importação.
6. Novos dados são buscados automaticamente a cada 24 horas; o plano dá uma cota adicional de buscas manuais.
7. O usuário pode conciliar registros manuais com importados, editar metadados permitidos ou marcar duplicidade, pagamento de fatura e transferência.

Fontes: [primeiros passos na web](https://ajuda.organizze.com.br/hc/pt-br/articles/7225843037715-Come%C3%A7ando-a-usar-o-Organizze-na-Web), [primeira conexão](https://ajuda.organizze.com.br/hc/pt-br/articles/40336994632211-Web-Conex%C3%A3o-Banc%C3%A1ria-Como-fazer-a-primeira-Conex%C3%A3o), [funcionamento da conexão](https://ajuda.organizze.com.br/hc/pt-br/articles/34229891699475-O-que-%C3%A9-a-Conex%C3%A3o-Banc%C3%A1ria-no-Organizze) e [tratamento de lançamentos importados](https://ajuda.organizze.com.br/hc/pt-br/articles/34239960325395-Web-Conex%C3%A3o-Banc%C3%A1ria-Como-editar-ou-excluir-lan%C3%A7amentos-importados).

### Produto e modelo comercial

**Fato.** Na consulta, os planos mensais publicados eram Manual por R$ 35, Conectado por R$ 45 e Conectado Plus por R$ 69. O Conectado permitia até três conexões PF; o Plus, até dez conexões PF/PJ. O teste gratuito de sete dias era do plano Manual. [Planos e preços](https://www.organizze.com.br/planos/) e [detalhamento de assinaturas](https://ajuda.organizze.com.br/hc/pt-br/articles/5661263190035-Conhe%C3%A7a-nossos-pre%C3%A7os-e-assinaturas).

**Fato.** O produto declara que sua única fonte de receita é a assinatura e que não vende dados financeiros a terceiros. O suporte é oferecido por chat, dentro do sistema e por email. [Planos e perguntas frequentes](https://www.organizze.com.br/planos/).

**Inferência.** O limite por conexão, a frequência de atualização e o suporte operacional refletem custo variável de agregação. Para o Fôlego, isso sugere que o entitlement bancário deve ser uma unidade mensurável no servidor, separado das funções manuais.

### Arquitetura aparente

**Fatos publicados.** O Organizze informa web e apps Android/iOS sincronizados, armazenamento em AWS, backups diários e redundância geográfica. A Conexão Bancária usa a Belvo. O produto também publica uma integração MCP com autorização de leitura ou escrita revogável. [Visão geral e infraestrutura declarada](https://ajuda.organizze.com.br/hc/pt-br/articles/6105543338771-O-que-%C3%A9-o-Organizze), [Belvo/Open Finance](https://ajuda.organizze.com.br/hc/pt-br/articles/34236885176467-O-que-%C3%A9-o-Open-Finance) e [integração MCP](https://ajuda.organizze.com.br/hc/pt-br/articles/53424370501523-Como-conectar-a-Organizze-com-assistentes-de-IA).

**Inferência.** Há um backend central que mantém contas-perfis, assinaturas e dados financeiros sincronizados, atendido por clientes web e móveis. A integração bancária parece operar como subsistema assíncrono: busca dados em intervalos, apresenta itens para importação e mantém estado de atualização. Não há evidência pública suficiente para afirmar linguagem, banco, divisão em serviços ou framework.

### Forças, lacunas e lições

**Forças observáveis:** onboarding documentado, modelos manual e conectado claros, tratamento explícito de duplicidade/transferência, suporte em múltiplos canais, continuidade web/mobile e documentação operacional extensa.

**Lacunas observáveis:** o fluxo conectado ainda exige confirmar importação; futuras parcelas de cartão não chegam pelo Open Finance e precisam de modelagem local; cada conta-perfil possui assinatura própria. Não foi encontrado um módulo dedicado a quitação de dívidas ou meta de reserva.

**Lição para o Fôlego:** tratar conciliação e proveniência como primeira classe. Cada lançamento deve mostrar origem, estado, data de sincronização e motivo de exclusão/ignorância. Projeções devem distinguir dado bancário efetivo de parcela ou recorrência criada localmente.

## 2. Mobills

### Proposta e público observáveis

**Fato.** O Mobills reúne despesas, contas, cartões, planejamento, relatórios, alertas e objetivos. A assinatura é válida em iOS, Android e web. O site também oferece conteúdo, comparadores e produtos financeiros. [Página do produto e assinatura](https://www.mobills.com.br/pricing/) e [página institucional](https://www.mobills.com.br/).

**Inferência.** A proposta vai além de um gerenciador isolado: o controle financeiro atua como porta de entrada para educação, comparação e distribuição de produtos financeiros. Isso aumenta possibilidades de monetização, mas exige cuidado extra para não misturar orientação neutra e oferta comercial.

### Jornada pública reconstruída

1. A pessoa escolhe cadastro/login por Google, email, Apple ou Facebook.
2. No novo cadastro, informa um objetivo inicial.
3. Revê ou cria categorias e subcategorias.
4. Adiciona conta manual ou integrada e define se ela entra no saldo principal.
5. Adiciona cartões, receitas e despesas.
6. Configura orçamento, alertas e objetivos e acompanha gráficos/relatórios.
7. Em planos aplicáveis, autoriza integração automática de contas e cartões.

Fonte principal: [guia de uso do Mobills](https://www.mobills.com.br/blog/mobills/como-utilizar-o-mobills/).

### Produto e modelo comercial

**Fato.** O site publica Free, Premium e Pro. Os Termos publicados em setembro de 2025 listavam Premium a R$ 42,90/mês ou R$ 199,90/ano e Pro a R$ 54,90/mês ou R$ 299,90/ano. Como ofertas e checkouts podem variar, esses valores devem ser reconfirmados no momento de uma decisão de preço. [Termos do gerenciador](https://www.mobills.com.br/blog/wp-content/uploads/2025/09/Termos-de-Uso-Gerenciador-Financeiro-PFM-10.09.2025.pdf).

**Fato.** A integração Open Finance aparece associada ao Pro em página comercial atual. O aviso de privacidade de agosto de 2025 identifica a Belvo como parceira de leitura e lançamento de receitas e despesas mediante consentimento. [Mobills Pro](https://lp2.mobills.com.br/mobills-pro) e [aviso de privacidade](https://www.mobills.com.br/blog/wp-content/uploads/2025/08/Aviso-de-Privacidade-Mobills-Agosto-de-2025.docx.pdf).

**Inferência.** Há pelo menos duas alavancas de receita: assinatura e encaminhamento/oferta de produtos financeiros. O Fôlego pode escolher um posicionamento mais simples de assinatura paga pela pessoa usuária, mas isso precisa ser validado com entrevistas e teste de preço.

### Arquitetura aparente

**Fatos publicados.** Existem clientes web, iOS e Android; a assinatura vale entre plataformas; dados permanecem associados à conta; há integrações automáticas e um parceiro externo de Open Finance.

**Inferência.** Um backend central mantém identidade, assinatura e modelo financeiro compartilhado pelos clientes. Um adapter ou serviço separado faz a agregação bancária via Belvo. O volume de conteúdo e produtos financeiros sugere domínios comerciais adicionais ao gerenciador, mas não prova microserviços. A tecnologia exata não foi publicada nas fontes consultadas.

### Forças, lacunas e lições

**Forças observáveis:** amplitude de funções, objetivo declarado no onboarding, metas explícitas, relatórios e orçamento, distribuição em três plataformas e marca ligada a conteúdo financeiro.

**Lacunas observáveis:** a documentação pública mistura gerações diferentes da conexão bancária; uma página antiga descreve credenciais bancárias enquanto páginas atuais falam em Open Finance. O aviso de privacidade descreve compartilhamentos e ofertas de parceiros que podem aumentar o esforço de explicação e confiança. Não foi comprovado um módulo operacional dedicado a dívidas.

**Lição para o Fôlego:** o objetivo inicial pode personalizar a ordem do onboarding, mas não deve criar promessas automáticas. A proposta deve mostrar com clareza quando o produto organiza dados e quando apenas simula cenários. Caso existam ofertas parceiras no futuro, elas precisam ficar separadas da orientação financeira.

## 3. Nunto

### Proposta e público observáveis

**Fato.** O Nunto enfatiza projeção além do mês atual. Combina lançamento manual, recorrências, parcelas, regras de categorização e Open Finance. É uma aplicação web responsiva que pode ser adicionada à tela inicial. [Página do produto](https://nunto.com.br/).

**Inferência.** O público-alvo é a pessoa que quer enxergar compromissos futuros e reduzir trabalho manual. O contraste estratégico com Organizze/Mobills está em vender a visão temporal, e não a amplitude de um ecossistema.

### Jornada pública reconstruída

1. A pessoa cria conta sem cartão.
2. Escolhe registrar manualmente ou iniciar o teste Max de sete dias.
3. Na conexão, informa o CPF do titular, escolhe o banco e autoriza no ambiente bancário.
4. Ao retornar, contas, cartões, transações e faturas começam a ser importados.
5. A pessoa ajusta descrição/categoria e cria regra para ocorrências futuras.
6. Registra recorrências ou parcelas para projetar meses futuros.
7. Se não assinar ao final do teste, volta automaticamente ao gratuito sem apagar os registros.

Fonte: [página do Nunto](https://nunto.com.br/).

### Produto e modelo comercial

**Fato.** Os valores mensais publicados eram Grátis a R$ 0, Pro a R$ 19,90, Max a R$ 29,90 e Max+ a R$ 59,90. O Pro libera contas/cartões/transações e projeções; o Max adiciona três bancos via Open Finance; o Max+ amplia para dez. O teste do Max dura sete dias, não exige cartão e permite um banco. [Página e planos](https://nunto.com.br/).

**Fato.** Os termos descrevem assinatura recorrente mensal ou anual, tolerância de sete dias após falha de cobrança e retorno ao plano gratuito. A política declara dados de cadastro, financeiros, Open Finance, cobrança e logs, além de exclusão e portabilidade por solicitação. [Termos](https://nunto.com.br/termos/) e [privacidade](https://nunto.com.br/privacidade/).

**Inferência.** O plano gratuito funciona como continuidade, não só como teste. A separação Pro/Max torna o custo de Open Finance visível. O teste sem cartão reduz atrito e risco percebido, hipótese que ainda precisaria de dados de conversão para ser adotada.

### Arquitetura aparente

**Fatos publicados.** Há aplicação web, conta com email e senha, armazenamento em infraestrutura de nuvem/banco de dados, processadora de pagamentos, provedor Open Finance, email transacional e CDN/métricas agregadas. A conexão é somente leitura e termina quando a pessoa desconecta, perde o plano ou exclui a conta. [Privacidade](https://nunto.com.br/privacidade/) e [termos](https://nunto.com.br/termos/).

**Inferência.** A PWA e a aplicação compartilham um backend central. Cobrança e Open Finance são adapters externos, e a projeção é calculada sobre transações efetivas e previstas. Não há evidência suficiente para afirmar framework, banco específico, provedor, filas ou topologia de serviços.

### Forças, lacunas e lições

**Forças observáveis:** proposta temporal clara, transição simples entre manual e conectado, teste sem cartão, regras para limpar descrições importadas, conciliação de recorrências e política de privacidade detalhada.

**Lacunas observáveis:** ausência de app nativo publicada; não foram encontrados orçamento por categoria, módulo dedicado a dívidas ou metas; suporte público aparece principalmente por email. A projeção depende da disciplina de registrar recorrências e parcelas que o banco ainda não informa.

**Lição para o Fôlego:** uma PWA pode ser suficiente para validar o SaaS, desde que instalação, offline, recuperação de sessão e sincronização sejam mensuradas. A visualização do futuro é valiosa, mas o Fôlego pode transformá-la em plano acionável de dívida e reserva, mantendo as hipóteses editáveis.

## Padrões extraídos dos três produtos

### Fluxo de valor dominante

```mermaid
flowchart LR
    A[Cadastro] --> B[Escolher objetivo ou modo]
    B --> C[Adicionar conta/cartão manual]
    B --> D[Autorizar conexão bancária]
    C --> E[Classificar movimentos]
    D --> F[Importar e conciliar]
    F --> E
    E --> G[Resumo, orçamento ou projeção]
    G --> H[Alertas e revisão recorrente]
    H --> I[Upgrade por automação ou capacidade]
```

**Fato transversal.** Os três mantêm a entrada manual mesmo quando há conexão bancária. A automação não elimina a necessidade de editar categorias, registrar previsões ou tratar lacunas do dado bancário.

**Inferência.** O valor percebido depende mais da passagem “dado cru → decisão” do que do simples número de instituições conectadas. A importação cria ativação; revisão, projeção e alertas sustentam recorrência.

### Arquitetura de referência inferida do mercado

```mermaid
flowchart TB
    WEB[Web/PWA] --> API[API de conta e finanças]
    IOS[iOS] --> API
    AND[Android] --> API
    API --> ID[Identidade e sessão]
    API --> CORE[Contas, cartões, categorias e planos]
    API --> ENT[Assinatura e entitlement]
    CORE --> DATA[(Dados isolados por conta)]
    API --> BANK[Adapter Open Finance]
    BANK --> AGG[Agregador autorizado]
    AGG --> JOB[Atualização/importação]
    JOB --> CORE
    API --> OBS[Suporte, auditoria e observabilidade]
```

Essa figura é **inferência de padrão**, não cópia da arquitetura interna de qualquer concorrente. Ela coincide com a direção já documentada para o Fôlego: conta interna neutra, núcleo modular, adapters de cobrança e banco e processamento assíncrono para sincronização.

### Modelo de planos observado

O padrão mais comum é cobrar por um dos seguintes eixos:

1. automação bancária disponível ou não;
2. quantidade de conexões, contas ou cartões;
3. profundidade de histórico, projeção ou relatórios;
4. experiência assistida por IA ou recursos avançados.

**Hipótese a testar.** Para o Fôlego, limitar por **conexões bancárias ativas** é mais compreensível e operacionalmente alinhado ao custo do provedor do que limitar registros manuais. Um plano gratuito/manual pode permitir que a pessoa comprove valor antes de compartilhar dados financeiros. Essa hipótese precisa de custo real do provedor e teste com usuários; não define preço.

## Oportunidade para o Fôlego

### Posição proposta para validação

> **Fôlego ajuda a pessoa a entender o mês, sair das dívidas e construir reserva com um plano claro, usando registros próprios e dados bancários autorizados.**

Essa formulação é uma **hipótese de posicionamento**, derivada do escopo atual e das lacunas observadas. Ela não deve ser publicada como promessa antes de entrevistas e teste de compreensão.

### Diferenciação possível

| Tema | Mercado observado | Possível resposta do Fôlego |
| --- | --- | --- |
| Dados diários | Contas, cartões, categorias e relatórios são comuns | Tratar isso como fundação, com origem e atualização sempre visíveis |
| Dívidas | Conteúdo ou lançamentos, sem módulo dedicado comprovado nos três | Jornada própria: saldo, taxa informada, parcelas, prioridade e cenários educativos |
| Reserva/metas | Mobills possui objetivos; outros dois não mostram módulo equivalente | Conectar contribuição possível ao resultado mensal e ao plano de dívida |
| Futuro | Nunto projeta recorrências e parcelas | Explicar “o que já está comprometido” e “o que pode mudar”, sem apresentar previsão como certeza |
| Confiança | Todos precisam explicar Open Finance e privacidade | Painel de consentimentos, fonte, última sincronização, exportação e exclusão desde a beta |
| Mobile | Dois têm nativos; um usa PWA | Beta PWA mensurada; decisão nativa baseada em retenção, biometria, push e distribuição |
| Monetização | Assinatura e limites de conexão dominam | Assinatura simples e sem publicidade comportamental como hipótese a validar |

### O que não copiar

- Não ampliar o produto para marketplace, crédito ou investimento antes de provar o núcleo de dívida e reserva.
- Não esconder limitações de atualização bancária ou apresentar dados como tempo real quando o provedor pode atrasar.
- Não unir registros importados e previsões locais sem rótulo de origem.
- Não obrigar conexão bancária para a pessoa provar o produto.
- Não prometer “IA que resolve finanças”; qualquer explicação deve mostrar dados, regra e hipótese utilizada.
- Não escolher aplicativo nativo por imitação. A maturidade dos concorrentes não prova que esse investimento seja o melhor para a primeira beta do Fôlego.

## Naming e propriedade intelectual

### Resultado da triagem pública do nome

**Fato.** Há usos públicos idênticos e próximos no mesmo campo econômico:

| Sinal encontrado | Evidência pública | Proximidade com o Fôlego proposto |
| --- | --- | --- |
| **Fôlego: Controle Financeiro** | App de Ivan Margraf na [App Store](https://apps.apple.com/br/app/f%C3%B4lego-controle-financeiro/id6794407181) e **Fôlego — Controle Financeiro**, pacote `br.tec.margraf.financas`, no [Google Play](https://play.google.com/store/apps/details?id=br.tec.margraf.financas) | **Muito alta:** mesmo nome, controle financeiro pessoal, contas, cartões, parcelas, recorrências e leitura de comprovantes |
| **Fôlego — Recupere seu fôlego financeiro** | Plataforma web em [folego.tec.br](https://folego.tec.br/) | **Muito alta:** mesmo nome, SaaS de finanças pessoais, web/mobile responsivo, planos e recursos semelhantes |
| **Fôlego** para produtores rurais | Site [folegoapp.com.br](https://folegoapp.com.br/) e app `com.agroger.folegoapp` no [Google Play](https://play.google.com/store/apps/details?id=com.agroger.folegoapp) | **Alta:** mesmo nome e gestão financeira com Open Finance, embora voltado ao agronegócio |

**Inferência.** Manter o nome para um lançamento público criaria risco relevante de confusão, descoberta nas lojas, disputa de domínio e custo de rebranding. Esta é uma avaliação de produto e mercado, não um parecer jurídico sobre infração, registrabilidade ou prioridade.

**Recomendação.** Conservar “Fôlego” apenas como codinome interno até concluir busca profissional e decidir o nome comercial. Não investir em identidade visual definitiva, publicação em lojas, compra ampla de mídia ou pedido de marca com base apenas nesta pesquisa.

### Consulta pública do INPI

Foi feita uma consulta anônima na [Busca de Marcas do INPI](https://busca.inpi.gov.br/pePI/) em **15/10/2026, às 20:14–20:15**, com duas estratégias:

1. termo exato sem acento `FOLEGO`, em todas as classes de Nice;
2. radical `FOLEG`, para capturar variações próximas.

**Fatos do retrato consultado.** A busca exata retornou 12 processos e a busca radical, 55. Entre os resultados:

- processo **919532012**, sinal misto “+ FOLEGO”, registro em vigor na NCL 36, titular Brasil Cards Serviços Financeiros Ltda., com especificação ligada a assessoria, consultoria e informação em empréstimos;
- processo **919531962**, sinal misto “+ FÔLEGO”, registro em vigor na NCL 35, do mesmo titular;
- processo **945112912**, “Fôlego Cred”, NCL 36, aguardando prazo de oposição na data consultada.

Não apareceu, nessa consulta exata, um registro idêntico nas classes 9 ou 42. **Isso não equivale a disponibilidade.** A própria busca do INPI é indicativa; uma análise adequada precisa considerar grafias, fonética, significado, marcas mistas, afinidade entre classes, situação processual, anterioridade de uso e publicações da RPI. Resultados e estados podem mudar depois da data de consulta. [Portal de Marcas do INPI](https://www.gov.br/inpi/pt-br/servicos/marcas) e [Busca pública](https://busca.inpi.gov.br/pePI/).

### O que cada proteção cobre

| Instrumento | Objeto principal | Aplicação possível ao SaaS | Limite relevante |
| --- | --- | --- | --- |
| **Registro de marca** | Nome, imagem ou outro sinal que identifica produto ou serviço | Nome e identidade comercial do produto nas classes pertinentes | Não protege o código nem torna livre um nome apenas porque um domínio está disponível |
| **Registro de programa de computador** | Expressão literal do software, especialmente código-fonte/objeto, sob regime autoral | Prova de autoria ou titularidade de uma versão suficientemente finalizada | Não protege a ideia abstrata, o conceito de app ou o nome comercial |
| **Patente** | Invenção ou modelo de utilidade que cumpra os requisitos legais | Apenas uma solução técnica implementada por computador pode, em certos casos, ser examinada como invenção | O programa de computador “em si” não é patenteável; um fluxo financeiro ou regra de negócio não vira patente só por rodar em software |

Fontes oficiais: [visão geral do INPI](https://www.gov.br/inpi/pt-br/), [FAQ de programas de computador](https://www.gov.br/inpi/pt-br/acesso-a-informacao/perguntas-frequentes/programas-de-computador), [serviço de registro de software](https://www.gov.br/pt-br/servicos/solicitar-o-registro-de-programa-de-computador) e [diretrizes de invenções implementadas por computador](https://www.gov.br/inpi/pt-br/servicos/patentes/consultas-publicas/arquivos/2020_11_16___diretrizes_iic___versao_final.pdf).

### Classes de Nice para triagem

As classes abaixo são pontos de partida, não uma estratégia pronta de depósito:

- **Classe 9:** software e aplicativo baixável;
- **Classe 42:** software como serviço, computação em nuvem e desenvolvimento/manutenção de software;
- **Classe 36:** serviços financeiros, informações ou gestão financeira, conforme o que o produto efetivamente prestar;
- **Classe 41:** educação e conteúdo formativo, se isso virar serviço comercial relevante;
- **Classe 35:** somente se houver atividade de administração de negócios, marketplace ou serviço equivalente realmente oferecido; não deve ser adicionada automaticamente a todo SaaS.

A classificação depende da especificação concreta de produtos e serviços. A triagem deve ser refeita na versão vigente da [Classificação de Nice publicada pelo INPI](https://www.gov.br/inpi/pt-br/servicos/marcas/classificacao-marcas/classificacao), com apoio profissional antes do pedido.

### Próximos passos de naming/IP

1. Criar de três a cinco nomes candidatos com critérios de pronúncia, memorabilidade, domínio, lojas e possibilidade de expansão.
2. Pesquisar cada candidato por forma exata, radical, variações fonéticas e conceituais no INPI, RPI, Junta/Receita quando aplicável, web, domínios, redes e lojas.
3. Mapear classes principais e relacionadas a partir do escopo real do produto.
4. Pedir a profissional de marcas que avalie colidência, afinidade, titulares, status, anterioridade e estratégia territorial.
5. Escolher o nome e protocolar apenas depois dessa análise. Esta pesquisa não protocolou nem reservou qualquer direito.
6. Registrar o programa de computador quando houver uma versão suficientemente consolidada e cadeia de titularidade documentada de autores, empregados e fornecedores.

## WhatsApp como canal de lançamento financeiro

### Evidência oficial da plataforma

**Fato.** A WhatsApp Business Platform/Cloud API é uma API hospedada pela Meta e baseada na Graph API. Para uso direto, a documentação atual exige portfólio empresarial, conta do WhatsApp, conta de mensagens, app empresarial, número comercial, tokens e permissões. Webhooks entregam mensagens recebidas, estados de envio e erros assíncronos; a Meta afirma que a plataforma depende deles para entrada de mensagens e estados. [Visão geral da plataforma](https://developers.facebook.com/documentation/business-messaging/whatsapp/about-the-platform/).

**Fato.** O webhook `messages` traz uma matriz `messages` para entrada, com `from`, `id`, `timestamp`, `type` e o conteúdo específico. A referência oficial define mensagens de áudio, documento e imagem como objetos de mídia com `mime_type`, hash SHA-256 e `id`; o `wa_id` não deve ser presumido sempre igual ao número de telefone. Webhooks de saída trazem `statuses` e podem registrar enviado, entregue e lido. [Referência do webhook de mensagens](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/messages) e [schema de entrada](https://developers.facebook.com/documentation/business-messaging/whatsapp/reference/webhooks/whatsapp-incoming-webhook-payload).

**Fato.** Para baixar um anexo, o servidor usa o `media_id` para obter uma URL e baixa o binário com token de acesso. A URL expira em cinco minutos e o ID recebido em webhook fica disponível para download por sete dias. Na documentação consultada, os limites suportados eram 5 MB para JPEG/PNG, 16 MB para AAC/AMR/MP3/M4A/OGG-OPUS e 100 MB para TXT, planilhas, documentos Office e PDF. Esses limites são máximos da Meta; o Fôlego deve adotar limites menores conforme risco e necessidade. [Mídia e download](https://developers.facebook.com/documentation/business-messaging/whatsapp/business-phone-numbers/media), [áudio](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/audio-messages), [documento](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/document-messages) e [imagem](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/image-messages).

**Fato.** O endpoint de webhook é verificado por `hub.verify_token`/`hub.challenge`; cada POST traz `X-Hub-Signature-256`, calculado como HMAC-SHA256 do corpo com o segredo do app. A documentação também oferece mTLS como camada adicional. [Criação e validação do webhook](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/create-webhook-endpoint).

### Janelas, templates, opt-in e custos

**Fato.** Uma mensagem da pessoa abre ou reinicia uma janela de atendimento de 24 horas. Mensagens livres, como texto ou imagem, só podem ser enviadas pela empresa dentro dessa janela; fora dela, a empresa precisa usar um template aprovado. Templates podem ser de marketing, utilidade ou autenticação. [Preços e janela de atendimento](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/) e [templates](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/overview/).

**Fato.** A Meta exige opt-in antes de a empresa iniciar mensagens: a pessoa deve fornecer o número e autorizar comunicações da empresa identificada. O método pode variar, mas precisa ser claro, cumprir a legislação aplicável e oferecer saída compreensível. [Opt-in do WhatsApp](https://developers.facebook.com/documentation/business-messaging/whatsapp/getting-opt-in/).

**Fato.** Na página atualizada em 30/09/2026, refletindo mudanças de 01/10/2026, a Meta informa cobrança **por mensagem da empresa entregue**, variando por categoria e mercado; mensagens da pessoa para a empresa não são cobradas. Para cada número comercial, as primeiras mil mensagens mensais de serviço são gratuitas e o excedente é cobrado; janelas de ponto de entrada gratuito possuem regras próprias. As tabelas oficiais publicam tarifas em BRL e níveis de volume, que podem ser atualizados no primeiro dia de um trimestre. Portanto, o custo precisa ser consultado novamente no desenho financeiro e antes do lançamento. [Tabela e regras atuais de preços](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/).

**Inferência de custo total.** A tarifa da Meta é só uma parcela. O custo unitário do canal também inclui eventual BSP, OCR, transcrição, modelo de linguagem, armazenamento/quarentena, antivírus, observabilidade e suporte. Não há evidência suficiente para estimar custo por usuário sem volume, mix de mensagens, duração dos áudios e política de retenção.

### Evidência de mercado para o fluxo

O padrão já está publicamente presente em produtos brasileiros:

- **Monely** declara no [Google Play](https://play.google.com/store/apps/details?id=com.monely.app) registro por texto, áudio e foto de comprovante pelo WhatsApp, com categorização e confirmação;
- **Hoje Gastei** publica [WhatsApp + painel web](https://hojegastei.com.br/), com texto, áudio e imagem, revisão no painel, recorrências e fatura;
- **Tostão** publica [texto, foto e áudio pelo WhatsApp](https://www.apptostao.com.br/), resposta “desfazer”, app/web e limites diários do canal por plano;
- **ZapGastos** publica um [plano WhatsApp e um plano com Open Finance](https://app.zapgastos.com/pricing).

Essas páginas demonstram oferta e desenho comercial, não provam precisão, segurança, retenção ou satisfação. O dado útil é o padrão de interação: capturar no chat, confirmar rapidamente e revisar em uma superfície completa.

### Fluxo recomendado

```mermaid
flowchart LR
    WA[Mensagem no WhatsApp] --> SIG[Validar assinatura e deduplicar]
    SIG --> TYPE{Tipo}
    TYPE -->|Texto| PARSE[Extrair campos]
    TYPE -->|Imagem/PDF| Q[Quarentena + antivírus]
    TYPE -->|Áudio| Q
    Q --> MEDIA[Download autenticado e limite próprio]
    MEDIA --> OCR[OCR ou transcrição]
    OCR --> PARSE
    PARSE --> DRAFT[Rascunho: valor, data, tipo, conta e categoria]
    DRAFT --> CONF[Usuário confirma, corrige ou cancela]
    CONF -->|Confirmar| CORE[Comando idempotente no núcleo financeiro]
    CONF -->|Corrigir| DRAFT
    CORE --> AUDIT[Auditoria + resposta + opção desfazer]
```

Esse desenho é uma **recomendação**, não arquitetura da Meta nem dos concorrentes. O WhatsApp não deve gravar uma transação financeira definitiva a partir de uma interpretação probabilística sem confirmação.

### Requisitos mínimos de produto, segurança e privacidade

| Área | Requisito para o Fôlego |
| --- | --- |
| Identidade | Vincular o `wa_id` a uma conta já autenticada por código único e curto ou QR; expirar tentativa; permitir revogação; não confiar apenas no número; exigir autenticação reforçada para exportação, exclusão, banco ou troca de número |
| Consentimento | Opt-in separado e registrável para o canal; finalidade, tipos de mensagem, frequência e saída claras; não usar consentimento do canal como consentimento de Open Finance |
| Integridade do webhook | Validar desafio e `X-Hub-Signature-256` antes de interpretar; usar comparação constante; rejeitar payload fora do schema; guardar segredos em cofre e rotacionar tokens |
| Idempotência | Deduplicar por `message.id`; usar máquina de estados e chave de operação no núcleo; retries do webhook não podem duplicar lançamentos |
| Arquivos | Lista permitida de MIME/extensão, inspeção por conteúdo, limite menor que o máximo da Meta, streaming, quarentena, antivírus, proteção contra arquivos compactados maliciosos e expiração automática |
| OCR/transcrição | Tratar texto extraído como dado não confiável; medir confiança; não executar instruções contidas em comprovantes/áudios; ocultar tokens e dados sensíveis dos logs; permitir correção |
| Confirmação | Responder com resumo explícito de tipo, valor, data, conta, categoria e origem; oferecer confirmar/corrigir/cancelar; permitir desfazer com janela e trilha de auditoria |
| Privacidade | Minimizar mídia bruta, definir retenção própria, documentar Meta e fornecedores no inventário, atender exportação/exclusão, evitar saldo e dívida em notificações sem escolha da pessoa |
| Confiança | Identificar claramente o número oficial, nunca pedir senha bancária, token ou OTP, exibir falhas e baixa confiança, encaminhar casos ambíguos para revisão na web/PWA |
| Operação | Fila para mídia/OCR, timeout e retentativa controlada, fila de erro, rate limit por conta/número, métricas de duplicidade, erro de extração, correção, confirmação e custo |

**Fato de privacidade da plataforma.** A Meta descreve a Cloud API como intermediária: a mensagem chega criptografada ao serviço, é descriptografada na Cloud API e encaminhada à empresa; mensagens podem ter retenção máxima de 30 dias para funções básicas como retransmissão. O Fôlego continua responsável por suas próprias obrigações de proteção de dados e pelas escolhas de fornecedores. [Privacidade e segurança da Cloud API](https://developers.facebook.com/documentation/business-messaging/whatsapp/data-privacy-and-security/).

### Escopo sugerido do piloto

**Hipótese.** O menor piloto útil aceita apenas texto e áudio curto para despesa/receita, cria rascunho e exige confirmação. Foto/PDF entra depois de existirem quarentena, antivírus, OCR, limites e métricas de correção. Consulta, alteração e exclusão completas permanecem na web/PWA.

Critérios para decidir avanço:

- taxa de mensagens interpretadas com todos os campos essenciais;
- proporção corrigida antes da confirmação;
- duplicidades bloqueadas em retentativas;
- tempo entre mensagem e rascunho;
- uso de “desfazer” e incidentes de conta/número incorreto;
- custo total por usuário ativo e por lançamento confirmado;
- adesão e revogação do canal.

## Recomendações de implementação para handoff

Estas recomendações são insumos para @pm, @architect, @ux-design-expert, @sm/@po e não constituem stories nem autorizam código.

1. **Preservar o fluxo manual como primeiro valor.** O SaaS deve funcionar antes da conexão bancária, seguindo o requisito CLI First e permitindo testes sem dados reais.
2. **Provar uma jornada principal.** Cadastro → conta manual → três movimentos → dívida → meta de reserva → resumo do mês. O objetivo é medir tempo para primeiro entendimento, não quantidade de telas visitadas.
3. **Modelar proveniência e conciliação.** Cada movimento precisa distinguir manual, banco, importação e previsão, com chave de idempotência e resolução de duplicidade.
4. **Separar conta, perfil e conexão.** Uma identidade pode, futuramente, participar de mais de um perfil, mas dados e autorização bancária pertencem a um escopo explícito; compartilhamento familiar continua fora da primeira etapa até existir requisito.
5. **Começar mobile com PWA.** Validar instalação, login, edição, offline e sincronização. Abrir decisão de app nativo depois de métricas e pesquisa de necessidade.
6. **Cobrar pela automação somente após provar custo e confiabilidade.** O plano manual pode ser gratuito ou teste; os níveis conectados devem refletir custo por conexão e suporte. Valores permanecem decisão de produto.
7. **Fazer confiança visível.** Mostrar finalidade do dado, consentimento, instituição, data da última atualização, revogação, exportação e exclusão dentro do produto.
8. **Usar a vantagem de domínio.** Priorizar dívida e reserva em vez de buscar paridade total com relatórios, investimentos, IA e marketplace.

## Documentação que a pesquisa indica como necessária

Antes de iniciar SAAS-01, a equipe de produto ainda deve transformar os achados em artefatos próprios:

1. **PRD do SaaS:** segmento inicial, problema, jornada, FRs, NFRs, métricas e limites.
2. **Plano de validação:** entrevistas e protótipo com pessoas físicas; critérios de ativação, compreensão e confiança.
3. **Contrato de experiência web/mobile:** capacidades da PWA, estados offline/sincronizando, acessibilidade e gatilhos que justificariam app nativo.
4. **Contrato de dados e privacidade:** inventário, finalidade, retenção, exportação, exclusão e papéis LGPD.
5. **Contrato de integração bancária:** estados de consentimento, atraso, revogação, duplicidade, ownership e custo por conexão.
6. **Hipóteses de plano e preço:** unidade de valor, limites, custo do provedor e roteiro de teste, sem preço final presumido.
7. **Story SAAS-01:** criada por @sm ou @po com critérios de aceitação e testes negativos de isolamento, conforme a Constitution.
8. **Decisão de naming:** candidatos, pesquisa profissional, classes, titular e critério de abandono do codinome Fôlego antes de presença pública.
9. **Contrato do canal WhatsApp:** vínculo de identidade, opt-in/opt-out, schemas, estados, idempotência, mídia, retenção, confirmação, reversão, custos e resposta a incidentes.

## Questões que a pesquisa não resolve

- Quantas pessoas realmente abandonam planilhas ou apps bancários por um produto independente?
- Qual problema abre a primeira sessão: falta de visão mensal, dívida, ansiedade, reserva ou automatização?
- Quanto essas pessoas pagariam e por qual unidade de valor?
- PWA satisfaz o uso diário ou notificações, biometria e distribuição de loja tornam app nativo necessário?
- Usuários aceitam Open Finance antes de perceber valor manual?
- Qual combinação de dívida e reserva melhora decisões sem sugerir aconselhamento financeiro individual?

Essas perguntas exigem pesquisa com usuários e experimento; páginas de concorrentes não respondem por elas.

## Fontes primárias consultadas

Todas acessadas em 15/10/2026.

### Mercado e regulação

- [Banco Central — FAQ do Open Finance](https://www.bcb.gov.br/meubc/faqs/s/open-finance)
- [Banco Central — cinco anos de Open Finance](https://www.bcb.gov.br/detalhenoticia/20800/noticia/https%3A/www3.bcb.gov.br/mec-circulante)
- [ANPD — guia de segurança para agentes de pequeno porte](https://www.gov.br/anpd/pt-br/assuntos/noticias/anpd-publica-guia-de-seguranca-para-agentes-de-tratamento-de-pequeno-porte)

### Organizze

- [Planos](https://www.organizze.com.br/planos/)
- [O que é o Organizze](https://ajuda.organizze.com.br/hc/pt-br/articles/6105543338771-O-que-%C3%A9-o-Organizze)
- [Primeiros passos na web](https://ajuda.organizze.com.br/hc/pt-br/articles/7225843037715-Come%C3%A7ando-a-usar-o-Organizze-na-Web)
- [Conexão Bancária](https://ajuda.organizze.com.br/hc/pt-br/articles/34229891699475-O-que-%C3%A9-a-Conex%C3%A3o-Banc%C3%A1ria-no-Organizze)
- [Primeira conexão](https://ajuda.organizze.com.br/hc/pt-br/articles/40336994632211-Web-Conex%C3%A3o-Banc%C3%A1ria-Como-fazer-a-primeira-Conex%C3%A3o)
- [Integração com assistentes de IA](https://ajuda.organizze.com.br/hc/pt-br/articles/53424370501523-Como-conectar-a-Organizze-com-assistentes-de-IA)

### Mobills

- [Página do gerenciador](https://www.mobills.com.br/pricing/)
- [Guia de uso](https://www.mobills.com.br/blog/mobills/como-utilizar-o-mobills/)
- [Mobills Pro e Open Finance](https://lp2.mobills.com.br/mobills-pro)
- [Termos do gerenciador](https://www.mobills.com.br/blog/wp-content/uploads/2025/09/Termos-de-Uso-Gerenciador-Financeiro-PFM-10.09.2025.pdf)
- [Aviso de privacidade](https://www.mobills.com.br/blog/wp-content/uploads/2025/08/Aviso-de-Privacidade-Mobills-Agosto-de-2025.docx.pdf)

### Nunto

- [Produto e planos](https://nunto.com.br/)
- [Termos](https://nunto.com.br/termos/)
- [Política de privacidade](https://nunto.com.br/privacidade/)

### Naming e propriedade intelectual

- [App Store — Fôlego: Controle Financeiro](https://apps.apple.com/br/app/f%C3%B4lego-controle-financeiro/id6794407181)
- [Google Play — Fôlego: Controle Financeiro](https://play.google.com/store/apps/details?id=br.tec.margraf.financas)
- [Fôlego — controle financeiro pessoal na web](https://folego.tec.br/)
- [Google Play — Fôlego rural](https://play.google.com/store/apps/details?id=com.agroger.folegoapp)
- [Fôlego rural — site](https://folegoapp.com.br/)
- [INPI — Busca de Marcas](https://busca.inpi.gov.br/pePI/)
- [INPI — Marcas](https://www.gov.br/inpi/pt-br/servicos/marcas)
- [INPI — Classificação de produtos e serviços](https://www.gov.br/inpi/pt-br/servicos/marcas/classificacao-marcas/classificacao)
- [INPI — FAQ de programas de computador](https://www.gov.br/inpi/pt-br/acesso-a-informacao/perguntas-frequentes/programas-de-computador)
- [Gov.br/INPI — solicitar registro de programa de computador](https://www.gov.br/pt-br/servicos/solicitar-o-registro-de-programa-de-computador)
- [INPI — diretrizes de invenções implementadas por computador](https://www.gov.br/inpi/pt-br/servicos/patentes/consultas-publicas/arquivos/2020_11_16___diretrizes_iic___versao_final.pdf)

### WhatsApp

- [Meta — visão geral da WhatsApp Business Platform](https://developers.facebook.com/documentation/business-messaging/whatsapp/about-the-platform/)
- [Meta — referência do webhook de mensagens](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/messages)
- [Meta — criação e validação de endpoint](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/create-webhook-endpoint)
- [Meta — mídia e download](https://developers.facebook.com/documentation/business-messaging/whatsapp/business-phone-numbers/media)
- [Meta — áudio](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/audio-messages)
- [Meta — documentos](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/document-messages)
- [Meta — imagens](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/image-messages)
- [Meta — preços](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/)
- [Meta — opt-in](https://developers.facebook.com/documentation/business-messaging/whatsapp/getting-opt-in/)
- [Meta — privacidade e segurança da Cloud API](https://developers.facebook.com/documentation/business-messaging/whatsapp/data-privacy-and-security/)
- [Google Play — Monely](https://play.google.com/store/apps/details?id=com.monely.app)
- [Hoje Gastei](https://hojegastei.com.br/)
- [Tostão](https://www.apptostao.com.br/)
- [ZapGastos — planos](https://app.zapgastos.com/pricing)

## Parecer do Analyst

Há espaço para o produto, mas não porque falte gerenciador financeiro no mercado. A oportunidade está em um recorte mais específico e verificável: ajudar a pessoa a transformar movimentos em um plano de dívida e reserva, sem esconder a origem ou as limitações do dado.

Para implementar com menos suposições, a pesquisa deve alimentar primeiro o PRD, a validação de usuários e a decisão de nome. A arquitetura proposta é compatível com os padrões observados, e o WhatsApp pode ser testado depois do núcleo de identidade/idempotência como canal de rascunho confirmado. Os riscos mais importantes agora são investir publicamente em um nome já ocupado no segmento e expandir para paridade de funcionalidades antes de provar que a jornada dívida → margem mensal → reserva é compreendida e usada.
