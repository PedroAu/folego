# Fôlego SaaS — especificação de experiência

Data: 15/10/2026

Responsável pelo documento: UX Design Expert

Estado: especificação para planejamento e validação; não autoriza implementação, publicação, contratação, cobrança, migração de dados pessoais nem integração externa.

## 1. Propósito e fontes

Esta especificação transforma o PRD em jornadas, estados, conteúdo e critérios de validação para a PWA desktop/mobile. Ela preserva o piloto privado, respeita a fundação técnica da SAAS-01 e descreve fases futuras sem pressupor fornecedor, preço, prazo, capacidade ou meta numérica ainda não aprovados.

Fontes normativas:

- [`PRD-SAAS.md`](./PRD-SAAS.md): escopo, requisitos, fases, gates e métricas a observar;
- [`DESIGN-CONTRACT.md`](./DESIGN-CONTRACT.md): direção visual, hierarquia, estados e comportamento responsivo do piloto;
- [`WEB-MOBILE-STRATEGY.md`](./WEB-MOBILE-STRATEGY.md): PWA primeiro, viewports, instalação, offline e limite do service worker;
- [`SAAS-ARCHITECTURE.md`](./SAAS-ARCHITECTURE.md): módulos, identidade, privacidade, Open Finance, billing e operação;
- [`ADR-011-IDENTITY-SESSIONS.md`](./ADR-011-IDENTITY-SESSIONS.md): `account_id`, sessões, autenticação recente e falhas;
- [`WHATSAPP-INTEGRATION-ARCHITECTURE.md`](./WHATSAPP-INTEGRATION-ARCHITECTURE.md): vínculo do número, propostas, confirmação e reversão;
- [`SAAS-01.story.md`](../../../docs/stories/SAAS-01.story.md): escopo autorizado para desenvolvimento local e critérios técnicos da fundação.

## 2. Decisões autônomas de especificação

- **[AUTO-DECISION] Como representar o escopo temporal? →** Usar as fases do PRD como referência de produto e marcar cada fluxo com seu primeiro marco permitido. Motivo: evita que uma jornada futura seja interpretada como compromisso da SAAS-01.
- **[AUTO-DECISION] Quem é a pessoa principal? →** “Pessoa convidada” na beta e “pessoa titular da conta” nas jornadas permanentes. Motivo: não há pesquisa que sustente personas demográficas ou comportamentais mais específicas.
- **[AUTO-DECISION] Qual é a ação primária do primeiro uso? →** Na beta manual, cadastrar o primeiro movimento; conectar banco só aparece quando a beta bancária estiver aprovada. Motivo: o contrato visual do piloto oferece ambas, mas o PRD coloca Open Finance depois da beta manual.
- **[AUTO-DECISION] Como tratar WhatsApp? →** Sempre criar proposta pendente e exigir confirmação no modo inicial. Motivo: o PRD proíbe alteração direta diante de ausência ou ambiguidade e a arquitetura do canal define confirmação como padrão inicial.
- **[AUTO-DECISION] Como tratar exclusão e cancelamento? →** Separar cancelamento de assinatura, revogação bancária, desvinculação do WhatsApp e encerramento da conta. Motivo: cada ação tem efeitos, reversibilidade e dependências diferentes.

## 3. Fases e limites visíveis

| Marco | O que a experiência pode mostrar | O que deve permanecer ausente ou bloqueado |
| --- | --- | --- |
| Piloto preservado | Experiência privada atual, identidade externa atual e dados do proprietário | Linguagem de serviço público; migração implícita; acesso comercial ao fluxo bancário pessoal |
| SAAS-01 — fundação | Regressão da PWA existente, estados honestos de conta/sessão/sync, compatibilidade local e migração somente em ensaio autorizado | Cadastro público; recuperação própria; MFA/passkey; privacidade completa; Open Finance comercial; cobrança; WhatsApp; mudança visual ampla |
| Beta privada manual | Convite, onboarding, login, recuperação aprovada, conta/sessões, registro manual, exportação/exclusão, suporte e PWA instalável | Cobrança ou conexão bancária como requisito de ativação |
| Beta WhatsApp | Vínculo oficial, envio, processamento, proposta, esclarecimento, confirmação, rejeição, reversão e desvinculação | Automação via WhatsApp Web; gravação direta de entrada ambígua; fornecedor presumido |
| Beta Open Finance | Consentimento oficial, conexão por conta, sincronização, reconexão, revogação e revisão de importados | Uso comercial do Meu Pluggy pessoal; instituição “conectada” sem evidência atual |
| Beta paga | Oferta validada, checkout hospedado, entitlement, falha, cancelamento, estorno e restauração aprovados | Preço, período gratuito, gateway ou limite inventado |
| Lançamento público | Cadastro gradual, operação, privacidade, suporte e segurança aprovados | Promessa de escala, disponibilidade ou cobertura sem medição |
| Mobile nativo futuro | Cliente próprio sobre a mesma API, após discovery e ADR | Projeto de loja ou promessa de biometria/push antes do gate |

