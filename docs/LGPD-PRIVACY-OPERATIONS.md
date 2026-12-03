# Fôlego — operações de privacidade e LGPD

Data: 15/10/2026  
Estado: **rascunho de processo; exige validação jurídica e teste operacional antes da beta externa**

Este playbook transforma os requisitos do produto em filas, decisões e evidências. Ele registra a indicação do owner para controlador e canal, mas não define bases legais finais, identificação cadastral, encarregado nem autoriza tratamento de dados reais.

## 1. Diagnóstico e responsáveis pendentes

- Risco: **alto** para a beta externa, considerando dados financeiros, identidade, autenticação, cópias locais, histórico e backups.
- Controlador indicado pelo owner: `Lahai` `[PENDENTE — razão social/identificação cadastral completa, CPF/CNPJ quando aplicável, endereço e revisão jurídica]`.
- Canal de privacidade: `pedro.guts@gmail.com` `[PENDENTE — validação jurídica e operacional antes da beta externa]`.
- Encarregado ou canal equivalente: `[PENDENTE — validar aplicabilidade, identidade e forma de divulgação]`.
- Responsável interno por triagem: `[PENDENTE]`.
- Responsáveis por segurança, suporte, jurídico e DevOps: `[PENDENTE]`.

`[AUTO-DECISION] Qual padrão aplicar enquanto a estrutura societária e os papéis não estão definidos? → Gate de não abertura externa (reason: não é possível oferecer transparência, atender direitos ou contratar operadores de forma consistente sem identificar responsabilidades).`

## 2. Direitos e serviços que devem existir

| Direito/solicitação | Resposta operacional | Verificação e limites | Prazo externo |
| --- | --- | --- | --- |
| Informação e transparência | apresentar aviso vigente, finalidades, compartilhamentos, retenção e canais | linguagem clara; registrar versão aceita | contínuo e no momento relevante |
| Confirmação e acesso | confirmar existência; oferecer visão simples e cópia abrangente quando cabível | autenticação da conta; evitar revelar dados de terceiros | resposta simplificada imediata quando tecnicamente possível; declaração completa em até 15 dias, sujeita a validação do caso |
| Correção | permitir edição direta do núcleo; corrigir identidade ou metadados por fluxo assistido | autenticação recente em dados de identidade; propagar a operadores quando aplicável | sem atraso indevido; SLA interno pendente |
| Anonimização, bloqueio ou eliminação | avaliar dado desnecessário, excessivo ou desconforme; executar por repositório | verificar conservação permitida/obrigatória e efeito em terceiros | prazo interno pendente e comunicado ao titular |
| Portabilidade | exportação interoperável disponível e registrar pedidos de portabilidade regulada | formato e regulamentação aplicável ainda pendentes | pendente de regra aplicável |
| Eliminação de dado tratado com consentimento | revogar fluxo e eliminar, salvo conservação legal aplicável | identificar cada tratamento efetivamente baseado em consentimento | procedimento gratuito e facilitado; SLA pendente |
| Informação sobre compartilhamento | listar operadores e entidades com uso compartilhado por categoria/finalidade | não ocultar transferência internacional | junto ao aviso e sob solicitação |
| Revogação de consentimento | controle específico por finalidade; não encerrar serviços independentes sem necessidade | manter prova de revogação e tratamentos anteriores conforme lei | facilitado; prazo técnico pendente |
| Oposição | registrar, suspender quando adequado e revisar tratamento sem consentimento alegadamente irregular | decisão motivada e revisão jurídica | SLA pendente |
| Revisão/explicação de decisão automatizada | explicar critérios e permitir contestação se houver decisão unicamente automatizada que afete interesses | hoje o produto calcula cenários e propõe registros; não deve tomar decisão de crédito/investimento | se aplicável, fluxo e prazo pendentes |
| Reclamação e petição | receber reclamação e informar meios externos cabíveis | preservar direito de ANPD e defesa do consumidor | conforme atendimento aplicável |

