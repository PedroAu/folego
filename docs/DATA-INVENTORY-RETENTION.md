# Fôlego — inventário de dados e matriz preliminar de retenção

Data: 15/10/2026  
Estado: **rascunho operacional para revisão jurídica, de privacidade, segurança e arquitetura**  
Escopo: beta privada manual e tratamentos futuros de PWA, D1, backups, Open Finance, cobrança e WhatsApp/mídia.

Este documento não aprova tratamento de dados reais, publicação, contratação de fornecedor nem migração. Os períodos numéricos que dependem de contrato, obrigação legal, prescrição, arquitetura ou necessidade operacional permanecem pendentes. A retenção só poderá ser configurada depois de validada por responsável jurídico e de privacidade.

## 1. Diagnóstico Tier 0

- Área: LGPD, privacidade, relações de consumo e contratos digitais.
- Contexto: produto B2C brasileiro em evolução de piloto privado para beta por convite.
- Urgência: anterior à inclusão de qualquer novo participante externo.
- Exposição: **alta**, considerando conteúdo financeiro, identidade, autenticação, backups e futuras mídias/documentos.

`[AUTO-DECISION] A beta pode tratar dados pessoais antes da definição do controlador, canal, bases e operadores? → Não (reason: transparência, atendimento de direitos, contratos e responsabilização ainda não estão operacionais).`

## 2. Regras para uso do inventário

1. “Proposta” descreve uma regra de ciclo de vida a validar; não representa prazo jurídico aprovado.
2. “Pendente” bloqueia o respectivo tratamento real até que haja responsável, decisão e evidência.
3. Exclusão da conta deve abranger dado principal, histórico, cache servidor, objeto exportado, vínculo externo e fila de processamento. Backups expiram pela janela aprovada e não podem reintroduzir uma conta excluída em restauração normal.
4. Cópias locais no dispositivo são controladas tecnicamente pela PWA e, após exportação/download, também ficam sob controle da pessoa. Logout, troca de conta e encerramento devem limpar o que for tecnicamente gerenciado pelo produto.
5. Dados de teste devem ser sintéticos. Dados reais não entram em desenvolvimento, fixtures ou staging sem autorização e controles próprios.
6. Logs e métricas não devem receber conteúdo financeiro bruto, email, tokens, cookies, mensagens, mídia, snapshots ou payloads bancários.

## 3. Inventário — beta privada manual

