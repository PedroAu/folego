# Contrato visual — Fôlego (nome provisório)

Produto pessoal de consulta frequente. Primeira ação: conectar banco, cadastrar movimento ou explorar demonstração claramente fictícia. Sem dados, mostrar ausência e ação, nunca números de exemplo como patrimônio real.

Tom calmo e direto: verde floresta para direção e ações; marfim para superfície; terracota para despesas; azul escuro para cenário. Tipografia de sistema sem fontes remotas. Detalhe: linha de progresso em três etapas — organizar, quitar, construir.

Hierarquia: período → resultado do mês e movimentos → compromissos e próximos passos. Sidebar desktop, navegação inferior mobile. Tabelas viram linhas adaptáveis a 320px. Formulários em dialog acessível. Alvos de toque >=44px; foco visível; reduced-motion; nenhum scroll horizontal em 320x568,390x844,1440x900.

| Estado | Gatilho | Feedback / próximo passo |
|---|---|---|
| Loading | Consulta ao backend bancário | Mensagem de consulta; ações concorrentes bloqueadas |
| Empty | Primeiro acesso | Conectar banco ou cadastrar; demonstração opcional |
| Error | Campo inválido, backup inválido, falha API/storage | Erro específico em região live; preservar estado anterior |
| Partial | Provedor não configurado, taxa ausente ou importação incompleta | Marcar dados indisponíveis, não projetar prazo sem taxa |
| Success | Cadastro/pagamento/backup/importação | Toast acessível e atualização dos totais |
| Permission | Falta de configuração bancária ou consentimento | Estado não conectado; acesso só via fluxo oficial |

Evidência de decisões: pedido e respostas do usuário, os três trabalhos solicitados e os estados reais de um app inicialmente sem dados. Fotos ou gráficos decorativos não ajudam essa tarefa; gráficos se baseiam exclusivamente no estado registrado.