Os prazos acima reproduzem somente marcos expressos em fonte oficial; prazos internos menores e demais SLAs precisam ser aprovados. A equipe não pode prometer prazo inexistente no sistema.

## 3. Fluxo de solicitação do titular

```mermaid
flowchart LR
  A[Pedido recebido] --> B[Protocolo sem conteúdo excessivo]
  B --> C[Verificar identidade e autoridade]
  C --> D[Classificar direito e escopo]
  D --> E[Localizar dados e operadores]
  E --> F[Aplicar retenção e exceções validadas]
  F --> G[Executar e revisar resposta]
  G --> H[Responder por canal seguro]
  H --> I[Registrar conclusão e descarte]
```

### 3.1 Recebimento e protocolo

1. Canais aceitos: PWA autenticada e `[canal alternativo pendente]`.
2. Gerar protocolo, data, tipo de pedido, conta associada e prazo aplicável.
3. Não pedir documento de identidade por padrão. Solicitar evidência adicional proporcional somente quando a sessão ou o risco não bastarem.
4. Não registrar conteúdo financeiro bruto no ticket. Anexos vão para repositório privado, com retenção mínima.
5. Confirmar recebimento sem afirmar que exclusão, portabilidade ou correção já foi concluída.

### 3.2 Verificação

- pedido na conta: exigir sessão válida; ação crítica pode exigir autenticação recente;
- pedido fora da conta: usar procedimento aprovado, sem perguntas baseadas em dados financeiros;
- representante: validar poderes e escopo sem reter documentos além do necessário;
- conta comprometida ou incidente: encaminhar simultaneamente à segurança;
- pedido sobre conta inexistente: resposta neutra, sem confirmar identidade de terceiros.

### 3.3 Descoberta e decisão

Consultar, conforme a fase: identidade, D1 atual, histórico, mutações, cache gerenciado, backups, exportações, auditoria, suporte, Open Finance, billing, WhatsApp, mídia e processadores. Para cada item, marcar: entregar, corrigir, apagar, bloquear, anonimizar, conservar com justificativa aprovada ou não localizado.

Negativa total ou parcial exige motivo específico, revisão jurídica e indicação do canal de contestação. “Política interna” isoladamente não basta.

### 3.4 Execução e evidência

- usar operações por `account_id`, nunca por email;
- gerar exportação privada, limitada no tempo e sob autenticação recente;
- propagar correção/exclusão a operadores quando aplicável;
- registrar contagens, repositórios e resultado, sem duplicar conteúdo;
- marcar conta excluída para que restauração de backup não a reative;
- comunicar conclusão, pendências e dados conservados com a razão aprovada;
- após fechar o pedido, aplicar a retenção própria do registro de atendimento.

## 4. Bases legais — matriz de decisão pendente

Nenhuma linha abaixo é conclusão jurídica. O responsável jurídico deve validar a hipótese, finalidade, necessidade e transparência por tratamento antes da beta.