As trilhas WhatsApp e Open Finance podem ser priorizadas separadamente após a fundação e a beta manual. A tabela não autoriza execução paralela nem determina qual vem primeiro.

## 4. Princípios de experiência

1. **Propriedade compreensível.** A pessoa entende que os dados pertencem à conta autenticada. Email, nome e telefone são atributos; não são prova de propriedade nem mecanismo de fusão.
2. **Estado antes da ação.** Toda superfície crítica informa se o dado está confirmado, local, pendente, em conflito, indisponível, importado ou proposto.
3. **Preservar trabalho.** Erro, perda de rede, troca de sessão e conflito não descartam silenciosamente uma tentativa local.
4. **Consentimento legível e revogável.** Banco e WhatsApp mostram finalidade, escopo, estado e ação de revogação sem esconder consequências.
5. **Confirmação proporcional ao risco.** Migração, restore, exportação, exclusão, vínculo de identidade, vínculo de canal e cobrança exigem resumo do efeito e autenticação recente quando o contrato determinar.
6. **Cálculo explicável.** Resultado mensal, dívida, meta e simulação ficam próximos das premissas e limites; o produto não chama projeção de saldo oficial.
7. **PWA como experiência completa da beta.** Desktop e mobile têm as mesmas capacidades essenciais, ajustando organização e navegação ao espaço.
8. **Linguagem financeira sem promessa.** O produto organiza registros e cenários; não movimenta dinheiro, recomenda investimento nem garante resultado.

## 5. Arquitetura de informação

### 5.1 Mapa da beta privada manual

```text
Convite
└── Acessar Fôlego
    ├── Login / retorno seguro
    ├── Termos e aviso aplicáveis
    └── Primeiro acesso
        ├── Conta vazia
        ├── Migração do piloto, somente para titular elegível
        └── Primeiro registro

Área autenticada
├── Início
│   ├── Período e resultado do mês
│   ├── Estado de sincronização
│   ├── Movimentos recentes
│   └── Próximos passos
├── Movimentos
├── Dívidas
├── Metas
├── Histórico e backup
├── Suporte
└── Conta e privacidade
    ├── Perfil e preferências permitidas
    ├── Segurança e sessões
    ├── Exportar dados
    ├── Solicitações de privacidade
    └── Encerrar conta
```

### 5.2 Extensões futuras

```text
Área autenticada
├── Conexões
│   ├── Open Finance
│   │   ├── Consentimento e finalidade
│   │   ├── Instituições conectadas
│   │   ├── Estado e última sincronização
│   │   └── Reconectar / interromper / revogar
│   └── WhatsApp
│       ├── Vincular número
│       ├── Propostas pendentes
│       ├── Histórico de origem
│       └── Desvincular
└── Plano e cobrança
    ├── Plano atual e permissões
    ├── Checkout hospedado
    ├── Cobranças e estado
    └── Cancelar / restaurar acesso
```

### 5.3 Navegação desktop e mobile

| Destino | Desktop | Mobile PWA |
| --- | --- | --- |
| Início, Movimentos, Dívidas, Metas | Sidebar persistente conforme contrato visual | Navegação inferior para destinos de maior frequência; demais em “Mais” |
| Criar movimento | Ação primária no conteúdo e atalho contextual | Ação primária alcançável com uma mão, sem cobrir conteúdo ou foco |
| Histórico, Conexões, Plano, Suporte, Conta | Sidebar ou menu de conta, com agrupamento semântico | Tela “Mais” e subníveis com retorno claro |
| Estado de sincronização | Próximo do período/resumo e no cabeçalho quando exigir atenção | Faixa compacta próxima ao topo; detalhes abrem tela ou sheet acessível |
| Ações destrutivas | Dentro da área correspondente, nunca na navegação principal | Dentro da tela de detalhe, com confirmação e efeito descrito |

## 6. Modelo comum de estados

