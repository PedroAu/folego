# Fôlego — PRD do SaaS B2C

Data: 15/10/2026  
Atualização de pesquisa: 01/12/2026 (hipóteses e plano de validação)  
Responsável: Morgan / AIOX Product Manager  
Estado: **validado pelo Product Owner; SAAS-01 In Progress / NEEDS_WORK local em 21/10/2026**  
Escopo deste documento: evolução brownfield do piloto privado para um SaaS de finanças pessoais destinado a pessoas físicas.

Este PRD define o produto e os resultados esperados e, isoladamente, não autoriza implementação nem ações externas. A implementação local da SAAS-01 foi autorizada pelo GO registrado na story, limitada a dados sintéticos e ao escopo aprovado. Publicação pública, staging sem autorização aplicável, migração de dados pessoais, contratação de fornecedor, cobrança e conexão bancária real permanecem bloqueados. Decisões técnicas detalhadas permanecem sob responsabilidade do Architect; stories e autorização de desenvolvimento permanecem sob responsabilidade do SM/PO conforme a Constitution do projeto.

## 1. Contexto

O Fôlego hoje é uma aplicação privada de finanças pessoais. Ela permite registrar e classificar movimentos, acompanhar dívidas e metas, consultar resumos mensais, trabalhar offline com cópia local, sincronizar dados autenticados na nuvem e importar dados bancários em um fluxo pessoal restrito ao proprietário.

A nova direção é disponibilizar o produto a pessoas físicas. Cada pessoa deve ter conta própria e dados isolados. O piloto atual deve continuar privado e preservado enquanto a fundação multiusuário é construída e validada em ambientes separados.

O fluxo bancário atual usa Meu Pluggy e uma lista de conexões do proprietário no servidor. Esse modelo serve ao uso pessoal existente, mas não ao produto comercial. Open Finance para usuários do SaaS depende de contrato e integração comercial próprios, consentimento individual e uma conexão vinculada à conta interna de cada pessoa.

O produto também deve admitir, em fase posterior à fundação, um canal oficial do WhatsApp para a pessoa enviar texto, áudio, foto ou documento e transformar o conteúdo em uma proposta rastreável de lançamento financeiro. Esse canal não faz parte da SAAS-01 e não substitui a PWA, a CLI nem os controles de autenticação da conta.

## 2. Problema

Pessoas que organizam as próprias finanças precisam reunir registros do cotidiano, entender receitas e despesas do mês, acompanhar dívidas e reservar dinheiro para metas. Planilhas, anotações dispersas e visões isoladas das instituições aumentam o esforço para manter uma visão coerente.

O Fôlego deve reduzir esse esforço sem representar seus cálculos como saldo bancário oficial, recomendação de investimento ou execução financeira. A pessoa precisa compreender a origem e a data dos dados, identificar quando uma alteração foi confirmada na nuvem e controlar quando dados bancários são compartilhados.

## 3. Público e recorte inicial

### Público primário

Pessoa física no Brasil que quer organizar as próprias finanças, registrar receitas e despesas, acompanhar dívidas e metas e usar o produto pelo navegador no computador ou no celular.