| Tratamento | Hipóteses candidatas para análise | Decisão pendente / gate |
| --- | --- | --- |
| Conta, autenticação e entrega da beta solicitada | execução de contrato/procedimentos preliminares; legítimo interesse apenas se cabível e documentado | definir entidade, relação contratual e teste de balanceamento quando invocado |
| Núcleo financeiro manual e sincronização | execução do serviço solicitado; outra hipótese aplicável ao caso | validar minimização e se campos livres podem conter dados de terceiros/sensíveis |
| Segurança, prevenção de abuso e auditoria | legítimo interesse e/ou cumprimento de obrigação, conforme finalidade concreta | documentar necessidade, impacto, acesso e retenção; consentimento não deve mascarar segurança essencial |
| Atendimento de direitos e conservação obrigatória | cumprimento de obrigação legal/regulatória e exercício regular de direitos, conforme aplicável | mapear obrigação, prazo e dado mínimo |
| Analytics opcional | consentimento ou legítimo interesse, conforme desenho e impacto | beta pode operar sem analytics de marketing; avaliar cookies/identificadores e opt-out |
| Open Finance | hipótese LGPD a validar separadamente; autorização/consentimento do ecossistema Open Finance não substitui automaticamente a análise LGPD do produto | contrato comercial, papéis, escopo, revogação e aviso contextual antes da fase |
| Cobrança | execução contratual, obrigação legal/regulatória e exercício de direitos, conforme cada dado | gateway, fiscal, estorno, inadimplência e retenção aprovados antes de cobrar |
| WhatsApp e extração de mídia | hipótese a validar para canal opcional; consentimento/opt-in pode ser necessário para usos específicos | canal deve ser opcional; definir Meta, OCR/IA, treinamento, retenção e mensagens de não vinculados |
| Uso de mídia para treinamento | nenhuma base presumida | **proibido** até decisão específica, transparência destacada e base válida; preferência operacional é não usar |
| Comunicação promocional | nenhuma base presumida | fora da beta; canal, frequência, opt-out e base precisam de aprovação própria |

Se o produto detectar dado pessoal sensível em campo livre, mídia ou documento, interromper o novo uso e encaminhar para avaliação. Dados financeiros merecem proteção reforçada pelo risco, ainda que sua classificação legal não deva ser presumida como dado sensível em todos os casos.

## 5. Consentimento e opt-in, quando aplicáveis

Quando consentimento for a base escolhida, o registro deve provar: identidade/conta, finalidade específica, texto e versão, ação afirmativa, data, canal e revogação. Não usar aceite único para termos, Open Finance, WhatsApp, marketing, analytics e treinamento.

- consentimento não pode ser condição para função que não o necessita;
- silêncio, caixa pré-marcada ou mero uso não bastam como registro de opt-in;
- revogação deve ser tão acessível quanto a concessão;
- mudança de finalidade incompatível exige nova análise e, quando cabível, novo consentimento;
- revogar Open Finance interrompe novas sincronizações; o destino dos dados já importados segue base e política aprovadas;
- desvincular WhatsApp impede novos processamentos; lançamentos confirmados não são apagados automaticamente sem pedido/critério próprio.

## 6. Incidentes com dados pessoais

### 6.1 Preparação

- manter canal de alerta, papéis, contatos substitutos e template de decisão;
- inventariar sistemas, operadores e pessoas potencialmente afetadas;
- preservar evidência com acesso restrito e cadeia de decisão;
- testar isolamento, revogação de sessão, restauração e comunicação;
- exigir dos operadores notificação em tempo compatível com o prazo do controlador.

### 6.2 Resposta

1. Conter sem destruir evidências: revogar chaves/sessões, bloquear rota, isolar objeto ou suspender job.
2. Confirmar se há dado pessoal, quais categorias, volume aproximado, titulares e agentes envolvidos.
3. Avaliar risco ou dano relevante, considerando, entre outros fatores, dados financeiros, autenticação, sigilo, menores, escala e possibilidade de fraude/discriminação.
4. Acionar responsável jurídico/privacidade para decidir comunicação.
5. Quando o RCIS exigir, comunicar ANPD e titulares em até **3 dias úteis** do conhecimento pelo controlador, ressalvado prazo legal específico. Se faltarem informações, usar o procedimento complementar previsto no regulamento.
6. Informar de modo claro natureza, dados afetados, riscos, medidas, contato e recomendações; não minimizar fato não investigado.
7. Registrar causa, decisões, comunicações, medidas e lições. O regulamento exige guarda do registro por pelo menos **5 anos**, quando aplicável.

Incidente de operador deve entrar no mesmo fluxo; o contrato não transfere a decisão regulatória do controlador. Comunicação pública, à ANPD ou a titulares exige responsável autorizado e revisão factual/jurídica.

## 7. Operação por fase

### Beta privada manual