| Estado | Sinal para a pessoa | Ação disponível | Regra de integridade |
| --- | --- | --- | --- |
| Carregando | Texto específico sobre o que está sendo consultado | Cancelar apenas quando seguro; demais ações incompatíveis desabilitadas | Não substituir dado confirmado por esqueleto após já carregado |
| Vazio | Ausência real, com explicação curta | Próxima ação contextual | Nunca preencher com números fictícios tratados como reais |
| Salvo localmente | “Salvo neste dispositivo; envio pendente” | Tentar novamente, ver pendências | Não anunciar sincronização |
| Sincronizando | Progresso indeterminado ou etapa, sem promessa de tempo | Continuar usando capacidades seguras | Mutação mantém ID idempotente |
| Confirmado | Revisão/data da confirmação quando útil | Continuar fluxo | Representa aceite do servidor, não saldo bancário oficial |
| Offline | “Sem conexão; mostrando a última cópia confirmada” | Ver dados, criar tentativa quando suportado, exportar pendência em conflito | Sessão/API/respostas financeiras não entram no service worker |
| Parcial | Campos ou origem indisponíveis identificados | Corrigir, completar ou continuar com limite explícito | Não inferir taxa, cobertura, data ou saldo |
| Conflito | Versão local e nuvem diferenciadas | Carregar nuvem ou exportar tentativa local; restore quando aplicável | Nunca aplicar “última escrita vence” em silêncio |
| Erro recuperável | Causa em linguagem simples + correlation ID copiável em detalhes | Tentar novamente, preservar dados, abrir suporte | Não exibir stack, token, identidade externa ou dado financeiro bruto |
| Erro bloqueante | Ação interrompida e caminho seguro | Voltar, autenticar novamente ou suporte | Nenhuma mutação parcial é apresentada como concluída |
| Sucesso | Confirmação acessível e mudança refletida no conteúdo | Próximo passo | Toast não é a única evidência persistente |
| Permissão/consentimento | Estado “não conectado”, “revogado” ou “requer ação” | Iniciar fluxo oficial ou revisar instruções | Acesso nunca nasce de parâmetro do cliente |

Todas as atualizações assíncronas críticas devem ser anunciadas por região live adequada, sem roubar foco. Cor e ícone podem reforçar o estado, mas o texto deve ser suficiente.

## 7. Jornadas detalhadas

### 7.1 Convite, onboarding e primeiro acesso — beta privada

**Pré-condição:** convite válido, política de entrada controlada ativa e
elegibilidade decidida pelo servidor. A primeira beta operacional exige 18 anos
ou mais. A jornada de 16 e 17 anos fica no roteiro, condicionada à política
versionada de Jurídico/Privacidade. A autenticação de responsável, quando
aplicável nessa futura jornada, não cria acesso implícito aos dados financeiros
da pessoa adolescente.

1. O convite informa que o acesso é individual, qual ambiente será aberto e que banco/cobrança podem não estar disponíveis nesta fase.
2. A pessoa aciona “Acessar Fôlego”. Link inválido, expirado, já aceito, revogado ou incompatível deve explicar o estado sem revelar se outro email/conta existe. `Aceito` é terminal e nova tentativa é replay recusado. Reemissão invalida o convite anterior, e tentativas concorrentes não criam duas contas.
3. O provedor autentica a pessoa; o retorno aceita somente destino interno seguro.
4. O servidor valida convite e elegibilidade e então resolve ou cria a conta por identidade verificada. Pessoa com menos de 18 anos não recebe conta nessa beta; informação insuficiente ou revisão obrigatória preserva o estado para retomada. A interface não solicita nem permite escolher `account_id`.
5. Termos e aviso aplicáveis são mostrados apenas quando aprovados; aceite obrigatório informa versão e permite abrir o texto antes de confirmar.
6. O produto mostra uma das entradas:
   - **conta vazia:** explicar que ainda não há registros e oferecer “Cadastrar primeiro movimento”;
   - **piloto elegível:** mostrar prévia da associação, origem, contagens verificáveis e ação explícita de confirmar migração;
   - **conta existente:** carregar a última cópia confirmada e indicar pendências do dispositivo;
   - **conta bloqueada/em exclusão:** restringir a tela ao estado e às ações autorizadas.
7. A primeira configuração confirma pt-BR, BRL e fuso aplicável sem transformar esses atributos em mecanismo de autorização.
8. O primeiro movimento passa pela validação do domínio e termina com estado de salvamento claro.

**Falhas e recuperação:** 401 retorna ao login preservando apenas entrada não sensível; 403 não cria conta; 503 oferece tentativa posterior; conflito de conta esperada retorna 409 antes de gravar.