| Categoria | Dados e origem | Finalidade proposta | Titularidade | Local previsto | Acesso previsto | Retenção proposta / pendente | Descarte | Operadores/subprocessadores a confirmar |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Convite e adesão | email ou identificador de convite; origem: responsável da beta e pessoa convidada | controlar acesso por convite, prevenir uso indevido e registrar aceite | pessoa convidada | serviço de identidade e banco do produto | identidade, suporte autorizado e auditoria restrita | convite não usado: até expiração a definir; evidência de aceite: durante relação e período posterior juridicamente validado | apagar ou anonimizar; preservar somente evidência mínima aprovada | provedor de identidade; email transacional, se houver |
| Conta interna | `account_id`, estado, idioma, moeda, fuso e datas de ciclo; origem: sistema e pessoa | criar conta isolada e operar o serviço | pessoa cadastrada | D1 ou banco futuro | serviço autenticado; administração com menor privilégio | durante conta ativa; após encerramento, excluir ou restringir conforme matriz jurídica pendente | deleção transacional e tombstone mínimo, se aprovado | Cloudflare/D1 ou banco substituto |
| Identidade e contato | provedor, `subject`, email informado/verificado, último login; origem: provedor e pessoa | autenticação, recuperação e comunicação essencial | pessoa cadastrada | provedor de identidade e D1 | módulo de identidade; suporte restrito | enquanto vínculo existir; trilha mínima após revogação pelo período aprovado | desvincular, apagar ou pseudonimizar | provedor de identidade; email transacional |
| Sessão e segurança | cookie/sessão, revogação, fatores, IP e sinais de abuso estritamente necessários; origem: dispositivo e infraestrutura | autenticar, proteger conta, detectar abuso e responder a incidentes | pessoa cadastrada e, excepcionalmente, visitante | cliente seguro, edge e registros de segurança | identidade e segurança | sessão: até expiração/revogação; eventos: janela proporcional a risco e obrigação a validar | expiração automática, rotação, revogação e purge | identidade, edge/CDN, monitoramento |
| Preferências | configurações de interface, moeda, idioma, fuso e estados de onboarding; origem: pessoa e PWA | personalizar funcionamento | pessoa cadastrada | PWA e D1 | própria pessoa e serviço | enquanto conta ativa ou até alteração | overwrite e deleção junto à conta | hospedagem/banco |
| Movimentos manuais | descrição, valor em centavos, data, tipo, categoria, origem e vínculo; origem: pessoa | registrar e organizar receitas, despesas e transferências | pessoa cadastrada; pode conter referência incidental a terceiro | D1; cópia local PWA; backups | própria conta; suporte sem acesso padrão ao conteúdo | enquanto a pessoa mantiver o registro/conta; política pós-encerramento pendente | exclusão lógica ou física conforme regra aprovada; purge de histórico e backups | hospedagem/banco; backup |
| Dívidas | credor informado, saldo, valor original, mínimo, vencimento, taxa e pagamentos; origem: pessoa | acompanhar e simular quitação | pessoa cadastrada; possível terceiro citado | D1; cópia local; backups | própria conta | igual ao núcleo financeiro; necessidade de dados livres deve ser minimizada | apagar recurso, versões e cópias expiradas | hospedagem/banco; backup |
| Metas | nome, valor alvo, contribuição, data e movimentos vinculados; origem: pessoa | acompanhar objetivos financeiros | pessoa cadastrada | D1; cópia local; backups | própria conta | igual ao núcleo financeiro | apagar recurso, versões e cópias expiradas | hospedagem/banco; backup |
| Resumos e simulações | totais, categorias, cenários de dívida e previsões; origem: derivação dos dados fornecidos | exibir cálculo educativo e explicável | pessoa cadastrada | preferencialmente cálculo transitório; eventual cache isolado | própria conta | recalcular; cache apenas pelo tempo técnico mínimo aprovado | expiração/overwrite | hospedagem/edge, se houver cache |
| Snapshot atual | estado financeiro validado por `account_id`; origem: mutações da pessoa | sincronização entre dispositivos | pessoa cadastrada | `cloud_current` em D1 | própria conta e jobs escopados | enquanto conta ativa; exclusão coordenada com conta | transação de exclusão e proteção contra restauração | Cloudflare/D1 |
| Histórico de revisões | versões anteriores, revisão, datas e referência de mutação; origem: sistema | conflito, recuperação e auditoria do próprio titular | pessoa cadastrada | `cloud_history` em D1 | própria conta; operação restrita | janela recuperável ainda **pendente**; evitar retenção integral indefinida | expiração em lote e exclusão por conta | Cloudflare/D1 |
| Recibos/idempotência | ID da mutação, hash, resultado e datas; origem: sistema | impedir duplicação e comprovar consistência | pessoa cadastrada, por associação | `cloud_mutations` em D1 | serviços internos; não expor diretamente | janela alinhada ao replay/retry e disputas, a definir | expiração segura mantendo consistência | Cloudflare/D1 |
| Cópia local/offline | última cópia confirmada, pendências e namespace por conta; origem: PWA | uso offline, recuperação de conflito e sincronização | pessoa cadastrada | armazenamento local do navegador/dispositivo | pessoa autenticada naquele dispositivo | até sincronização, logout/troca de conta, limpeza pelo usuário ou encerramento; detalhes técnicos pendentes | limpeza por namespace e instrução de limpeza do navegador | navegador/SO; nenhum terceiro adicional previsto |
| Backup importado | JSON escolhido pela pessoa; origem: upload local | restaurar registros mediante confirmação | pessoa cadastrada; possíveis terceiros citados | memória temporária e destino D1 após validação | própria conta | arquivo em trânsito apenas pelo mínimo técnico; conteúdo aceito segue retenção do núcleo | descarte de temporário e buffers; substituir só após confirmação | hospedagem; scanner, se adotado |
| Backup gerado/exportação | arquivo JSON e metadados; origem: D1 | portabilidade prática, cópia e atendimento de acesso | pessoa cadastrada | objeto privado temporário ou download direto | autenticação recente e própria conta | link/objeto por TTL curto **a definir**; cópia baixada fica com a pessoa | expiração automática e revogação do link | armazenamento de objetos, se usado |
| Backups de infraestrutura | cópia criptografada de D1 e configuração necessária; origem: operação | recuperação de desastre | titulares presentes no banco no momento da cópia | conta/ambiente separado | DevOps autorizado e processo de restauração | janela, frequência, RTO/RPO e mídia **pendentes**; contas excluídas não podem voltar ao estado ativo | expiração criptográfica/segura e registro de descarte | Cloudflare e eventual provedor externo de backup |
| Auditoria operacional | ator pseudonimizado, ação, alvo interno, resultado e instante; origem: sistema/admin | segurança, integridade, investigação e prestação de contas | pessoa cadastrada e operador autorizado | D1/serviço de logs separado | segurança, privacidade e auditoria com RBAC | proporcional ao risco, obrigação e prescrição validadas; sem retenção indefinida por padrão | expiração, agregação ou anonimização | observabilidade/SIEM a escolher |
| Telemetria | rota normalizada, status, duração, versão e correlation ID; origem: sistema | estabilidade, segurança e capacidade | usuário/visitante por associação possível | plataforma de observabilidade | engenharia e segurança | janela curta e documentada; métricas agregadas podem ser mantidas se efetivamente anônimas | TTL e agregação | monitoramento/analytics a escolher; analytics de marketing fora do escopo |
| Suporte | contato, relato, anexos voluntários e histórico; origem: pessoa e atendente | resolver solicitação e manter evidência de atendimento | solicitante e terceiros citados | sistema de suporte **a definir** | equipe autorizada | enquanto chamado estiver aberto e período posterior validado; anexos financeiros devem ter janela mínima | apagar/anonimizar anexos e restringir registro mínimo | help desk/email a escolher |
| Solicitações de privacidade | identidade verificada, tipo, escopo, decisões e resposta; origem: titular e equipe | atender direitos e demonstrar providências | titular/requerente | `privacy_requests` e repositório restrito | privacidade/jurídico e segurança quando necessário | prazo de guarda probatória **pendente** | restrição, pseudonimização e descarte aprovado | help desk, identidade, armazenamento |
| Registro de incidente | fatos, impacto, decisões, comunicações e evidências minimizadas; origem: sistemas e equipe | resposta, mitigação e prestação de contas | titulares afetados e operadores envolvidos | repositório restrito de incidentes | segurança, privacidade e jurídico | **mínimo de 5 anos quando submetido ao RCIS**, sujeito à classificação jurídica do caso | descarte seguro após prazo aplicável | monitoramento, resposta a incidentes e jurídico externo, se contratados |