Gate mínimo: controlador/canal definidos; aviso e termos revisados; bases mapeadas; D1, cache e backups com exclusão testada; exportação e pedidos operacionais; segurança e suporte treinados.

### Open Finance futuro

Gate adicional: provedor comercial e papéis contratuais; escopo e validade do consentimento; revogação imediata no ecossistema quando aplicável; webhook/ownership testados; retenção pós-revogação; transparência sobre instituição, finalidade, dados e prazo.

### Cobrança futura

Gate adicional: fornecedor e oferta aprovados; checkout hospedado; política de cancelamento, arrependimento, estorno, inadimplência, fiscal e suporte; aviso atualizado; sem cartão completo no Fôlego.

### WhatsApp e mídia futuros

Gate adicional: conta oficial e opt-in; vínculo por desafio; aviso contextual antes do envio; formatos/limites; quarentena e antimalware; contratos de Meta/OCR/transcrição/IA; região, suboperadores, treinamento, TTL e exclusão; confirmação humana de proposta na beta inicial.

## 8. Transferências internacionais e operadores

Antes de habilitar fornecedor externo:

1. identificar controlador, operador, suboperadores e instruções documentadas;
2. mapear países/regiões, acesso remoto e fluxo de suporte;
3. escolher e documentar hipótese legal do tratamento e mecanismo válido de transferência;
4. incorporar cláusulas-padrão da ANPD ou outro mecanismo aplicável, quando necessário;
5. verificar segurança, incidente, exclusão, auditoria, portabilidade, treinamento e término;
6. atualizar aviso com forma, duração, finalidade, país, compartilhamento, responsabilidades, medidas e direitos;
7. testar saída e eliminação antes de dados reais.

## 9. Checklist de conformidade e gates

| Gate | Evidência exigida | Estado |
| --- | --- | --- |
| Governança | controlador, canal, papéis e responsáveis nomeados | BLOQUEADO |
| Inventário | `DATA-INVENTORY-RETENTION.md` aprovado linha a linha | RASCUNHO |
| Bases | parecer/matriz assinada por finalidade | BLOQUEADO |
| Transparência | aviso e mensagens contextuais aprovados e versionados | RASCUNHO |
| Direitos | testes de confirmação, acesso, correção, exportação, exclusão e contestação | BLOQUEADO |
| Retenção | jobs, TTLs, backups e restauração após exclusão testados | BLOQUEADO |
| Operadores | DPA, suboperadores, países, transferência e saída revisados | BLOQUEADO |
| Segurança | isolamento, autenticação, logs, backup e incidentes aprovados | BLOQUEADO |
| Beta externa | jurídico + privacidade + segurança + produto + QA aprovam | BLOQUEADO |
| Open Finance | gate específico independente | FORA DA FASE |
| Billing | gate específico independente | FORA DA FASE |
| WhatsApp/mídia | gate específico independente | FORA DA FASE |

## 10. Fontes oficiais

- [Lei nº 13.709/2018 — LGPD](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm)
- [ANPD — direitos dos titulares](https://www.gov.br/anpd/pt-br/assuntos/titular-de-dados-1/direito-dos-titulares)
- [ANPD — perguntas frequentes](https://www.gov.br/anpd/pt-br/acesso-a-informacao/perguntas-frequentes)
- [ANPD — comunicação de incidente de segurança](https://www.gov.br/anpd/pt-br/canais_atendimento/agente-de-tratamento/comunicado-de-incidente-de-seguranca-cis)
- [ANPD — Resolução CD/ANPD nº 19/2024](https://www.gov.br/anpd/pt-br/acesso-a-informacao/institucional/atos-normativos/regulamentacoes_anpd/resolucao-cd-anpd-no-19-de-23-de-agosto-de-2024)
- [Banco Central — Open Finance](https://www.bcb.gov.br/meubc/faqs/s/open-finance)

## 11. Natureza do documento

⚠️ Esta análise é orientativa e não substitui consulta com advogado.  
Para questões específicas, consulte um profissional habilitado.