**Fora da SAAS-01:** convite completo, aceite legal operacional e primeira configuração constituem experiência da beta/SAAS-02/07. Na SAAS-01, validar somente compatibilidade, resolução de conta e regressão dos estados existentes.

### 7.2 Login, logout, conta e sessões

**Login:** identificar claramente o provedor/fluxo disponível sem prometer opções não contratadas. Depois do retorno, resolver a conta no servidor e levar ao destino interno solicitado ou ao Início.

**Sessão expirada durante leitura:** manter a tela sem expor novos dados, explicar que é preciso entrar novamente e voltar ao ponto seguro após autenticação.

**Sessão expirada durante mutação:** preservar a tentativa local, não reenviar até nova autenticação e confirmação do `expectedAccountId`.

**Troca de conta/identidade:** se houver pendência, bloquear a troca e oferecer sincronizar, exportar ou descartar de forma explícita. A pendência de A nunca é enviada para B.

**Gerenciar sessões, fase SAAS-02:** listar dispositivo/navegador, atividade e estado sem expor token. A sessão atual é identificada. Revogação de outra sessão pede confirmação; “sair de todas” exige autenticação recente. Logout invalida a sessão no servidor e informa quando dados locais seguros foram limpos.

### 7.3 Recuperação, MFA e passkey — fase SAAS-02

**Recuperação:** a entrada “Não consigo entrar” usa resposta neutra para impedir enumeração. O fluxo confirma uma identidade por contrato aprovado, expira tentativas e informa como retomar. Suporte não recebe senha, token, código ou snapshot financeiro.

**Resultado possível:** solicitação recebida, instrução enviada quando aplicável, link/código inválido ou expirado, conta bloqueada, recuperação concluída, ou encaminhamento seguro ao suporte.

**MFA/passkey:** estratégia, provedor e gatilhos ainda não estão decididos. A UX deve reservar:

- cadastramento com nome do método/dispositivo e alternativa de recuperação aprovada;
- desafio em login ou ação sensível segundo risco;
- lista, renomeação e remoção de métodos com autenticação recente;
- prevenção de bloqueio total antes de remover o último método recuperável;
- códigos/segredos nunca exibidos em logs ou suporte.

SAAS-01 não deve simular que MFA/passkey já protege a conta.

### 7.4 Sincronização, offline, conflito e restauração

1. Ao entrar, carregar a última revisão confirmada da conta autenticada.
2. Separar visualmente revisão confirmada e alterações pendentes.
3. Em offline, permitir leitura da cópia confirmada e apenas as mutações explicitamente suportadas; marcar cada tentativa como local.
4. Ao voltar à rede, reenviar de modo idempotente e anunciar confirmação ou conflito.
5. Em conflito, preservar a tentativa local e mostrar:
   - o que aconteceu em termos compreensíveis;
   - identificação temporal/revisão suficiente para distinguir versões;
   - “Carregar versão da nuvem”;
   - “Exportar minha tentativa”;
   - caminho para histórico/restore quando disponível.
6. Restore mostra a versão escolhida, avisa que criará uma nova revisão e confirma o resultado sem apagar o histórico.
7. Atualização da PWA nunca descarta mutações pendentes; o shell pode ser cacheado, mas API, sessão, exportações e respostas financeiras não.

**Conteúdo recomendado:** “Última cópia confirmada” em vez de “Tudo salvo” quando ainda houver pendência; “Conflito de versões” em vez de “Erro desconhecido”.

### 7.5 Privacidade, exportação e exclusão — SAAS-03/beta privada

**Central de privacidade:** explicar categorias de dados, finalidade, origem, compartilhamentos aprovados, retenção aplicável e canal do titular. Campos jurídicos não definidos aparecem como pendência de produto, não como texto final.

**Exportar dados:** exigir conexão e autenticação recente quando o contrato determinar. Mostrar escopo do arquivo e estado `solicitada → preparando → pronta → expirada/falhou`. O download é privado, tem instrução de armazenamento seguro e nunca é cacheado pelo service worker.

**Corrigir dados:** direcionar correções operacionais para o recurso correspondente e pedidos de titular para o canal aprovado, preservando histórico quando necessário.

**Excluir dados/encerrar conta:**

1. Explicar diferenças entre apagar um registro, cancelar assinatura e encerrar conta.
2. Oferecer exportação antes da confirmação sem torná-la obrigatória.
3. Mostrar o que será excluído, o que pode ser conservado por regra aprovada e os efeitos sobre sessões, banco, WhatsApp e cobrança.
4. Exigir autenticação recente e confirmação inequívoca.
5. Registrar a solicitação e exibir estado acompanhável; não prometer prazo ainda não aprovado.
6. Revogar/encerrar integrações conforme contratos aplicáveis.
7. Confirmar conclusão sem incluir dados financeiros em email, logs ou mensagens.

