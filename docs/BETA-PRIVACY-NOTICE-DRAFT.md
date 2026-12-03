# Fôlego — aviso de privacidade da beta (rascunho)

Versão: `[PENDENTE]`  
Vigência: `[PENDENTE]`  
Estado: **NÃO PUBLICAR — exige preenchimento, revisão jurídica especializada e teste dos fluxos descritos**

Este texto foi preparado para a beta privada manual por convite. Campos entre colchetes são bloqueadores. Open Finance, cobrança e WhatsApp estão descritos como possibilidades futuras e não podem ser apresentados como ativos antes dos gates próprios.

## 1. Quem trata seus dados

O Fôlego é um produto de organização de finanças pessoais operado por:

- Controlador indicado pelo owner: `Lahai` `[PENDENTE — razão social/identificação cadastral completa e revisão jurídica]`
- CPF/CNPJ, quando aplicável: `[PENDENTE]`
- Endereço: `[PENDENTE]`
- Contato de privacidade: `pedro.guts@gmail.com` `[PENDENTE — validação jurídica e operacional antes da beta externa]`
- Encarregado ou canal equivalente: `[PENDENTE — validar aplicabilidade e forma de divulgação]`

Enquanto essas informações não forem preenchidas e validadas, este aviso não deve ser apresentado a participantes externos como documento vigente.

## 2. O que é a beta

Na beta privada manual, o Fôlego permite que cada pessoa convidada mantenha uma conta individual, registre receitas, despesas, transferências, dívidas e metas, consulte resumos e simulações, sincronize registros entre dispositivos e use cópias de segurança.

O Fôlego não movimenta dinheiro, não paga contas, não contrata crédito, não negocia dívidas, não executa investimentos e não promete rentabilidade. Os cálculos e cenários são recursos educativos baseados nos dados informados pela própria pessoa e não representam saldo bancário oficial nem recomendação financeira profissional.

Nesta fase:

- não há cadastro público irrestrito;
- não há cobrança ativa;
- não há integração comercial multiusuário de Open Finance;
- não há recepção de mensagens ou mídia pelo WhatsApp;
- dados reais não devem ser usados em desenvolvimento ou testes.

## 3. Dados tratados na beta manual

| Categoria | Exemplos | Origem | Para que usamos |
| --- | --- | --- | --- |
| Convite e conta | convite, `account_id`, estado da conta e datas | responsável da beta, pessoa e sistema | controlar acesso e manter conta isolada |
| Identidade e contato | provedor, identificador do provedor, email verificado e último login | pessoa e provedor de identidade | autenticar, recuperar acesso e comunicar assuntos essenciais |
| Sessão e segurança | sessão, revogação, IP e eventos mínimos de segurança | dispositivo e infraestrutura | proteger conta, prevenir abuso e investigar incidentes |
| Preferências | idioma, moeda, fuso e configurações | pessoa e PWA | adaptar a experiência |
| Finanças informadas | movimentos, descrições, valores, datas, categorias, dívidas, taxas, credores, pagamentos, metas e contribuições | pessoa | organizar registros e gerar resumos e simulações |
| Sincronização e histórico | snapshot atual, revisões, pendências, IDs de mutação e recibos de consistência | pessoa e sistema | sincronizar, evitar duplicação, resolver conflitos e restaurar versões |
| Cópia local | última cópia confirmada e alterações pendentes | PWA e dispositivo | permitir continuidade offline e recuperação de conflitos |
| Backups e exportações | arquivo JSON e metadados de geração/restauração | pessoa e sistema | permitir cópia, restauração e atendimento de acesso |
| Suporte e privacidade | pedido, protocolo, resposta e anexos voluntários | pessoa e equipe | resolver problemas e atender direitos |
| Auditoria e telemetria | ação, resultado, rota normalizada, duração, versão e identificador pseudonimizado | sistema | segurança, integridade e estabilidade |

Campos livres podem incluir informação sobre terceiros. Evite inserir documento, endereço, dado de saúde ou outra informação desnecessária de outra pessoa.