## 4. Inventário — fases futuras bloqueadas

| Fase/categoria | Dados e origem | Finalidade proposta | Titularidade | Local/acesso | Retenção proposta / pendente | Descarte | Gate e subprocessadores a confirmar |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Open Finance — consentimento e conexão | instituição, escopo, finalidade, datas, expiração/revogação, item externo e status; origem: titular, instituição e provedor | conectar e manter sincronização autorizada | titular da conta financeira | provedor comercial + referência protegida em D1; Banking restrito | durante consentimento e janela posterior necessária a auditoria/obrigação, a validar | revogar no fluxo aplicável, parar jobs, excluir item quando permitido e restringir evidência mínima | contrato comercial, papel de cada agente, base LGPD, mecanismo internacional, Pluggy/provedor e suboperadores aprovados |
| Open Finance — dados bancários | contas, saldos conhecidos, transações e metadados autorizados; origem: instituição via provedor | importar dados para organização financeira | pessoa autorizante; possíveis terceiros em descrições | provedor + D1 por `account_id`; própria conta e jobs | conforme escopo/validade do compartilhamento e necessidade do serviço; pós-revogação a decidir por categoria | interromper coleta; apagar/anonimizar conforme base, pedido e conservação aprovada | sandbox e teste autorizado; lista de dados; retenção; revogação e suporte comprovados |
| Open Finance — jobs/webhooks | evento, cursor, tentativa, erro sanitizado e timestamps; origem: provedor | idempotência, sincronização e operação | titular por associação | fila/D1/log sanitizado | janela de retry/auditoria **pendente** | TTL/dedupe e descarte | webhook autenticado, fila e provedor definidos |
| Cobrança — cliente e assinatura | ID externo, plano, estado, datas, fatura e eventos; origem: pessoa e gateway | checkout, entitlement, cancelamento, estorno e conciliação | assinante/pagador | gateway + D1; Billing e suporte financeiro | obrigações fiscais/consumeristas/contábeis e defesa de direitos a validar | retenção seletiva; excluir tokens e eventos sem necessidade | gateway, fiscal, preço, política de cancelamento/reembolso e contrato aprovados |
| Cobrança — pagamento | dados processados no checkout hospedado; origem: pessoa para gateway | cobrar assinatura | pagador | **somente gateway**, salvo metadados mínimos de conciliação | definida pelo gateway e obrigações aplicáveis; Fôlego não deve guardar cartão completo | pelo gateway conforme contrato; tokens revogados | PCI/segurança, subprocessadores e transferência internacional revisados |
| WhatsApp — vínculo | telefone/`wa_id` protegido, desafio hash, status e datas; origem: pessoa e Meta | vincular número à conta autenticada | pessoa que controla o número | Meta + D1 | durante vínculo; desafio até uso/expiração; evidência posterior mínima pendente | revogar vínculo, expirar desafio e apagar dado desnecessário | conta oficial, contrato Meta/parceiro, opt-in e recuperação aprovados |
| WhatsApp — mensagem | ID externo, texto bruto, envelope e status; origem: remetente via Meta | gerar proposta de lançamento e responder | remetente e terceiros citados | Meta, fila e armazenamento privado | conteúdo bruto pelo mínimo para extração/contestação; TTL **pendente** | purge de payload e conteúdo; manter somente proposta/registro necessário | fase própria, aviso destacado, política de mensagens não vinculadas e Meta/suboperadores aprovados |
| WhatsApp — áudio, imagem e documento | mídia, MIME, tamanho, hash e resultado de scan; origem: remetente | extrair campos de proposta | remetente e possíveis terceiros/documentos | quarentena/objeto privado; acesso de worker | TTL curto **pendente**, nunca indefinido por padrão | exclusão automática do objeto, temporários e cópias do processador | limites, antimalware, objeto, OCR, transcrição, IA, região, treinamento e suboperadores aprovados |
| WhatsApp — extração/proposta | transcrição/OCR, campos, confiança, evidências e confirmação; origem: processadores e pessoa | propor registro sem alteração automática indevida | remetente e terceiros citados | D1; própria conta e jobs | proposta rejeitada/abandonada: janela curta pendente; confirmada: campos financeiros seguem núcleo; bruto segue TTL | apagar bruto e outputs intermediários; preservar só dados confirmados/necessários | fornecedor e DPA aprovados; proibição de treinamento sem decisão/base específica |
| Mensagem de pessoa não vinculada | remetente, evento mínimo e sinal de abuso; origem: Meta | orientar e proteger o canal | remetente | Meta e registro mínimo | mínimo necessário a resposta/segurança; período pendente | descarte rápido e bloqueio/tokenização quando necessário | texto de orientação, antiabuso e finalidade aprovados |