Conta em `deletion_pending` acessa apenas estado da solicitação e eventual recuperação prevista pela política aprovada.

### 7.6 Open Finance: consentimento, sincronização e revogação — SAAS-04

**Entrada:** “Conectar instituição” fica em Conexões e pode aparecer como ação contextual somente quando a fase estiver habilitada. Registro manual continua disponível.

**Antes do widget:** apresentar finalidade, tipos de dados, instituição escolhida quando conhecida, validade/renovação conforme fluxo oficial e link para privacidade. A interface não afirma cobertura antes de resposta atual do provedor.

**Estados da conexão:** não conectada, iniciando consentimento, aguardando conclusão, conectada, sincronizando, atualizada, degradada, expirada, revogada, requer reconexão, falha e removida do produto.

**Após consentimento:** mostrar instituição, conta mascarada quando aplicável, última tentativa, última atualização conhecida e escopo. “Atualizado” significa que a última sincronização terminou; não significa saldo em tempo real.

**Importação:** distinguir origem importada, evitar duplicidade e permitir revisar classificação/vínculos. Transações pendentes, cartões e moedas não cobertos não são apresentados como disponíveis.

**Interromper e revogar:** diferenciar:

- pausar sincronização no Fôlego;
- remover a conexão do produto;
- revogar consentimento no provedor/instituição, com instruções oficiais quando necessário.

A confirmação explica o efeito sobre novos dados e sobre registros já importados conforme a política aprovada. O fluxo bancário pessoal do piloto não aparece para contas SaaS.

### 7.7 Planos, cobrança e cancelamento — SAAS-05

**Entrada:** Plano e cobrança mostra plano efetivo do servidor, permissões e estado; não aceita plano enviado pelo cliente.

**Oferta:** nomes, preços, período, limites e benefícios permanecem campos a definir após validação. A UX deve suportar comparação acessível sem preencher valores fictícios.

**Checkout:** acontece em fluxo hospedado pelo gateway escolhido futuramente. Antes de sair, resumir plano e condições aprovadas. Ao retornar, mostrar “processando” até webhook conciliado; retorno do browser isoladamente não ativa entitlement.

**Estados:** sem assinatura, checkout iniciado, processamento pendente, ativa, ação de pagamento necessária, falha, cancelamento agendado quando suportado, cancelada, estornada e acesso restaurado. A nomenclatura final deve refletir o contrato do gateway selecionado.

**Cancelar:** informar data/condição efetiva apenas quando recebida da fonte de verdade, consequências sobre funcionalidades e que cancelar assinatura não exclui a conta nem os dados. Permitir confirmação e oferecer estado acompanhável.

**Falha/estorno:** explicar impacto e caminho de suporte sem expor dados completos de cartão. Conciliação e entitlement permanecem server-side.

### 7.8 Encerramento da conta

Encerramento orquestra, sem confundir, quatro efeitos possíveis: invalidar sessões, finalizar entitlement/cobrança, interromper ou revogar conexões e executar a política de exclusão/retenção. A tela final apresenta cada efeito separadamente e só confirma o que o servidor já registrou.

Se alguma etapa externa estiver pendente, a conta mostra estado parcial e próximo passo. Falha em uma integração não reabre silenciosamente acesso financeiro nem apaga a trilha da solicitação.

### 7.9 WhatsApp: vínculo, proposta e confirmação — SAAS-08/beta própria

**Vínculo:**

1. Em sessão autenticada, a pessoa escolhe “Conectar WhatsApp”.
2. A PWA explica finalidade, conteúdos aceitos, tratamento, retenção aprovada e como desvincular.
3. O servidor cria desafio único, de curta duração e uso único.
4. A pessoa envia o desafio ao número oficial ou usa deep link que apenas prepara a mensagem.
5. A PWA mostra aguardando confirmação, vinculado, expirado, recusado ou já vinculado a outra conta, sem revelar a outra conta.
6. Após vínculo, mostrar número mascarado, data e “Desvincular”.

**Entrada e processamento:** mensagem pode estar recebida, na fila, preparando mídia, extraindo, aguardando esclarecimento, aguardando confirmação, confirmada, rejeitada ou com falha. A pessoa recebe retorno curto e pode abrir a PWA para detalhes.