## 4. Onde os dados ficam

Os dados da conta podem ficar:

- no navegador/dispositivo, para cópia local e alterações pendentes;
- no banco D1 e na infraestrutura de aplicação, vinculados ao `account_id`;
- em backups e exportações privadas, conforme política aprovada;
- nos provedores de identidade, hospedagem, suporte ou observabilidade que forem contratados e listados.

Lista de fornecedores, países/regiões e subprocessadores: `[PENDENTE — preencher antes da beta externa]`.

Pode haver transferência internacional quando infraestrutura ou fornecedores tratam dados fora do Brasil ou permitem acesso a partir de outro país. Os fluxos, países, mecanismo jurídico e medidas devem ser concluídos e publicados antes da beta externa, de acordo com a regulamentação da ANPD.

## 5. Finalidades e bases legais

Usaremos dados somente para finalidades informadas, como prestar a beta solicitada, autenticar, sincronizar, proteger a conta, atender suporte e direitos e cumprir obrigações aplicáveis.

Base legal por finalidade: `[PENDENTE — validar e inserir matriz aprovada antes da beta externa]`.

Não trataremos “aceitar este aviso” como consentimento genérico. Quando um tratamento depender de consentimento, ele terá pedido separado, finalidade específica e meio gratuito e facilitado de revogação. Tratamentos essenciais ao serviço ou à segurança serão explicados com sua base própria depois da revisão jurídica.

## 6. Compartilhamento

Podemos compartilhar os dados estritamente necessários com operadores contratados para identidade, hospedagem, banco, backup, segurança, observabilidade, suporte e email. A lista efetiva e os papéis estão `[PENDENTES]`.

Também poderemos compartilhar ou conservar dados quando houver obrigação aplicável, ordem válida, exercício de direitos ou necessidade de proteger pessoas e o serviço, sempre dentro dos limites jurídicos revisados.

Não vendemos dados pessoais. Não autorizamos terceiros a usar conteúdo financeiro para publicidade comportamental. Qualquer mudança dessa prática exigiria nova avaliação e transparência destacada.

## 7. Retenção e exclusão

A regra geral proposta é manter cada dado somente pelo tempo necessário à finalidade e às hipóteses de conservação aplicáveis. Os períodos finais ainda dependem de revisão jurídica, contrato e implementação.

- dados financeiros e snapshots: enquanto a conta e o registro forem mantidos, com política pós-encerramento pendente;
- histórico e recibos de mutação: por janela recuperável/antirreplay a definir;
- sessões: até expiração ou revogação;
- exportações temporárias: por prazo curto a definir;
- logs e suporte: pelo período proporcional e aprovado;
- backups: por janela de recuperação a definir; uma restauração não deve reativar conta excluída;
- registros de incidentes abrangidos pela regra da ANPD: pelo período legal aplicável.

Após exclusão, dados podem permanecer restritos quando uma hipótese legal de conservação for aplicável. A resposta deve informar a categoria e a razão. Cópias que você baixou ficam sob seu controle e precisam ser apagadas no seu próprio dispositivo, se essa for sua escolha.

## 8. Segurança e isolamento

O desenho prevê separação por conta, autenticação no servidor, histórico por `account_id`, criptografia em trânsito, acesso mínimo, logs sem conteúdo financeiro bruto e backups protegidos. A beta externa depende de testes negativos entre duas contas, restauração, exclusão, revogação de sessão e resposta a incidentes.

Nenhum sistema é livre de risco. Se você suspeitar de acesso indevido, use `[CANAL DE SEGURANÇA PENDENTE]` e não envie senhas, tokens ou dados financeiros completos por email ou chat.

## 9. Seus direitos

Conforme o caso e a legislação aplicável, você pode pedir:

- informação, confirmação e acesso;
- correção de dados incompletos, inexatos ou desatualizados;
- anonimização, bloqueio ou eliminação de dados desnecessários, excessivos ou tratados em desconformidade;
- portabilidade, nos termos da regulamentação aplicável;
- informação sobre compartilhamentos;
- eliminação de dados tratados com consentimento, ressalvadas hipóteses legais de conservação;
- revogação de consentimento, quando essa for a base;
- oposição a tratamento irregular;
- revisão e explicação de decisão unicamente automatizada que afete seus interesses, quando aplicável;
- peticionamento perante a ANPD e órgãos de defesa do consumidor.

Canal indicado: `pedro.guts@gmail.com` `[PENDENTE — validação jurídica e operacional antes da beta externa]`. O pedido não será cobrado. Podemos solicitar verificação proporcional para proteger sua conta e terceiros. Confirmação e acesso simplificado devem ser providenciados imediatamente quando cabível; a declaração completa prevista na LGPD deve observar o prazo aplicável de até 15 dias. Os demais prazos internos serão publicados depois da validação.

## 10. Open Finance futuro

Se uma beta bancária for aprovada, o aviso será atualizado antes da conexão. A pessoa verá instituição, finalidade, dados, validade e forma de cancelar. O Banco Central informa que o compartilhamento depende de autorização e pode ser cancelado a qualquer momento pelas instituições envolvidas.

O consentimento no ecossistema Open Finance não será usado como substituto automático da base legal e transparência do tratamento realizado pelo Fôlego. Provedor, contrato, papéis, retenção após revogação e subprocessadores estão `[PENDENTES]`.

## 11. Cobrança futura

Se uma beta paga for aprovada, checkout e cartão serão tratados por gateway escolhido. O Fôlego não deve armazenar dados completos de cartão. Antes de cobrar, atualizaremos este aviso com gateway, dados recebidos, finalidades, retenção, cancelamento, estorno e obrigações fiscais. Nenhum preço, período gratuito ou plano está definido neste documento.

## 12. WhatsApp, áudio, fotos e documentos futuros

Se o canal oficial for aprovado, a pessoa precisará vinculá-lo à conta por fluxo iniciado na PWA. Mensagens e mídia poderão ser processadas pela Meta e por fornecedores de armazenamento, antimalware, OCR, transcrição ou IA ainda não escolhidos.

Antes da ativação, informaremos formatos, limites, finalidade, fornecedores, países, retenção e como desvincular. O modo inicial deverá gerar proposta para confirmação, sem gravar automaticamente lançamentos ambíguos. Conteúdo financeiro não será usado para treinamento sem análise, base e transparência específicas. Hoje, o Fôlego não recebe nem processa mensagens reais por esse canal.

## 13. Crianças e adolescentes

Recorte de produto escolhido pelo owner em 20/10/2026, registrado em D-02:
beta por convite, com cadastro a partir de 16 anos. Verificação da elegibilidade,
tratamento de usuários de 16 e 17 anos e participação dos responsáveis:
`[PENDENTE — detalhamento e validação jurídica]`. Este rascunho não aprova esses
controles. Até sua definição e implementação, convites a adolescentes na beta
externa permanecem bloqueados; menores de 16 anos estão fora do recorte.
Se identificarmos participação não autorizada, o caso será interrompido e
encaminhado ao canal de privacidade.

## 14. Alterações deste aviso

Manteremos versão e data. Mudança material será apresentada antes de entrar em vigor pelo canal aprovado. Quando uma nova finalidade exigir consentimento, a atualização do aviso não substituirá a nova manifestação específica.

## 15. Fontes oficiais e revisão

- [Lei nº 13.709/2018 — LGPD](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm)
- [ANPD — direitos dos titulares](https://www.gov.br/anpd/pt-br/assuntos/titular-de-dados-1/direito-dos-titulares)
- [ANPD — transferências internacionais](https://www.gov.br/anpd/pt-br/assuntos/assuntos-internacionais/transferencia-internacional-de-dados)
- [Banco Central — FAQ Open Finance](https://www.bcb.gov.br/meubc/faqs/s/open-finance)

## 16. Natureza do documento

⚠️ Esta análise é orientativa e não substitui consulta com advogado.  
Para questões específicas, consulte um profissional habilitado.
