# Finanças pessoais — ECC Product Lens

Data: 11/10/2026. Fonte: pedido e respostas de Pedro neste chat.

## Problema e público

Pedro quer controlar gastos, organizar o pagamento das dívidas e começar a investir. Uso pessoal confirmado. Registro conectado às contas bancárias confirmado. Frequência de uso, renda, bancos e valores ainda não informados; não inferir.

## Hipótese e primeiro valor

Unificar movimentos e saldo mensal, tornar visíveis dívidas e metas e ajudar Pedro a decidir quanto pode destinar a cada objetivo. O primeiro valor é ver receitas, despesas e resultado do mês com fonte e data visíveis. Não há validação de mercado porque não foi solicitado um produto comercial.

## Escopo da primeira entrega

- Visão mensal com movimentos, categorias e origem.
- Cadastro e acompanhamento de dívidas; pagamentos registrados e simulação educativa com taxa fornecida.
- Meta de reserva, contribuições e planejamento sem promessa de rentabilidade.
- App web responsivo instalável no celular (PWA).
- Integração de leitura bancária via provedor, com credenciais somente no servidor e consentimento no fluxo oficial.
- Demonstração opcional isolada dos dados pessoais e backup validado.

Escolhas de implementação são revisáveis. Cadastro manual é apoio ao teste e a dados que o banco não cobre; não substitui a conexão bancária solicitada.

## Métricas observáveis

1. Pedro consegue consultar o resultado do mês e identificar os maiores gastos.
2. Consegue registrar uma dívida e compreender as hipóteses de um cenário de quitação.
3. Consegue estabelecer e acompanhar a meta de reserva.
4. Consegue consentir conexão, importar movimentos sem duplicação e ver última consulta — pendente de provedor e teste real.

## Limites e riscos reais

Não movimentar dinheiro, contratar crédito, negociar dívidas nem executar investimentos. Simulações não conhecem CET, multas ou renegociações sem dados fornecidos. Primeira persistência no navegador, sem sincronização entre dispositivos nem garantia contra perda do dispositivo. Backup contém dados sensíveis e precisa ser protegido pelo usuário. Operação bancária no celular fora do host exige backend privado com autenticação e HTTPS, ainda sem configuração.

## Decisão

Prosseguir com uma primeira versão testável. Conexão bancária real permanece dependente de credenciais do provedor, consentimento, banco coberto e ambiente privado acessível ao celular. Nenhum desses estados pode ser representado como conectado sem evidência.

## Fontes primárias

- Pluggy Quick Start: https://docs.pluggy.ai/en/docs/quickstart
- Widget / ambientes: https://docs.pluggy.ai/en/docs/connect-widget/environments
- Banco Central / cidadania financeira: https://www.bcb.gov.br/cidadaniafinanceira/indexcidadaniafinanceira

## Atualização de direção — preparação para SaaS B2C

Data: 15/10/2026. Pedro decidiu preparar o Fôlego para uso por pessoas físicas, cada uma com conta e dados isolados. A primeira direção é preservar o aplicativo privado como piloto e evoluir por etapas para identidade própria, privacidade, integração bancária comercial por usuário, assinatura e operação pública.

O desenho técnico e os gates estão em [SAAS-ARCHITECTURE.md](./SAAS-ARCHITECTURE.md). Esta atualização não define preço, provedor de autenticação, gateway, contrato Open Finance ou lançamento público. Também não autoriza migrar os dados pessoais do piloto, publicar o Site atual ou iniciar cobrança.