**Proposta:** exibir tipo, valor, data, descrição, categoria, origem e campos incertos. Nenhum conteúdo bruto é tratado como comando. Transferência, duplicidade, parcelamento, múltiplos totais ou campo obrigatório ausente permanecem pendentes.

**Confirmação:** “Confirmar lançamento” usa a mesma validação e revisão do core. Retry da mesma mensagem não cria duplicata. Sucesso relaciona mensagem, proposta e lançamento; “Desfazer” cria nova operação auditável quando permitido, sem apagar a origem.

**Recusa e falha:** mídia excessiva, formato não aceito, conteúdo inseguro ou falha de processamento explica o próximo passo sem repetir conteúdo sensível. PWA/CLI continuam disponíveis quando o canal ou processador falhar.

**Desvinculação:** interrompe novas propostas, mas não apaga automaticamente lançamentos confirmados. Retenção e exclusão seguem a política aprovada.

### 7.10 Suporte e erros

O suporte começa por contexto sanitizado: categoria, etapa, horário, versão, ambiente e correlation ID. A interface oferece “Copiar código de atendimento” sem copiar descrição, valor, saldo, token, cookie, email, `subject`, número completo ou payload.

Categorias mínimas para triagem:

- acesso, convite, recuperação ou sessão;
- registro financeiro/cálculo;
- sincronização, offline, conflito ou restore;
- exportação, exclusão ou privacidade;
- conexão bancária futura;
- plano/cobrança futura;
- WhatsApp futuro;
- acessibilidade.

Mensagens seguem o padrão: **o que ocorreu → o que foi preservado → o que fazer agora → código técnico opcional**. Não culpar a pessoa nem pedir segredo. Indisponibilidade geral deve ser comunicada em superfície própria quando houver estado operacional confiável.

## 8. PWA desktop e mobile

### 8.1 Comportamento compartilhado

- Sem scroll horizontal em 320, 390 e 1440 px.
- Alvos de toque com pelo menos 44 px; foco visível; suporte a `prefers-reduced-motion`.
- Safe areas respeitadas quando instalada.
- Formulários críticos mantêm rótulo, ajuda e erro próximos ao campo.
- Tabelas viram linhas/cartões adaptáveis sem esconder cabeçalhos essenciais.
- Atualizações mantêm pendências e informam quando é seguro recarregar.
- Instalação é opcional; a experiência no navegador continua completa.

### 8.2 Desktop

Sidebar sustenta orientação entre áreas. Resumo mensal e estado de sincronização ficam visíveis sem competir com a ação primária. Diálogos são usados para ações curtas e focadas; fluxos longos, privacidade e configurações usam páginas próprias.

### 8.3 Mobile

Navegação inferior cobre tarefas frequentes e “Mais” concentra áreas secundárias. Bottom sheets só são usados quando foco, teclado virtual, rolagem e leitura por tecnologia assistiva permanecerem previsíveis. Ações fixas não encobrem conteúdo, mensagem de erro ou último campo.

### 8.4 PWA instalada e limitações

Informar como instalar apenas quando o navegador suportar e sem bloquear uso. Quando instalação, offline, passkey ou outra capacidade variar por navegador/dispositivo, explicar a limitação e o caminho alternativo. Validação em aparelho físico é gate da beta externa, não evidência coberta por viewport em emulador.

## 9. Acessibilidade e inclusão

O mínimo é WCAG 2.2 nível AA para os fluxos da fase habilitada.

### Perceptível

- contraste de texto normal de pelo menos 4,5:1, texto grande e controles de pelo menos 3:1;
- estado nunca comunicado apenas por cor; texto acompanha ícone/status;
- gráficos, quando existirem, possuem alternativa textual e dados acessíveis;
- ícones de ação têm nome acessível; imagens decorativas usam alternativa vazia.

### Operável

- todas as ações funcionam por teclado, em ordem lógica, sem armadilha;
- foco é perceptível e volta ao ponto coerente após dialog, erro ou navegação;
- skip link e landmarks existem quando a estrutura justificar;
- gestos têm alternativa; alvos de toque respeitam o contrato de 44 px;
- animação não é necessária para entender sucesso, conflito ou progresso.

### Compreensível

- um `h1` por tela e hierarquia de títulos consistente;
- rótulos persistentes; placeholder não substitui label;
- erros indicam campo, problema e correção; foco vai para resumo ou primeiro erro sem apagar entradas;
- carregamento, offline, conflito, confirmação e falha têm nomes diferentes;
- moeda e data são lidas em pt-BR, mas armazenadas conforme contratos do domínio.

### Robusto

