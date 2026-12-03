# Conectar seus bancos ao Fôlego

Este app é de uso pessoal. O caminho é **Meu Pluggy → conector MeuPluggy → Fôlego**. A integração técnica não substitui a autorização do titular. Nenhuma conta está conectada só por abrir esta tela.

## 1. Autorize seus bancos

Crie sua conta em [Meu Pluggy](https://meu.pluggy.ai). Conecte cada banco pelo fluxo oferecido pelo provedor e aprove no banco quando solicitado. Inter, Banco do Brasil e Nubank constam no guia do provedor, mas a disponibilidade da sua modalidade e o sucesso da autorização precisam ser confirmados nessa etapa. O plano pessoal informado pela documentação é gratuito, limitado a cinco conexões e sem uso comercial.

## 2. Disponibilize os dados na API

Entre no [Dashboard Pluggy](https://dashboard.pluggy.ai) com a **mesma conta**. Siga [o guia oficial](https://meu.pluggy.ai/api-guide): Applications → sua aplicação → Demo → Connect Account → **MeuPluggy**. Se houver personalização de conectores, habilite MeuPluggy em Customization → Connectors → grupo Personal → Direct Connectors.

Use MeuPluggy nessa etapa. Selecionar o próprio banco no Dashboard abre outro fluxo. Cada banco autorizado aparece como um item espelhado na aplicação. Em Connected Items, copie o **itemId** de cada item; a listagem `/v2/items` não está disponível para contas Meu Pluggy.

## 3. Configure o servidor privado

O responsável pela implantação configura quatro valores de runtime no Sites. Eles não entram no navegador, no backup financeiro, no Git ou no chat:

| Chave | Valor |
| --- | --- |
| `PLUGGY_CLIENT_ID` | Client ID da aplicação no Dashboard. |
| `PLUGGY_CLIENT_SECRET` | Client Secret da mesma aplicação, tratado como segredo. |
| `PLUGGY_PERSONAL_ITEM_IDS` | Até cinco itemIds autorizados, separados por vírgula. |
| `PLUGGY_OWNER_USER_ID` | Código da sua conta exibido pelo Fôlego em Bancos → Como ativar a conexão. |

Os quatro valores devem ser armazenados como secrets de runtime. O servidor só permite consultar os itemIds da lista e somente quando a sessão pertence ao usuário configurado. Um itemId enviado pelo navegador não cria uma autorização nova.

Para preparar os valores neste computador sem colar secrets no chat, copie `.env.bank.example` para `.env.bank`, dentro de `outputs/financas-pessoais/`, e preencha no editor local. O arquivo `.env.bank` é ignorado pelo Git. Não o coloque em pastas públicas ou compartilhe seu conteúdo. Depois da configuração dos secrets no Sites, é necessário implantar uma versão para aplicá-los. A CLI pode verificar o provedor antes da implantação:

```sh
npm run cli:bank -- status
npm run cli:bank -- verify
```

O comando `verify` consulta o provedor e imprime apenas contagens e estados, sem imprimir movimentos, contas completas, tokens ou secrets. Sem credenciais, ele informa a pendência. O arquivo local serve para preparar a configuração; sua presença sozinha não ativa o site publicado.

## 4. Importe no Fôlego

Abra **Bancos → Verificar configuração**. Depois da ativação, cada conexão configurada oferece **Buscar movimentos**. A consulta importa somente movimentos efetivados de contas `BANK` em reais. Cartões, moedas diferentes e lançamentos pendentes ficam fora desta versão, com contagens de exclusão.

Os movimentos importados recebem origem Banco e identificador externo. Consultar novamente atualiza os registros, sem criar cópias. A classificação e os vínculos de pagamentos/aportes são preservados; alterações incompatíveis em valores vinculados exigem revisão. Confirme transferências entre suas próprias contas e concilie pagamentos já registrados manualmente para não contar a mesma saída duas vezes.

Há limites de 5.000 movimentos, 50 contas e 40 páginas por consulta. Respostas grandes ou com movimentos confirmados inválidos são recusadas por inteiro. O snapshot completo do Fôlego permanece limitado a 1 MiB; uma importação que não caiba recebe erro, sem truncar seu histórico.

O salvamento usa a revisão atual do banco privado. Se outro aparelho alterou os registros, a importação não sobrescreve silenciosamente a versão nova: o Fôlego mostra o conflito e preserva a tentativa para recuperação.

## Atualização e revogação

Segundo o provedor, o Meu Pluggy atualiza os itens espelhados aproximadamente a cada 24 horas. **Buscar movimentos** consulta o que já está disponível; não força uma atualização no banco. O Fôlego não mantém um webhook ou uma rotina bancária enquanto o app está fechado nesta versão.

**Remover do Fôlego** remove o vínculo mostrado no app e preserva os movimentos importados. Para interromper o acesso de fato, revogue a conexão no Meu Pluggy/banco e retire o itemId da configuração do servidor. Remover o vínculo no Fôlego não revoga consentimento bancário.

## Evidência e limites

Testes com respostas sintéticas verificam o contrato, os filtros, a autorização e a importação. Eles não comprovam uma conexão com seu banco. A operação real só pode ser confirmada depois de criar a conta, fornecer a configuração no servidor, autorizar o compartilhamento e consultar os movimentos com sucesso. O app acompanha gastos, dívidas e metas; não executa pagamentos nem investimentos.

Fontes oficiais verificadas em 13/10/2026: [uso pessoal pela API](https://docs.pluggy.ai/en/docs/guides/meu-pluggy-personal-use), [guia Meu Pluggy](https://meu.pluggy.ai/api-guide). Condições do provedor podem mudar.