Para a pesquisa de proposta de valor, o primeiro recorte a testar é de pessoas com renda recorrente, contas e parcelas em mais de um lugar e alguma margem após os compromissos do mês. A decisão é quanto adiantar na dívida e quanto guardar. Esse recorte é uma hipótese de recrutamento. Pessoas com renda irregular formam um grupo de contraste para entender se o problema e a frequência de decisão mudam. [Plano de validação](#plano-de-validação-da-proposta)

### Recorte da primeira beta

- Conta individual, sem orçamento compartilhado.
- Uso em reais e interface em português do Brasil.
- PWA responsiva como cliente web e mobile.
- Registros manuais, resumos, dívidas, metas, backup e sincronização entre dispositivos.
- Entrada somente por convite até que identidade, privacidade, suporte e operação pública estejam aprovados.
- Open Finance comercial e cobrança entram em fases posteriores, depois da fundação de conta.
- Entrada pelo WhatsApp oficial entra em fase própria posterior à fundação e à beta manual, sem ampliar a SAAS-01.

### Necessidades ainda não validadas

As seguintes hipóteses exigem pesquisa e evidência de uso antes de serem tratadas como compromisso de produto:

- que pessoas além do proprietário mantenham registros financeiros com frequência;
- que sincronização bancária seja determinante para ativação ou retenção;
- que exista disposição para pagar e qual benefício sustenta essa decisão;
- que um aplicativo nativo entregue valor material além da PWA;
- que notificações, biometria ou operação offline avançada sejam necessárias.

## 4. Proposta de valor

O Fôlego oferece uma visão simples e verificável das finanças pessoais: movimentos com origem e data, resultado do mês, acompanhamento de dívidas e metas, sincronização segura entre dispositivos e, em etapa futura, importação bancária consentida.

A proposta prioriza clareza e controle: distinguir dados registrados, dados importados, alterações pendentes, cenários simulados e ações que o produto não executa.

**Formulação para teste.** “Veja quanto sobra depois das contas do mês. Compare dois valores para adiantar na dívida e veja quanto ainda pode guardar em cada cenário.” A hipótese é que a pessoa consiga rever essa decisão quando uma conta muda, entendendo a origem de cada valor. Resumo do mês, simulação de dívidas e metas já constam do PRD. A experiência que os reúne segue como hipótese de pesquisa. [Evidência e validação](#19-evidência-hipóteses-e-revisão-de-mercado)

## 5. Princípios do produto

1. **Uma pessoa, uma conta isolada.** Dados e ações pertencem à conta autenticada; email não é chave de autorização nem critério de fusão.
2. **Transparência de estado.** A pessoa deve saber se os dados são locais, confirmados na nuvem, pendentes, em conflito ou indisponíveis.
3. **Cálculos explicáveis.** Resumos e simulações devem mostrar premissas e limites.
4. **Consentimento controlável.** Conexões bancárias futuras precisam de autorização explícita, estado visível e revogação acessível.
5. **PWA primeiro.** Web responsiva e instalável atende desktop e celular na beta; aplicativo nativo depende de necessidade comprovada.
6. **CLI antes da interface.** Capacidades operacionais e regras de domínio devem existir e ser testáveis sem depender da UI.
7. **Migração sem suposição.** O piloto só pode ser associado à conta interna após autenticação comprovada; nenhuma conta será unida por email.

## 6. Objetivos

- Permitir que uma pessoa crie ou receba uma conta individual e acesse somente seus dados.
- Preservar as capacidades financeiras validadas no piloto durante a evolução multiusuário.
- Oferecer experiência consistente no navegador desktop e mobile por PWA.
- Tornar autenticação, migração, autorização, privacidade e recuperação observáveis e testáveis.
- Preparar portas de integração para Open Finance comercial e cobrança sem acoplar o domínio a um fornecedor.
- Preparar uma entrada conversacional oficial e auditável para propor lançamentos por texto, áudio, foto ou documento, sempre submetida às mesmas regras do núcleo financeiro.
- Criar uma sequência de beta que permita aprender com usuários antes de lançamento público ou aplicativo nativo.

## 7. Resultados que não fazem parte desta etapa

- Movimentar dinheiro, pagar contas ou executar transferências.
- Contratar crédito, negociar dívidas ou liquidar obrigações com instituições.
- Executar investimentos, indicar ativos ou prometer rentabilidade.
- Consultoria financeira regulada.
- Orçamento familiar, conta conjunta ou colaboração entre pessoas.
- Gestão financeira empresarial.
- Cartões, moedas estrangeiras e transações pendentes na primeira integração bancária.
- Cadastro público irrestrito, cobrança ativa ou anúncio comercial antes dos gates correspondentes.
- Aplicativo nativo publicado em App Store ou Play Store durante a primeira beta.
- Migração automática do piloto ou fusão de contas por email.
- Integração WhatsApp na SAAS-01 ou ingestão por automação de navegador, gateway não oficial ou número de telefone usado isoladamente como prova de identidade.

## 8. Jornadas prioritárias

### 8.1 Cadastro e primeiro acesso

1. A pessoa recebe convite para a beta e inicia o cadastro.
2. O provedor de identidade autentica a pessoa.
3. O servidor cria ou encontra uma conta interna usando `provider + subject`.
4. A pessoa aceita os termos e o aviso aplicáveis à fase quando esses artefatos forem aprovados.
5. O Fôlego abre um estado vazio ou o estado migrado de modo explícito.
6. A pessoa registra o primeiro movimento, dívida ou meta e recebe confirmação de salvamento.

Na SAAS-01, a identidade atual pode ser um adaptador inicial. Cadastro público, recuperação completa, MFA ou passkey pertencem à fase de identidade pública.

### 8.2 Registro e compreensão do mês

1. A pessoa adiciona receita, despesa ou transferência.
2. Informa descrição, valor, data, categoria e origem quando aplicável.
3. O produto valida o registro antes de salvar.
4. O resumo do mês mostra receitas, despesas, aportes vinculados a metas, resultado e gastos por categoria.
5. A interface informa a revisão sincronizada ou a pendência local.

### 8.3 Dívidas

1. A pessoa cadastra uma dívida com saldo, valor original, mínimo, vencimento e taxa quando conhecida.
2. Pode atualizar o saldo e registrar pagamento.
3. Pode simular estratégias por juros ou menor saldo.
4. Ausência de taxa impede previsão de prazo e permanece visível.
5. O produto apresenta o cenário como estimativa educativa baseada nos dados informados.

### 8.4 Metas

1. A pessoa cadastra meta, valor alvo e contribuição esperada.
2. Registra aportes ou vincula um movimento existente.
3. Consulta o progresso e uma previsão sem rendimentos presumidos.

### 8.5 Retorno em outro dispositivo

1. A pessoa entra com a mesma identidade vinculada à conta interna.
2. O cliente carrega o estado confirmado na nuvem.
3. Se estiver offline, exibe a última cópia confirmada e separa alterações pendentes.
4. Se houver conflito, preserva a tentativa local e oferece carregar a versão da nuvem ou exportar a pendência.

### 8.6 Migração do piloto

1. O proprietário autentica a identidade já usada no piloto.
2. O sistema apresenta o que será vinculado à nova conta interna.
3. O proprietário confirma a migração.
4. O servidor faz associação aditiva, mantém evidência do resultado e verifica contagens e integridade.
5. Em falha, o piloto e sua origem permanecem preservados e o rollback é possível.
6. Uma identidade convidada anteriormente recebe conta distinta; o sistema não une dados por email.

### 8.7 Conectar banco, fase futura

1. A pessoa inicia o widget oficial do provedor comercial.
2. Autoriza a instituição pelo fluxo de consentimento do provedor.
3. A conexão é registrada para seu `account_id` e não pode ser consultada por outra conta.
4. Sincronizações e webhooks atualizam estado e última consulta sem duplicar movimentos.
5. A pessoa vê expiração, erro ou necessidade de reconexão.
6. A pessoa pode interromper a sincronização e revogar o consentimento pelo fluxo aplicável.

### 8.8 Encerramento da conta

1. A pessoa solicita exportação ou exclusão.
2. O produto confirma identidade recente quando necessário.
3. O servidor registra a solicitação, apresenta o estado e executa o fluxo de retenção aprovado.
4. Conexões bancárias são encerradas ou revogadas conforme contrato e consentimento.
5. A pessoa recebe confirmação sem exposição dos dados nos logs ou mensagens.

### 8.9 Registrar pelo WhatsApp, fase futura

1. A pessoa autenticada inicia na PWA o vínculo do próprio número com seu `account_id`.
2. O servidor emite um desafio único, de curta duração e uso único; o vínculo só é concluído quando a mensagem recebida pela API oficial comprova o controle do número e corresponde à sessão autenticada.
3. A pessoa envia texto, áudio, foto ou documento ao número oficial do Fôlego.
4. O webhook autenticado registra o evento de forma idempotente e encaminha o processamento assíncrono.
5. Mídia aceita passa por validação de tipo e tamanho, quarentena e varredura antes de OCR ou transcrição; conteúdo inválido ou inseguro é recusado.
6. O sistema cria uma proposta de lançamento com campos extraídos, origem e estado de processamento. Conteúdo recebido não altera o estado financeiro diretamente.
7. Quando faltar ou houver ambiguidade em valor, data, tipo, categoria ou conta, o sistema solicita esclarecimento e confirmação antes da gravação.
8. A proposta confirmada usa a mesma validação, autorização, idempotência e revisão do núcleo financeiro usada pela CLI e pela PWA.
9. A pessoa recebe confirmação, pode consultar a trilha da origem e pode reverter o lançamento por uma nova operação auditável.

## 9. Escopo do MVP e das betas

### Fundação técnica — SAAS-01

- Conta interna neutra e identidade externa vinculada.
- Migração aditiva do identificador atual para `account_id`.
- Autorização obrigatória por conta em leituras e mutações.
- Compatibilidade controlada com o piloto privado.
- CLI e observabilidade para provisionar, inspecionar e auditar a fundação.
- Testes negativos de isolamento, sessão, concorrência e rollback.

### Beta privada inicial

- Convites controlados.
- PWA responsiva em desktop e mobile.
- Registro manual de movimentos, dívidas e metas.
- Resumos e simulações existentes.
- Sincronização, histórico, backup e restauração por conta.
- Fluxos mínimos de suporte, privacidade e encerramento aprovados antes de incluir pessoas externas.
- Sem cobrança e sem integração bancária comercial obrigatória.

### Beta bancária

- Contrato comercial com provedor autorizado.
- Widget oficial, consentimento por pessoa e vínculo por `account_id`.
- Webhooks autenticados, idempotentes e processados em fila.
- Status, reconexão, expiração e revogação compreensíveis.
- Teste autorizado com instituição e modalidade realmente cobertas.

### Beta do canal WhatsApp

- Integração exclusiva pela API oficial da WhatsApp Business Platform.
- Vínculo verificável entre número e `account_id`, iniciado em sessão autenticada.
- Recepção de texto, áudio, foto e documento com limites, quarentena e varredura.
- OCR/transcrição por portas de fornecedor aprovadas, com retenção e tratamento documentados.
- Proposta de lançamento, confirmação de ambiguidades, gravação pelo núcleo e reversão auditável.
- Webhook autenticado, idempotente, assíncrono e observável.

A beta do WhatsApp e a beta bancária são trilhas posteriores à beta manual. A prioridade relativa entre elas depende da validação do produto, dos custos e dos contratos; nenhuma integra a SAAS-01.

### Beta paga

- Proposta de plano e preço validada.
- Gateway escolhido após avaliação própria.
- Assinatura, cancelamento e permissões controladas pelo servidor.
- Webhooks assinados, conciliação e tratamento idempotente.
- Obrigações fiscais, suporte, reembolso e comunicação aprovadas.

### Lançamento público

- Cadastro público e recuperação de conta aprovados.
- Aviso de privacidade, termos, retenção e direitos do titular operacionais.
- SLO, resposta a incidentes, backup e recuperação testados.
- Capacidade, custos e suporte avaliados com dados da beta.
- Segurança e isolamento aprovados pelo QA.

## 10. Requisitos funcionais

### Conta, identidade e autorização

- **FR-001:** O sistema deve atribuir a cada pessoa uma conta interna imutável identificada por `account_id` gerado no servidor.
- **FR-002:** O sistema deve vincular identidade externa por combinação única de `provider + subject` a uma única conta interna.
- **FR-003:** O sistema deve tratar email como atributo de contato/exibição, sem usá-lo como autorização ou fusão automática de contas.
- **FR-004:** O sistema deve resolver `account_id` exclusivamente a partir da sessão validada no servidor.
- **FR-005:** Toda leitura, gravação, histórico, recibo, exportação, exclusão e conexão deve ser limitada ao `account_id` autenticado.
- **FR-006:** O sistema deve permitir revogar sessões e registrar mudanças relevantes de identidade sem expor dados financeiros.
- **FR-007:** Antes do cadastro público, o sistema deve oferecer recuperação de conta e proteção adicional de autenticação conforme o contrato de identidade aprovado.
- **FR-008:** O sistema deve impedir que IDs, headers ou parâmetros enviados pelo cliente alterem a conta autorizada.

### Núcleo financeiro

- **FR-009:** A pessoa deve poder criar, editar, excluir e classificar receitas, despesas e transferências.
- **FR-010:** O sistema deve armazenar valores monetários em centavos inteiros e datas no formato `AAAA-MM-DD`.
- **FR-011:** A pessoa deve poder consultar receitas, despesas, aportes vinculados a metas, resultado do mês e gastos por categoria.
- **FR-012:** O produto deve distinguir resumo de fluxo registrado de saldo bancário oficial.
- **FR-013:** A pessoa deve poder criar, atualizar e excluir dívidas e registrar pagamentos.
- **FR-014:** A pessoa deve poder simular priorização por maiores juros ou menores saldos; sem taxa, o sistema não deve prever prazo.
- **FR-015:** A pessoa deve poder criar e excluir metas, registrar contribuições e acompanhar progresso sem presumir rendimento.
- **FR-016:** Pagamentos e aportes devem poder usar movimentos existentes, preservando o vínculo ao conciliar importação bancária.
- **FR-017:** O sistema deve validar integralmente um estado financeiro antes de aceitá-lo.

### Sincronização, offline e recuperação

- **FR-018:** O sistema deve manter um snapshot atual e histórico versionado por conta.
- **FR-019:** O sistema deve detectar revisões concorrentes e recusar sobrescrita silenciosa.
- **FR-020:** Repetir a mesma mutação deve produzir o mesmo efeito e não duplicar registros.
- **FR-021:** O cliente deve separar a última cópia confirmada de alterações ainda não confirmadas.
- **FR-022:** O cliente deve permitir leitura da última cópia confirmada enquanto estiver sem conexão.
- **FR-023:** Em conflito ou erro, a tentativa local deve ser preservada e exportável.
- **FR-024:** A pessoa deve poder consultar versões anteriores e restaurar uma versão, criando nova revisão.
- **FR-025:** A pessoa deve poder exportar e importar backup em JSON com confirmação antes de substituir registros.

### Migração do piloto

- **FR-026:** A migração deve associar o identificador autenticado atual a um `account_id` por operação aditiva e auditável.
- **FR-027:** O sistema deve exigir confirmação explícita antes de associar os dados pessoais do piloto.
- **FR-028:** O sistema deve preservar a origem e oferecer rollback verificável se a migração falhar ou ficar parcial.
- **FR-029:** O sistema deve verificar contagens e integridade dos snapshots, históricos, pendências e recibos durante a migração.
- **FR-030:** O sistema deve manter contas distintas para identidades distintas e nunca inferir fusão pelo email.

### Web e mobile

- **FR-031:** A primeira beta deve operar como PWA responsiva em navegadores desktop e mobile compatíveis.
- **FR-032:** A PWA deve continuar instalável e informar limitações de dispositivo ou navegador que afetem a experiência.
- **FR-033:** APIs e contratos do domínio devem ser independentes da interface para permitir um cliente nativo futuro.
- **FR-034:** Um aplicativo nativo só deve entrar no roadmap após evidência de necessidade que a PWA não atenda e aprovação de arquitetura específica.

### Privacidade e conta

- **FR-035:** A pessoa deve poder solicitar exportação dos próprios dados em formato definido pelo contrato de privacidade.
- **FR-036:** A pessoa deve poder solicitar exclusão da conta e acompanhar o estado da solicitação.
- **FR-037:** O sistema deve registrar finalidade, base aplicável, retenção e destino para cada categoria de dado antes da beta externa.
- **FR-038:** O sistema deve registrar eventos administrativos e de segurança necessários à auditoria sem incluir conteúdo financeiro bruto desnecessário.
- **FR-039:** O sistema deve apresentar de forma clara quando um dado permanece por obrigação, segurança, prevenção de fraude ou outra regra aprovada.

### Open Finance comercial, fase futura

- **FR-040:** O produto deve usar a integração comercial regular do provedor para conectar contas de usuários do SaaS.
- **FR-041:** Cada conexão bancária deve pertencer a um único `account_id`, com identificador do provedor protegido no servidor.
- **FR-042:** O fluxo deve usar o widget oficial e registrar estado, expiração e revogação do consentimento.
- **FR-043:** Webhooks devem ser autenticados, deduplicados e processados assincronamente.
- **FR-044:** Sincronizações repetidas devem atualizar movimentos sem duplicação e preservar classificações e vínculos compatíveis.
- **FR-045:** A pessoa deve poder interromper sincronização, remover a conexão do produto e acessar instruções de revogação no provedor/instituição.
- **FR-046:** O produto deve exibir última sincronização, estado da conexão e necessidade de reconexão sem afirmar cobertura ou atualização não comprovada.

### Assinatura, fase futura

- **FR-047:** Planos e permissões devem ser determinados no servidor a partir de um registro de entitlement.
- **FR-048:** O sistema não deve aceitar plano ou direito enviado pelo cliente como fonte de autorização.
- **FR-049:** Eventos de cobrança devem ser autenticados, armazenados de forma idempotente e conciliáveis.
- **FR-050:** O produto deve oferecer os fluxos aprovados de assinatura, cancelamento, falha, estorno e restauração de acesso.
- **FR-051:** O Fôlego não deve armazenar dados completos de cartão; o gateway escolhido deve processá-los.

### CLI e operação

- **FR-052:** As capacidades da fundação devem ser operáveis e testáveis por CLI antes de depender da UI.
- **FR-053:** A operação deve permitir provisionar conta, inspecionar vínculo de identidade e consultar entitlement sem revelar dados financeiros.
- **FR-054:** Fases posteriores devem acrescentar comandos para estado de conexão bancária, exportação/exclusão de privacidade e consulta sanitizada de auditoria.
- **FR-055:** A UI deve consumir regras de domínio e contratos validados pelo núcleo, sem reimplementar decisões críticas somente no cliente.

### Entrada pelo WhatsApp oficial, fase futura

- **FR-056:** O sistema deve vincular um número do WhatsApp a um único `account_id` por fluxo iniciado em sessão autenticada, com desafio único, de curta duração e uso único confirmado pelo mesmo número.
- **FR-057:** O sistema deve receber texto, áudio, foto e documento exclusivamente pela API oficial da WhatsApp Business Platform e associar cada mensagem a uma identidade de canal previamente vinculada.
- **FR-058:** Cada mensagem aceita deve gerar uma proposta de lançamento com origem, identificador do evento, campos extraídos, estado de processamento e evidência suficiente para auditoria.
- **FR-059:** Mídia deve ser validada por tipo real, tamanho e política aprovada, passar por quarentena e varredura e somente então seguir para OCR ou transcrição.
- **FR-060:** OCR e transcrição devem ocorrer por portas de fornecedor no servidor, com finalidade, acesso, retenção e descarte aprovados para o conteúdo processado.
- **FR-061:** Se valor, data, tipo, categoria, conta ou outro campo obrigatório estiver ausente ou ambíguo, o sistema deve pedir esclarecimento e confirmação antes de alterar registros financeiros.
- **FR-062:** Uma proposta confirmada deve executar a mesma mutação de domínio, validação, autorização por conta, idempotência e controle de revisão usados pela CLI e pela PWA.
- **FR-063:** O webhook do canal deve ser autenticado, deduplicado pelo identificador do provedor e processado assincronamente, sem duplicar lançamentos em retries ou entregas fora de ordem.
- **FR-064:** As respostas do canal devem informar recebimento, pendência, confirmação ou falha sem revelar saldos, histórico completo ou dados de outra conta.
- **FR-065:** A pessoa deve poder consultar a relação entre mensagem, proposta e lançamento e reverter um lançamento confirmado por nova operação versionada, preservando a trilha original.
- **FR-066:** A pessoa deve poder desvincular o número em sessão autenticada; mensagens posteriores deixam de produzir propostas e os dados já recebidos seguem a política de retenção aprovada.

## 11. Requisitos não funcionais

### Segurança e isolamento

- **NFR-001:** Testes devem provar isolamento horizontal entre pelo menos duas contas em cada recurso e rota multiusuário.
- **NFR-002:** Sessão inválida, ausente, trocada ou revogada deve impedir leitura e mutação.
- **NFR-003:** Requests de mutação devem validar conteúdo, origem, CSRF, tamanho, esquema e autorização no servidor.
- **NFR-004:** Segredos e credenciais de provedores devem permanecer exclusivamente no servidor e em cofres/configurações de runtime apropriadas.
- **NFR-005:** Dados devem usar criptografia em trânsito e os recursos de criptografia em repouso aprovados para o ambiente.
- **NFR-006:** Logs, métricas, traces e mensagens de erro não devem conter snapshots financeiros, tokens, credenciais ou payloads bancários brutos.
- **NFR-007:** Endpoints devem aplicar limites de abuso e evitar enumeração de contas ou identidades.
- **NFR-008:** Operações sensíveis devem exigir identidade recente quando definido pelo threat model e contrato de autenticação.

### Integridade e disponibilidade

- **NFR-009:** Gravações de estado, revisão, histórico e recibo idempotente devem preservar consistência transacional equivalente à operação atual.
- **NFR-010:** Migrações devem ser versionadas, aditivas quando possível, testáveis, recuperáveis e acompanhadas de verificação de integridade.
- **NFR-011:** Backups e restaurações devem ser separados do banco operacional e testados antes da beta externa.
- **NFR-012:** SLO, RTO e RPO devem ser definidos a partir do risco e da capacidade antes da beta externa; este PRD não inventa valores.
- **NFR-013:** Jobs assíncronos devem ter retry limitado, deduplicação, dead-letter ou estado de falha inspecionável.

### Experiência e acessibilidade

- **NFR-014:** A experiência deve ser responsiva e utilizável em viewport mobile e desktop dentro da matriz de navegadores aprovada.
- **NFR-015:** Fluxos críticos devem ser navegáveis por teclado, expor nomes acessíveis e manter contraste e foco perceptíveis.
- **NFR-016:** Estados de carregamento, salvamento, offline, conflito, erro e confirmação devem ser distintos e compreensíveis.
- **NFR-017:** A interface deve evitar promessas financeiras e apresentar premissas de simulações próximas ao resultado.

### Desempenho e capacidade

- **NFR-018:** Orçamentos de tamanho, latência e volume devem ser definidos e medidos por fluxo antes da beta externa, usando a linha de base real da beta.
- **NFR-019:** Operações acima dos limites devem ser recusadas de forma segura, preservando a origem e informando o próximo passo.
- **NFR-020:** Sincronizações bancárias e tarefas demoradas não devem bloquear requests interativos do usuário.

### Qualidade e observabilidade

- **NFR-021:** Cada entrega de código deve passar por lint, typecheck, testes e build do pacote afetado.
- **NFR-022:** Mudanças multiusuário devem incluir testes de autorização negativa, concorrência, idempotência, migração e rollback.
- **NFR-023:** Eventos operacionais devem usar correlation ID e campos sanitizados suficientes para investigar falhas por etapa.
- **NFR-024:** Dev, staging e produção devem ter dados, chaves, filas e configurações separados.
- **NFR-025:** Alertas, runbooks e responsáveis devem existir antes de disponibilizar a beta externa.

### Privacidade e conformidade

- **NFR-026:** O tratamento de dados deve seguir inventário, finalidade, base aplicável, minimização, retenção e descarte aprovados.
- **NFR-027:** Exportação, exclusão e revogação devem ser verificáveis e auditáveis sem expor dados a outra conta.
- **NFR-028:** Papéis de controlador, operador, fornecedor e canal do titular devem ser documentados e revisados com apoio jurídico antes do lançamento público.
- **NFR-029:** Mudanças em tratamento, fornecedores ou finalidade devem atualizar documentação e consentimentos aplicáveis antes de entrar em produção.

### Canal WhatsApp e processamento de conteúdo

- **NFR-030:** A verificação e os POSTs do webhook devem validar os mecanismos oficiais do provedor, segredo ou assinatura aplicável, origem esperada, esquema, tamanho, timestamp e proteção contra replay.
- **NFR-031:** Downloads de mídia devem usar allowlist de formatos, limite configurado, timeout, quarentena, varredura antimalware e descarte conforme retenção; o sistema não deve executar macros, scripts ou conteúdo incorporado.
- **NFR-032:** Texto, OCR e transcrição devem ser tratados como entrada não confiável e nunca como comando de sistema; qualquer modelo usado deve receber somente o mínimo necessário e sua saída deve passar por schema e regras determinísticas.
- **NFR-033:** Recepção, download, OCR/transcrição e criação da proposta devem ser etapas observáveis, idempotentes, com retry limitado e estado de falha inspecionável.
- **NFR-034:** Logs e suporte devem omitir ou mascarar número, conteúdo de mensagens, mídia, transcrições e dados financeiros, preservando apenas identificadores e metadados necessários à investigação.
- **NFR-035:** Indisponibilidade do WhatsApp, OCR ou transcrição não pode impedir o uso das capacidades equivalentes pela PWA ou CLI.
- **NFR-036:** Testes do canal devem cobrir vínculo indevido, número reutilizado, spoofing/replay, mídia maliciosa, arquivo excessivo, conteúdo ambíguo, mensagem duplicada, entrega fora de ordem, falha parcial, desvinculação e reversão.

## 12. Restrições

- **CON-001:** O piloto privado publicado deve permanecer privado e funcional durante a preparação do SaaS.
- **CON-002:** Dados existentes não podem ser migrados, transformados ou associados sem autenticação e confirmação do proprietário.
- **CON-003:** O identificador externo atual do ChatGPT Sites não pode continuar como chave canônica do domínio SaaS; deve ser adaptado a uma conta interna.
- **CON-004:** O email não pode ser usado para autorização nem fusão automática de contas.
- **CON-005:** Meu Pluggy e a allowlist atual do proprietário não podem ser usados como integração comercial para usuários do SaaS.
- **CON-006:** Open Finance depende de contrato comercial, cobertura real, consentimento e teste autorizado.
- **CON-007:** Cobrança depende de escolha de gateway, validação da oferta, tratamento fiscal e operação de suporte.
- **CON-008:** A primeira beta usa PWA responsiva; aplicativo nativo requer decisão e arquitetura próprias.
- **CON-009:** O produto opera inicialmente em português do Brasil, reais e conta individual.
- **CON-010:** O sistema não movimenta dinheiro, executa investimentos, concede crédito ou presta consultoria financeira regulada neste escopo.
- **CON-011:** Desenvolvimento deve seguir CLI primeiro, observabilidade depois e UI por último.
- **CON-012:** Nenhum código SaaS pode ser escrito sem story válida e critérios de aceite.
- **CON-013:** Arquitetura começa como monólito modular; extração de serviço depende de evidência de escala, falha isolável ou ciclo independente.
- **CON-014:** Preços, metas numéricas, volume de usuários e capacidade não devem ser declarados sem pesquisa ou medição.
- **CON-015:** O canal conversacional deve usar somente a API oficial da WhatsApp Business Platform; automação do WhatsApp Web, scraping, sessão pessoal ou gateway não oficial ficam proibidos.
- **CON-016:** O canal WhatsApp não faz parte da SAAS-01 e não entra em produção antes de contrato/configuração oficial, revisão de privacidade, retenção de mídia, segurança e suporte aprovados.
- **CON-017:** Número, nome de perfil, texto recebido ou identificador enviado pelo cliente não são autenticação suficiente para vincular ou trocar o `account_id`.
- **CON-018:** OCR, transcrição ou interpretação automatizada não pode gravar diretamente no estado financeiro quando houver campo obrigatório ausente ou ambíguo.

## 13. Métricas e aprendizado

As métricas abaixo definem o que observar. Metas numéricas serão estabelecidas após obter uma linha de base com a beta e aprovação do PO.

### Ativação

- cadastro ou convite concluído;
- primeira sessão autenticada associada a uma conta interna;
- primeiro registro financeiro confirmado;
- primeira consulta do resumo mensal;
- instalação da PWA quando escolhida pela pessoa.

### Uso e valor

- pessoas que retornam e consultam o mês;
- frequência de criação ou classificação de movimentos;
- uso de dívidas, metas e simulações;
- restaurações, importações e exportações concluídas;
- diferença entre uso desktop e mobile.

### Aprendizado sobre a proposta de valor

- Tempo e abandonos até a primeira comparação de pagamentos extras, com registro do ponto de dificuldade.
- Capacidade de explicar o valor disponível, localizar uma mudança de fatura e rever o cenário sem ajuda.
- Tempo, erros e dúvidas em relação ao método atual da pessoa, usando o mesmo caso fictício nas duas experiências.
- Retorno espontâneo no próximo fechamento, vencimento ou mudança de valor que motive uma decisão. A janela de observação acompanha esse evento.
- Interesse declarado em pagar e, na fase comercial aprovada, escolha de compra observada. Cada sinal informa uma decisão diferente.

### Confiança e qualidade

- falhas de autenticação e recuperação;
- tentativas de acesso entre contas bloqueadas;
- conflitos de revisão e sua resolução;
- operações pendentes, retries e duplicações evitadas;
- solicitações de suporte por perda, divergência ou dificuldade de entender os cálculos;
- incidentes e solicitações de privacidade dentro e fora dos prazos aprovados.

### Open Finance, quando ativado

- início e conclusão do consentimento;
- conexões atualizadas, degradadas, expiradas, revogadas ou com reconexão necessária;
- sincronizações concluídas, duração, volume e falhas por etapa;
- movimentos deduplicados e itens que exigem revisão;
- uso e retenção entre pessoas com e sem conexão bancária.

### Assinatura, quando ativada

- início e conclusão do checkout;
- ativação, cancelamento, falha e restauração de entitlement;
- solicitações de estorno e suporte;
- retenção e uso por plano, sem atribuir causalidade antes de análise.

### WhatsApp, quando ativado

- vínculos iniciados, concluídos, recusados, revogados e desvinculados;
- mensagens recebidas por tipo, propostas criadas e tempo por etapa;
- solicitações de esclarecimento, confirmações, rejeições e reversões;
- duplicações, replays e conteúdos inseguros bloqueados;
- falhas de webhook, download, OCR/transcrição e gravação, sem registrar conteúdo financeiro bruto.

## 14. Critérios de sucesso

### Fundação concluída

- Cada identidade validada resolve uma conta interna única.
- Duas contas não conseguem consultar ou alterar recursos uma da outra, inclusive com IDs e headers forjados.
- O piloto continua acessível ao proprietário sem perda de dados.
- Migração e rollback passam nos testes definidos pela story.
- As capacidades de conta e inspeção estão disponíveis pela CLI antes da UI.

### Beta privada pronta

- Uma pessoa convidada consegue entrar, começar com dados vazios, registrar movimentos e consultar seu mês em desktop e mobile.
- Alterações confirmadas aparecem ao entrar em outro dispositivo com a mesma conta.
- Offline, conflito, erro e restauração preservam o trabalho e apresentam estado claro.
- Exportação, exclusão, suporte e incidentes possuem fluxo operacional aprovado.
- QA aprova isolamento, regressão, acessibilidade e segurança do escopo.

### Beta bancária pronta

- Contrato comercial e responsabilidades de dados estão aprovados.
- Um usuário autorizado conclui consentimento pelo widget oficial e importa movimentos sem vazamento ou duplicação.
- Webhooks, retries, reconexão e revogação são observáveis e testados.
- A aplicação não afirma cobertura, atualização ou saldo que não tenha evidência atual.

### Beta paga pronta

- Oferta e preço têm evidência de validação.
- Entitlement do servidor acompanha corretamente os estados de cobrança.
- Cancelamento, falha, estorno, conciliação, fiscal e suporte foram testados.
- Dados completos de cartão não passam pela aplicação.

### Beta WhatsApp pronta

- Uma pessoa autenticada vincula o próprio número por desafio de uso único sem permitir associação entre contas.
- Texto, áudio, foto e documento válidos produzem proposta rastreável; mídia inválida, excessiva ou maliciosa é recusada com segurança.
- Campos ausentes ou ambíguos não alteram registros antes de esclarecimento e confirmação.
- Confirmação grava uma única mutação válida mesmo com webhook repetido; desvinculação interrompe novas propostas.
- A trilha relaciona evento, processamento, proposta, confirmação, lançamento e reversão sem expor conteúdo bruto em logs.

## 15. Fases e gates de saída

| Fase | Entrega principal | Gate de saída |
| --- | --- | --- |
| 0. Piloto preservado | Baseline privado e cópia recuperável | Nenhuma mudança SaaS altera acesso ou dados pessoais |
| 1. Fundação de conta | `account_id`, identidade, migração, autorização e CLI | Story SAAS-01 aprovada; threat model e contratos técnicos completos; testes negativos passam |
| 2. Beta privada manual | Convites, registros manuais e PWA | Privacidade, suporte, backup/restore e QA multiusuário aprovados |
| 3A. Canal WhatsApp | Vínculo por conta e propostas a partir de texto/mídia | API oficial, privacidade, segurança de mídia, confirmação, reversão e suporte aprovados |
| 3B. Open Finance comercial | Conexão por conta e sincronização assíncrona | Contrato, consentimento, webhook, revogação e teste real autorizado aprovados |
| 4. Beta paga | Planos, entitlements e cobrança | Oferta validada; financeiro/fiscal/suporte; eventos conciliados |
| 5. Lançamento público | Cadastro, operação e comunicação pública | Segurança, capacidade, SLO/DR, legal, suporte e custos aprovados |
| 6. Mobile nativo, se necessário | Cliente de loja usando a mesma API | Necessidade comprovada; arquitetura, segurança e distribuição aprovadas |

As trilhas 3A e 3B podem ser priorizadas de forma independente depois da fundação e da beta manual; a numeração não autoriza execução paralela nem cria dependência entre elas.

## 16. Riscos e respostas

| Risco | Efeito | Resposta exigida |
| --- | --- | --- |
| Acesso horizontal entre contas | Exposição ou alteração de dados financeiros | `account_id` derivado da sessão, queries escopadas e matriz negativa por rota |
| Fusão por email | Mistura irreversível de titulares | Unicidade por `provider + subject`; vínculo assistido com autenticação recente |
| Migração parcial | Perda, duplicação ou estado divergente | Migration aditiva, backup, verificações e rollback testado |
| Dependência da identidade do Site | Bloqueio da evolução pública | Porta de identidade e conta interna neutra |
| Uso comercial do fluxo bancário pessoal | Violação de contrato e falta de suporte | Manter fluxo atual só no piloto e contratar integração comercial antes da fase bancária |
| Consentimento vencido ou revogado | Dados desatualizados e perda de confiança | Estados visíveis, webhook, reconexão e revogação operacional |
| Cálculo interpretado como aconselhamento | Decisão inadequada da pessoa | Premissas, limites e linguagem educativa junto aos resultados |
| Vazamento em logs e suporte | Exposição de dados financeiros | Telemetria sanitizada, minimização e acesso administrativo auditado |
| Duas interfaces antes da validação | Custo e inconsistência | PWA primeiro; app nativo apenas com evidência |
| Cobrança inconsistente | Acesso incorreto e disputas | Webhook idempotente, entitlement server-side e conciliação |
| Número do WhatsApp vinculado à conta errada | Alteração ou exposição de registros | Vínculo iniciado em sessão autenticada, desafio curto e confirmação pelo mesmo número |
| Mídia maliciosa ou interpretação errada | Incidente de segurança ou registro incorreto | Quarentena, varredura, schema, proposta, confirmação de ambiguidades e reversão auditável |
| Webhook repetido ou fora de ordem | Lançamentos duplicados ou estado divergente | Deduplicação pelo evento, máquina de estados e mutação idempotente |
| Falta de linha de base | Metas arbitrárias | Instrumentar eventos mínimos e definir metas depois da beta |

## 17. Dependências e decisões pendentes

### Antes da SAAS-01

- SM decompor a SAAS-01 citando o PRD, o ADR de identidade, o contrato API, a especificação de migração e o threat model.
- A story converter invariantes, endpoints, migração, rollback e matriz de isolamento em critérios e tarefas testáveis.
- PO validar escopo, dependências, critérios de aceite, sequência e rastreabilidade da story antes do handoff.
- WhatsApp, Open Finance, cobrança, cadastro público e aplicativo nativo permanecerem explicitamente fora da story.

### Antes da beta privada externa

- Provedor de identidade para operação pública ou estratégia explícita de continuidade.
- Fluxos de convite, recuperação, revogação e suporte.
- Inventário de dados, retenção, exportação e exclusão.
- Termos, aviso de privacidade, papéis e canal do titular revisados.
- SLO, RTO/RPO, runbook de incidente e backup externo testado.

### Antes do Open Finance

- Provedor e plano comercial.
- Contrato, cobertura, ambiente de teste e responsabilidades.
- Webhook, fila, consentimento, revogação, retenção e suporte.

### Antes do canal WhatsApp

- Conta oficial, configuração e termos aplicáveis da WhatsApp Business Platform.
- Contrato de vínculo entre número, identidade do canal e `account_id`, com recuperação e desvinculação.
- Contrato de webhook, máquina de estados, idempotência e resposta ao usuário.
- Política de formatos, tamanhos, quarentena, antimalware, OCR/transcrição, retenção e descarte de mídia.
- Avaliação de privacidade dos fornecedores, base/finalidade do tratamento e textos apresentados à pessoa.
- Estratégia de testes, suporte, custos, limites e contingência quando o canal ou processadores estiverem indisponíveis.

### Antes da cobrança

- Oferta, plano, preço e hipótese de valor validados.
- Gateway, checkout, cancelamento, estorno, conciliação e operação fiscal.
- Política de acesso em inadimplência, cancelamento e reativação.

### Antes de aplicativo nativo

- Evidência de necessidade além da PWA.
- Framework, armazenamento seguro, deep links, sessão, telemetria e distribuição aprovados.

## 18. Rastreabilidade

| Faixa | Derivação principal |
| --- | --- |
| FR-001 a FR-008 | `SAAS-ARCHITECTURE.md`, seção identidade; `ADR-011-IDENTITY-SESSIONS.md`; `SAAS-01-API-CONTRACT.md`; `SAAS-THREAT-MODEL.md` |
| FR-009 a FR-017 | `PRODUCT-BRIEF.md`; `README.md`; comportamento existente em `src/core.ts` |
| FR-018 a FR-025 | `README.md`; `CLOUD.md`; `SAAS-01-API-CONTRACT.md`; comportamento existente em `server/cloud.ts` |
| FR-026 a FR-030 | `SAAS-ARCHITECTURE.md`, migração; `SAAS-01-DATA-MIGRATION.md`; `SAAS-THREAT-MODEL.md` |
| FR-031 a FR-034 | `PRODUCT-BRIEF.md`; `SAAS-ARCHITECTURE.md`, web e mobile; `WEB-MOBILE-STRATEGY.md`; `SAAS-01-API-CONTRACT.md` |
| FR-035 a FR-039 | `SAAS-ARCHITECTURE.md`, privacidade; `SAAS-DOCUMENTATION-READINESS.md`, privacidade/LGPD |
| FR-040 a FR-046 | `SAAS-ARCHITECTURE.md`, Open Finance; `docs/BANKS.md`, limites do fluxo pessoal |
| FR-047 a FR-051 | `SAAS-ARCHITECTURE.md`, assinatura e entitlements |
| FR-052 a FR-055 | Constitution, artigo I; `README.md`, CLI antes da interface; `SAAS-ARCHITECTURE.md` |
| FR-056 a FR-066 | Requisito explícito do usuário em 15/10/2026; princípios de conta, domínio, privacidade e processamento assíncrono deste PRD |
| NFR-001 a NFR-029 | `SAAS-ARCHITECTURE.md`; `SAAS-THREAT-MODEL.md`; `SAAS-01-API-CONTRACT.md`; `SAAS-01-DATA-MIGRATION.md`; `WEB-MOBILE-STRATEGY.md`; controles atuais em `CLOUD.md` e `BANKS.md` |
| NFR-030 a NFR-036 | Requisito explícito do usuário em 15/10/2026; controles de webhook, conteúdo e observabilidade derivados de FR-056 a FR-066 |
| CON-001 a CON-014 | `PRODUCT-BRIEF.md`; `SAAS-ARCHITECTURE.md`; Constitution; limitações operacionais do piloto |
| CON-015 a CON-018 | Requisito explícito do usuário em 15/10/2026; separação de fase e limites de segurança derivados do canal oficial solicitado |

## 19. Evidência, hipóteses e revisão de mercado

### Fatos internos confirmados

- O piloto possui PWA, núcleo financeiro, CLI, sincronização autenticada, histórico, backup e tratamento de conflitos.
- O armazenamento de nuvem atual usa a identidade externa como chave e precisa ser desacoplado por `account_id`.
- O fluxo bancário atual é limitado ao proprietário e depende de secrets com allowlist de item IDs.
- O piloto publicado é privado e não possui cadastro público, cobrança ou integração bancária comercial.

### Hipóteses de produto

- O benefício central para outras pessoas será a visão integrada de movimentos, dívidas e metas.
- A PWA será suficiente para validar a primeira experiência mobile.
- Open Finance e assinatura podem aumentar o valor percebido, mas precisam de validação separada.
- Entrada por WhatsApp pode reduzir atrito de registro, mas frequência de uso, precisão aceitável, confiança, custo de processamento e efeito na retenção precisam ser medidos na beta própria.

### Contexto de mercado e evidências competitivas

Na Peic de setembro de 2026, 81,7% das famílias pesquisadas declararam ter dívidas a vencer. O indicador inclui compromissos em dia e mede endividamento no recorte da pesquisa. Demanda pelo Fôlego, participação dos concorrentes e tamanho do mercado pagante continuam sem estimativa validada. [CNC — Peic](https://portaldocomercio.org.br/acoes-institucionais/cnc-inadimplencia-e-endividamento-das-familias-brasileiras-recuam-em-setembro/)

A [pesquisa de 15/10/2026](./MARKET-RESEARCH-SAAS.md) examinou Organizze, Mobills e Nunto. A [análise de 01/12/2026](./competitor-analysis.md) acrescentou Minhas Economias e Nubank. Planilhas, anotações e aplicativos de banco também são alternativas atuais das pessoas. A comparação usa documentação e ofertas públicas, com desempenho em tarefas, experiência autenticada e satisfação ainda por verificar.

| Referência | Capacidades e preços publicados em 01/12/2026 |
| --- | --- |
| **Organizze** | Web e apps móveis, registro manual, Open Finance e assistente com confirmação de alterações. Manual a R$ 39/mês e Conectado a R$ 49/mês, com até três conexões de pessoa física. [Planos](https://ajuda.organizze.com.br/hc/pt-br/articles/5661263190035-Conhe%C3%A7a-nossos-pre%C3%A7os-e-assinaturas), [assistente](https://ajuda.organizze.com.br/hc/pt-br/articles/50424529784851-Comandos-de-a%C3%A7%C3%A3o-com-o-assistente-de-IA-do-Organizze-Criar-editar-e-excluir) |
| **Mobills** | Web e apps móveis, gratuito limitado, objetivos, Open Finance em plano pago e registro pelo WhatsApp no Pro. O Pro anunciava R$ 299,90 à vista no anual. [Gratuito](https://ajuda.mobills.com.br/artigo/360051144493-o-mobills-e-gratuito-ou-pago.html), [Pro](https://lp2.mobills.com.br/mobills-pro) |
| **Nunto** | Web instalável, gratuito limitado, projeção de caixa e consulta por assistentes de IA em modo leitura. Pro a R$ 19,90/mês e Max a R$ 29,90/mês com até três bancos. [Produto e planos](https://nunto.com.br/) |
| **Minhas Economias** | Projeção até o fim do mês e conexão bancária ilimitada anunciada no Meu Clube. R$ 24,90/mês ou R$ 199,90/ano. [Resumo do mês](https://faq.minhaseconomias.com.br/hc/pt-br/articles/58290781311259-O-que-%C3%A9-o-Resumo-do-M%C3%AAs), [planos](https://faq.minhaseconomias.com.br/hc/pt-br/articles/35615401810715-Qual-o-valor-e-forma-de-pagamento-da-assinatura-Meu-Clube), [benefícios](https://faq.minhaseconomias.com.br/hc/pt-br/articles/35615315682587-Quais-s%C3%A3o-os-benef%C3%ADcios-da-assinatura-Meu-Clube) |
| **Nubank** | Alternativa adjacente. O app do banco divulga visão de saldos, cartões e investimentos de outras instituições, além de alertas. [Open Finance](https://nubank.com.br/nu/open-finance-nubank) |

Os valores são referências históricas para ofertas com escopos e ciclos diferentes. Preço, conversão, custo de aquisição, suporte e custo por conexão do Fôlego seguem em aberto. A cobertura web e mobile observada sustenta testar a PWA prevista para a primeira beta. IA, WhatsApp, Open Finance e projeções já aparecem em ofertas públicas, o que limita seu valor como diferenciais isolados. [Análise competitiva](./competitor-analysis.md)

### Respostas do mercado aos cenários da beta

| Cenário | Abordagens documentadas e implicação para pesquisa |
| --- | --- |
| **Esforço para começar** | O Organizze anuncia 90 dias na primeira conexão e oferece OFX com sugestão de conciliação para contas manuais. O Mobills documenta OFX e planilhas para cadastro em lote. Na prévia manual do Fôlego, medir quanto a pessoa precisa preencher até a primeira decisão. [Organizze — histórico](https://www.organizze.com.br/), [Organizze — OFX](https://ajuda.organizze.com.br/hc/pt-br/articles/5994220061203-Web-Lan%C3%A7amentos-Concilia%C3%A7%C3%A3o-banc%C3%A1ria), [Mobills — OFX](https://ajuda.mobills.com.br/artigo/360051606394-como-importar-os-arquivos-do-meu-banco-ofx-para-o-mobills.html), [Mobills — planilhas](https://ajuda.mobills.com.br/artigo/17248042199451-como-importar-minhas-planilhas-para-o-mobills.html) |
| **Valor da conta ou da fatura mudou** | O Nunto efetiva uma recorrência vinculada quando o valor importado está na faixa definida pela pessoa. Fora da faixa, registra a nova transação e mantém a previsão em aberto. O Organizze sugere correspondências, pede confirmação e permite desfazer. O Minhas Economias inclui parcelas e recorrências na previsão mensal. No Fôlego, testar se a pessoa identifica o valor alterado, entende o efeito na sobra e resolve a diferença. [Nunto](https://nunto.com.br/), [Organizze — previstos](https://ajuda.organizze.com.br/hc/pt-br/articles/55974234445203-iOS-Conex%C3%A3o-Banc%C3%A1ria-Como-funcionam-os-lan%C3%A7amentos-futuros-previstos-em-contas-conectadas), [Minhas Economias — projeção](https://faq.minhaseconomias.com.br/hc/pt-br/articles/58290781311259-O-que-%C3%A9-o-Resumo-do-M%C3%AAs) |
| **Retorno quando surge uma decisão** | O Mobills oferece lembretes configurados para transações comuns. O Assistente de Pagamentos do Nubank sinaliza contas com valores diferentes do habitual. Observar o fechamento, vencimento ou alteração que traria a pessoa de volta ao Fôlego. Alertas ficam como opção a avaliar se houver evidência de utilidade. [Mobills — lembretes](https://ajuda.mobills.com.br/artigo/360051910393-como-ativar-um-lembrete-de-despesa-receita.html), [Nubank — alertas](https://blog.nubank.com.br/dicas-para-simplificar-rotina-financeira/) |
| **Comparar pagamentos extras** | As referências internacionais YNAB e Undebt.it simulam pagamentos extras e seu efeito na quitação. O Undebt.it também compara estratégias de priorização. A hipótese do Fôlego é tornar visível o efeito do mesmo pagamento extra sobre o caixa do mês e a reserva. [YNAB](https://support.ynab.com/en_us/paired-targets-BJJI8rdC5), [Undebt.it](https://undebt.it/what-if-scenarios.php) |

### Hipóteses derivadas da pesquisa

Na leitura competitiva, a principal força do Fôlego é já reunir movimentos, dívidas e metas no piloto. A principal limitação é que a adoção por terceiros e a operação comercial ainda precisam de validação. A oportunidade é ajudar a decidir quanto destinar à dívida e à reserva quando o caixa muda. As ameaças são a sobreposição com produtos maduros, o uso habitual dos apps de banco e os custos de aquisição, integração e suporte. [Análise competitiva](./competitor-analysis.md)

- A combinação de organização diária, quitação de dívidas, reserva e explicação das premissas pode ajudar a tomar uma decisão que hoje exige reunir dados de lugares diferentes. Diferenciação, frequência do problema e disposição a pagar ainda exigem validação.
- Um fluxo manual pode permitir que a pessoa perceba valor antes de compartilhar dados bancários. O formato comercial depende de evidência de uso e custo.
- Limitar automação por conexões ativas pode refletir custos do provedor, mas a unidade de preço depende do contrato e de testes com usuários.
- A decisão sobre aplicativo nativo deve usar evidências da beta sobre retenção, biometria, notificações e distribuição, sem copiar a maturidade dos concorrentes.
- Agregadores bancários e canais de educação financeira são possíveis parceiros. Avaliar custo, contrato, privacidade e distribuição após validar a proposta.

### Elicitação e retrospectiva hipotética

| Perspectiva | Pergunta para a pesquisa |
| --- | --- |
| **Pessoa usuária** | Entende de onde veio o valor disponível, consegue corrigir uma conta e reconhece quando o caixa do mês já está comprometido? |
| **Produto** | A comparação melhora a decisão em relação ao método atual da pessoa? O valor continua quando chega o próximo compromisso? |
| **Operação da beta** | A pessoa distingue registro confirmado, previsão e simulação? Se faltar a taxa da dívida, ela ainda entende o impacto imediato no caixa? O FR-014 mantém indisponível a estimativa de prazo nesse caso. |

Na retrospectiva hipotética, a pessoa conclui a primeira simulação, recebe uma fatura diferente e volta ao app do banco ou à planilha. O Fôlego fica desatualizado e a sobra perde credibilidade. Três sinais ajudam a investigar a causa: abandono durante o cadastro inicial, dificuldade de explicar a divergência e falta de retorno até o próximo evento em que precise decidir. Se a decisão for esporádica, a janela de observação acompanha o vencimento ou fechamento em que ela de fato ocorre.

### Plano de validação da proposta

1. **Entrevistas de descoberta.** Como ponto de partida, conversar com 12 a 15 pessoas que usam aplicativos, usam planilhas ou abandonaram o controle. Investigar a última decisão real entre antecipar uma dívida e guardar dinheiro, a frequência dessa decisão e como a pessoa verifica se os números estão atualizados.
2. **Primeira decisão em prévia com dados fictícios.** Combinar receitas, contas, parcelas e reserva. Com R$ 400 disponíveis após os compromissos, comparar pagamentos extras de R$ 100 e R$ 300. Pedir à pessoa que explique quanto sobra para guardar em cada caso e escolha um cenário sem ajuda.
3. **Revisão após uma mudança.** Aumentar a fatura em R$ 150. A sobra projetada cai de R$ 400 para R$ 250. Se a pessoa adiantar R$ 100, restam R$ 150 para a reserva. A opção de R$ 300 excede a sobra em R$ 50. Observar se ela localiza a mudança, explica a nova conta e revê a decisão. Incluir um caso sem margem para pagamento extra e outro com taxa desconhecida.
4. **Comparação em tarefas equivalentes.** Repetir o exercício com a alternativa que a pessoa já usa, quando possível, e nos produtos selecionados quando houver acesso. Registrar tempo, erros, dúvidas e limites observados. Usar os [indicadores da seção 13](#aprendizado-sobre-a-proposta-de-valor) para distinguir ativação, compreensão e retorno.
5. **Continuidade e preço.** Quando a beta estiver apta a receber participantes, observar o retorno espontâneo na próxima decisão real. Investigar intenção de pagar durante a descoberta e medir compra em condições reais quando houver oferta comercial aprovada. A pesquisa inicial deve indicar qual benefício sustenta o uso e se a atualização manual é um obstáculo antes de priorizar automação.

A revisão competitiva proposta é manual, mensal para ofertas e mudanças de produto e trimestral para substitutos e relatos de uso. A pesquisa de outubro também encontrou sinais de colisão do nome “Fôlego” no segmento. A decisão de marca permanece aberta em D-14. [Pesquisa anterior](./MARKET-RESEARCH-SAAS.md), [registro de decisões](./OPEN-DECISIONS-REGISTER.md)

As adições de 01/12/2026 registram evidências, hipóteses e experimentos propostos. Mudanças de requisitos ou prioridade seguem a validação do PO.

## 20. Aprovações necessárias

- **Product Owner:** escopo, prioridade, requisitos, métricas e gates.
- **Architect:** ADRs, API, migração, threat model e decisão de infraestrutura.
- **Data Engineer:** integridade, backfill, verificações e rollback da migração.
- **QA:** estratégia e veredito de isolamento, segurança, regressão e acessibilidade.
- **Responsável jurídico/privacidade:** papéis, textos, bases, retenção e fluxos do titular antes da beta externa.
- **DevOps:** ambientes, secrets, pipelines, observabilidade, backup e publicação.
- **Responsável do produto:** qualquer publicação, contratação, cobrança, migração de dados pessoais ou lançamento.
- **Responsável do produto:** ativação da conta oficial do WhatsApp, contratação de OCR/transcrição ou processamento de mensagens reais.

## 21. Próximo passo

A [`SAAS-01.story.md`](../../../docs/stories/SAAS-01.story.md) recebeu veredito GO do Product Owner para desenvolvimento local e, em 21/10/2026, está `In Progress / NEEDS_WORK`. Os checkpoints locais não constituem aceite final de QA. O trabalho segue com dados sintéticos, CLI primeiro, observabilidade depois e UI por último. Staging depende de ambiente separado e autorização aplicável. WhatsApp, Open Finance, cobrança, cadastro público, aplicativo nativo, publicação e migração de dados pessoais permanecem fora da SAAS-01 e exigem gates próprios.

Para a SAAS-02, o owner decidiu beta por convite seguida de cadastro público e
idade mínima de 16 anos, incluindo pessoas de 16 e 17 anos. O
[pacote de decisão de identidade](./SAAS-02-IDENTITY-DECISION-PACKET.md)
transforma esse recorte em critérios e alternativas, mas D-02/D-03/D-04,
Jurídico/Privacidade e a dependência SAAS-01 continuam abertos. Nenhuma pessoa
menor, convite real ou cadastro público foi autorizado.

## 22. Validação do Product Owner

Data da validação: 15/10/2026. Responsável: Pax / AIOX Product Owner.

**Veredito: APROVADO COM RESSALVAS; SAAS-01 PRONTA PARA DESENVOLVIMENTO LOCAL.** O PRD possui problema, público, proposta, escopo, jornadas, requisitos identificados, métricas sem metas inventadas, fases, gates e rastreabilidade suficientes. A story da fundação foi criada e validada com GO. Web e mobile estão delimitados como PWA responsiva na primeira beta; aplicativo nativo permanece condicionado a evidência e decisão próprias. O piloto privado, sua identidade e seus dados permanecem protegidos por gates explícitos.

Resultado das ressalvas documentais e gates remanescentes:

1. [x] A story SAAS-01 cita e transforma em critérios verificáveis `ADR-011-IDENTITY-SESSIONS.md`, `SAAS-01-API-CONTRACT.md`, `SAAS-01-DATA-MIGRATION.md` e `SAAS-THREAT-MODEL.md`.
2. [x] A story mantém WhatsApp, Open Finance, cobrança, cadastro público e aplicativo nativo fora do escopo.
3. [x] O `SAAS-DOCUMENTATION-READINESS.md` foi regenerado e registra o gate documental atual: GO local limitado ao escopo da story.
4. [ ] Provedor público de identidade, retenção, SLO/RTO/RPO, contratos de fornecedores, preço e metas numéricas continuam decisões de fases posteriores e não devem ser presumidos pela SAAS-01.
5. [ ] O requisito do WhatsApp está rastreado como fase posterior. Antes de sua story, Architect, Security, Privacy e Product devem validar o contrato específico do canal e as regras atuais da plataforma oficial.

Não foram encontrados requisitos funcionais ocultos no texto: decisões ainda não comprovadas permanecem rotuladas como hipótese, pendência ou gate. O GO da story autoriza somente sua implementação local com dados sintéticos; não autoriza staging sem ambiente/autorização aplicável, migração de dados pessoais, publicação, contratação, abertura pública, conexão bancária, cobrança ou tratamento de mensagens reais.

## Fontes internas

- [`PRODUCT-BRIEF.md`](./PRODUCT-BRIEF.md)
- [`SAAS-ARCHITECTURE.md`](./SAAS-ARCHITECTURE.md)
- [`SAAS-DOCUMENTATION-READINESS.md`](./SAAS-DOCUMENTATION-READINESS.md)
- [`MARKET-RESEARCH-SAAS.md`](./MARKET-RESEARCH-SAAS.md)
- [`competitor-analysis.md`](./competitor-analysis.md)
- [`ADR-011-IDENTITY-SESSIONS.md`](./ADR-011-IDENTITY-SESSIONS.md)
- [`SAAS-01-API-CONTRACT.md`](./SAAS-01-API-CONTRACT.md)
- [`SAAS-01-DATA-MIGRATION.md`](./SAAS-01-DATA-MIGRATION.md)
- [`SAAS-THREAT-MODEL.md`](./SAAS-THREAT-MODEL.md)
- [`WEB-MOBILE-STRATEGY.md`](./WEB-MOBILE-STRATEGY.md)
- [`CLOUD.md`](./CLOUD.md)
- [`BANKS.md`](./BANKS.md)
- [`../README.md`](../README.md)
- `../src/core.ts`
- `../server/cloud.ts`
- `../server/personal-bank.ts`
- `../db/schema.ts`

## Fontes externas já registradas no projeto

- Pluggy, uso pessoal do Meu Pluggy: https://docs.pluggy.ai/pt/docs/guides/meu-pluggy-personal-use
- Pluggy, criação de item e widget: https://docs.pluggy.ai/pt/docs/open-finance/creating-item
- Pluggy, webhooks: https://docs.pluggy.ai/en/reference/webhooks
- Banco Central, Open Finance: https://www.bcb.gov.br/meubc/faqs/s/open-finance
- ANPD, perguntas frequentes sobre proteção de dados: https://www.gov.br/anpd/pt-br/acesso-a-informacao/perguntas-frequentes
- Meta, WhatsApp Business Platform Developer Hub: https://whatsappbusiness.com/developers/developer-hub/
- Meta, coleção oficial da WhatsApp Business Platform sobre mídia: https://www.postman.com/meta/whatsapp-business-platform/folder/13382743-ecb27be5-4d27-4763-bbee-6a8002c04bf3