- HTML semântico antes de ARIA; atributos e papéis válidos;
- estados expansíveis usam `aria-expanded`; dialogs têm nome, descrição e foco contido;
- status assíncronos usam live regions com prioridade proporcional;
- teste com axe/jest-axe, teclado e leitor de tela; Chromium, WebKit e aparelho físico conforme o gate da fase.

## 10. Conteúdo e microcopy

### Voz

Calma, direta, concreta e sem julgamento. Usar “você” apenas quando trouxer clareza; evitar infantilização e culpa. Verbos descrevem ações reais: “Cadastrar movimento”, “Exportar tentativa”, “Revogar consentimento”.

### Termos preferidos

| Usar | Evitar | Motivo |
| --- | --- | --- |
| Resultado do mês registrado | Saldo real/disponível | O produto não prova saldo bancário oficial |
| Última atualização conhecida | Em tempo real | Cobertura/atualização precisa de evidência |
| Cenário ou simulação | Recomendação | Não é consultoria financeira |
| Conexão requer atenção | Seu banco está com problema | Não atribuir causa sem evidência |
| Proposta de lançamento | Lançamento concluído | WhatsApp não grava antes da confirmação |
| Cancelar assinatura | Excluir conta | Efeitos diferentes |
| Desvincular WhatsApp | Apagar lançamentos | A origem permanece conforme retenção |

### Estrutura de mensagens

- **Vazio:** “Ainda não há movimentos neste período.” + próxima ação.
- **Offline:** “Sem conexão. Você está vendo a última cópia confirmada.” + estado das pendências.
- **Conflito:** “Há uma versão mais recente na nuvem. Sua tentativa foi preservada.” + escolhas seguras.
- **Erro:** “Não foi possível concluir [ação]. Seus dados [estado de preservação].” + ação + correlation ID em detalhes.
- **Sucesso:** “[Objeto] confirmado.” + onde consultar/editar.

Textos legais, prazo de retenção, SLA, preço e políticas de reembolso só entram após aprovação dos respectivos responsáveis.

## 11. Critérios de validação

### 11.1 Validação da SAAS-01

- a PWA preserva tarefas atuais sem mudança visual ampla;
- contas A e B nunca misturam conteúdo, cache, pendência, histórico ou recibo;
- 401, 403, 409 e 503 apresentam saída segura compatível com o contrato;
- troca de sessão com pendência bloqueia envio para outra conta;
- online, offline, local, sincronizando, confirmado e conflito são distinguíveis em texto;
- conflito preserva tentativa e oferece carregar nuvem ou exportar;
- service worker não guarda API, sessão, exportação ou resposta financeira;
- Chromium e WebKit cobrem 320, 390 e 1440 px, teclado, foco e ausência de scroll horizontal;
- evidência local não é descrita como beta externa, produção ou aparelho físico.

### 11.2 Validação da beta privada manual

- uma pessoa convidada entende o caráter individual da conta e conclui o primeiro acesso;
- conta vazia conduz ao primeiro registro sem apresentar dado fictício como real;
- retorno em outro dispositivo apresenta a revisão confirmada da mesma conta;
- recuperação e revogação de sessão não enumeram contas nem descartam pendências;
- exportação, exclusão e suporte têm estado acompanhável e autenticação recente quando exigida;
- navegação e formulários críticos passam teclado, leitor de tela, contraste, zoom e mobile físico;
- textos de privacidade, retenção e suporte estão aprovados antes de convidar pessoas externas.

### 11.3 Validação de Open Finance

- consentimento é iniciado pela pessoa e vinculado à conta autenticada;
- instituição, finalidade, escopo, estado, última tentativa e última atualização são compreensíveis;
- expiração, erro, reconexão e revogação têm caminhos distintos;
- repetição/replay não duplica movimentos;
- remover conexão não afirma apagar registros importados sem política correspondente;
- teste real ocorre apenas com contrato, cobertura e autorização aplicáveis.

### 11.4 Validação de cobrança

- plano/entitlement exibido coincide com a fonte server-side;
- retorno do checkout não libera acesso antes da conciliação;
- falha, cancelamento, estorno e restauração apresentam efeito e próximo passo;
- cancelamento de assinatura não é confundido com exclusão da conta;
- nenhum dado completo de cartão passa pela aplicação.

### 11.5 Validação de WhatsApp