## 5. Subprocessadores e transferências — registro obrigatório antes de ativação

| Função | Candidato | Papel contratual | País/região e transferência | Retenção/treinamento/suboperadores | Estado |
| --- | --- | --- | --- | --- | --- |
| Hosting, edge e D1 | Cloudflare | pendente | pendente | pendente | bloquear beta externa até revisão contratual |
| Identidade | pendente | pendente | pendente | pendente | não escolhido |
| Backup externo/objetos | pendente | pendente | pendente | pendente | não escolhido |
| Observabilidade | pendente | pendente | pendente | conteúdo financeiro proibido; demais itens pendentes | não escolhido |
| Suporte/email | pendente | pendente | pendente | pendente | não escolhido |
| Open Finance | Pluggy ou outro provedor comercial | pendente | pendente | cobertura, consentimento, retenção e suboperadores pendentes | fase bloqueada |
| Cobrança | pendente | pendente | pendente | checkout, fiscal, chargeback e suboperadores pendentes | fase bloqueada |
| Mensageria | Meta ou parceiro oficial | pendente | pendente | política da plataforma, retenção e suboperadores pendentes | fase bloqueada |
| OCR/transcrição/IA | pendente | pendente | pendente | região, uso para treinamento, retenção e exclusão pendentes | fase bloqueada |
| Antimalware | pendente | pendente | pendente | envio de amostra, retenção e suboperadores pendentes | fase bloqueada |