- vínculo começa em sessão autenticada e desafio de outra conta é recusado;
- entrada produz proposta, nunca mutação silenciosa em caso ambíguo;
- texto, áudio, foto e documento percorrem estados observáveis e seguros;
- retries e eventos fora de ordem não duplicam lançamento;
- confirmação, correção, rejeição, reversão e desvinculação são operáveis pela PWA;
- logs e suporte não contêm número completo, conteúdo, mídia, transcrição ou dados financeiros.

## 12. Rastreabilidade ao PRD

| Área desta especificação | Requisitos do PRD | Evidência esperada |
| --- | --- | --- |
| Convite, login, conta e sessões | FR-001–FR-008; NFR-001–NFR-008 | resolução server-side, estados 401/403/409/503, isolamento e sessão recente |
| Primeiro uso e núcleo financeiro | FR-009–FR-017; NFR-017 | registro, validação, resumo, dívida/meta e linguagem explicável |
| Sync, offline, conflito e restore | FR-018–FR-025; NFR-009–NFR-016 | revisões, idempotência, preservação local, histórico e testes de estado |
| Migração do piloto | FR-026–FR-030; CON-001–CON-004 | prévia, confirmação, ledger, contagens/hashes e rollback |
| PWA desktop/mobile | FR-031–FR-034; NFR-014–NFR-016 | viewports, teclado, foco, instalação e aparelho físico |
| Privacidade e encerramento | FR-035–FR-039; NFR-026–NFR-029 | inventário, exportação, solicitação acompanhável, retenção aprovada |
| Open Finance | FR-040–FR-046; CON-005–CON-006 | consentimento, ownership, sync, reconexão e revogação |
| Planos e cobrança | FR-047–FR-051; CON-007 | entitlement server-side, checkout hospedado, webhooks e cancelamento |
| Desempenho e tarefas longas | NFR-018–NFR-020 | orçamento medido antes da beta, recusa segura e processamento assíncrono |
| Operação e suporte | FR-052–FR-055; NFR-021–NFR-025 | CLI/contratos antes da UI, correlation ID, redaction e runbook |
| WhatsApp | FR-056–FR-066; NFR-030–NFR-036; CON-015–CON-018 | vínculo, proposta, confirmação, segurança de mídia, dedupe e reversão |
| Limites gerais | CON-008–CON-014 | pt-BR/BRL, conta individual, PWA primeiro e ausência de métricas inventadas |

## 13. Lacunas e decisões necessárias

| Lacuna | Impacto na UX | Owner de decisão | Gate |
| --- | --- | --- | --- |
| Provedor público de identidade | Fluxos finais de cadastro, login, recovery, MFA/passkey e mensagens | Product + Architect + Security | Antes da SAAS-02/beta externa |
| Política de convite | Emissão, validade, reenvio, aceite e suporte | Product + Operations | Antes da beta privada |
| Termos, aviso, base/finalidade e retenção | Conteúdo de onboarding, exportação, exclusão e integrações | Privacy/Legal + Product | Antes da beta externa |
| Regras de autenticação recente | Quais ações pedem reautenticação e qual retorno | Security + Architect + Product | Antes da SAAS-02/03/05 |
| Canal e operação de suporte | Contato, triagem, horário, escalonamento e incidente | Operations + Product | Antes da beta externa |
| SLO, RTO e RPO | Mensagens de indisponibilidade e expectativa de recuperação | Architect + DevOps + Product | Antes da beta externa |
| Política offline detalhada | Quais mutações podem nascer offline e limites de fila | Product + Architect | Antes da beta privada |
| Política de exclusão/retorno | Estados, reversibilidade e conteúdo final do encerramento | Privacy/Legal + Architect | Antes da SAAS-03 |
| Provedor/contrato Open Finance | Cobertura, termos, validade, revogação e estados reais | Product + Architect + Privacy | Antes da SAAS-04 |
| Oferta, planos, preço e gateway | Arquitetura de comparação, checkout, cancelamento e mensagens | Product + Finance/Legal + Architect | Antes da SAAS-05 |
| Conta oficial e processadores do WhatsApp | Conteúdo de vínculo, formatos, limites, retenção e falhas | Product + Architect + Security + Privacy | Antes da SAAS-08 |
| Pesquisa com pessoas externas | Linguagem, ativação, valor percebido e necessidade de banco/app nativo | Product + UX Research | Durante beta controlada |
| Matriz final de navegadores e dispositivos | Suporte, mensagens de limitação e gate de release | QA + Product | Antes da beta externa |

Estas lacunas impedem texto final ou implementação das respectivas fases, mas não ampliam a SAAS-01. Não há base aprovada para inventar métricas, preços, prazos, limites comerciais, fornecedor ou promessa de cobertura.