Toda transferência internacional deverá ser mapeada por fluxo e amparada por mecanismo válido, com transparência em português. A simples disponibilidade de um fornecedor não é aprovação de transferência.

## 6. Gates de aprovação

- [ ] Identificar controlador, contato e eventual encarregado ou canal equivalente.
- [ ] Validar finalidade e base legal por linha; consentimento não será usado como base genérica.
- [ ] Fixar prazos e eventos de retenção, incluindo cache local, histórico, recibos, logs, suporte e backups.
- [ ] Definir eliminação verificável, tombstone e comportamento de restauração após exclusão.
- [ ] Assinar contratos/DPA e registrar suboperadores, países e mecanismo de transferência.
- [ ] Implementar exportação, correção, exclusão, oposição/revogação aplicável e trilha de atendimento.
- [ ] Testar isolamento entre contas e acesso administrativo antes da beta externa.
- [ ] Aprovar aviso, termos e mensagens contextuais na PWA.
- [ ] Repetir a revisão antes de Open Finance, cobrança ou WhatsApp; nenhuma dessas fases herda aprovação automática da beta manual.

## 7. Fontes oficiais

- [Lei nº 13.709/2018 — LGPD, especialmente arts. 6º, 7º, 9º, 15, 16, 18, 33–36, 37, 46, 48 e 50](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm)
- [ANPD — direitos dos titulares](https://www.gov.br/anpd/pt-br/assuntos/titular-de-dados-1/direito-dos-titulares)
- [ANPD — comunicação de incidente de segurança](https://www.gov.br/anpd/pt-br/canais_atendimento/agente-de-tratamento/comunicado-de-incidente-de-seguranca-cis)
- [ANPD — Resolução CD/ANPD nº 19/2024, transferências internacionais](https://www.gov.br/anpd/pt-br/acesso-a-informacao/institucional/atos-normativos/regulamentacoes_anpd/resolucao-cd-anpd-no-19-de-23-de-agosto-de-2024)
- [Banco Central — FAQ Open Finance](https://www.bcb.gov.br/meubc/faqs/s/open-finance)

## 8. Natureza do documento

⚠️ Esta análise é orientativa e não substitui consulta com advogado.  
Para questões específicas, consulte um profissional habilitado.
