# Fôlego — plano de resposta a incidentes

Data: 15/10/2026  
Estado: processo definido; contatos, severidades temporais e obrigação de notificação dependem de aprovação operacional e jurídica.  
Escopo: segurança, privacidade, disponibilidade, integridade financeira, fornecedores e canais futuros.

## Princípios

1. Proteger pessoas e impedir ampliação do impacto.
2. Preservar evidências sanitizadas e uma linha do tempo verificável.
3. Nunca usar produção para experimentos ou inserir fixtures em contas reais.
4. Manter o piloto privado e fases futuras separados por ambiente e configuração.
5. Comunicar fatos confirmados, alcance conhecido, incertezas e ações concretas.

## Papéis do incidente

| Papel | Função | Definição pendente |
| --- | --- | --- |
| Incident Commander | Coordena, decide severidade e encerra | Titular e substituto |
| Técnico | Contém, investiga, recupera e valida | Escala por componente |
| Segurança/Privacidade | Avalia exposição, titulares e obrigações | Responsável aprovado |
| Comunicação/Suporte | Mantém mensagens e protocolos coerentes | Canais e aprovadores |
| Scribe | Registra horários, decisões, evidências e responsáveis | Titular por incidente |

## Categorias e severidade

| Nível | Critério | Ação inicial |
| --- | --- | --- |
| SEV-1 | Acesso entre contas, segredo exposto, perda ampla, comprometimento ativo ou risco material a titulares | Conter imediatamente, acionar todos os papéis e avaliar desativação do fluxo afetado |
| SEV-2 | Indisponibilidade relevante, corrupção limitada, webhook/cobrança sistematicamente incorreto ou recuperação falhando | Isolar componente, preservar dados e acionar técnico + owner |
| SEV-3 | Falha parcial com alternativa segura, poucos usuários ou integração externa degradada | Aplicar contorno documentado e acompanhar |
| SEV-4 | Defeito sem impacto material em segurança, dados ou acesso | Fluxo normal de suporte/backlog |

Prazos de resposta e atualização serão definidos no `SLO-CAPACITY-PLAN.md` após medição e capacidade; não são presumidos aqui.

## Ciclo de resposta

### 1. Detectar e declarar

- Abrir identificador de incidente e linha do tempo.
- Registrar ambiente, primeira evidência, correlation IDs, componente e reporter.
- Classificar impacto potencial sem copiar conteúdo financeiro.
- Nomear Incident Commander e scribe.

### 2. Conter

- Revogar segredo, sessão ou acesso comprometido pelo mecanismo aprovado.
- Desabilitar flag, webhook ou integração afetada de forma reversível.
- Preservar origem e cópias antes de qualquer recuperação.
- Bloquear publicação, migração ou job que possa ampliar o dano.
- Não apagar evidência nem aplicar “última escrita vence” a estados divergentes.

### 3. Investigar

- Construir linha do tempo com logs sanitizados e mudanças implantadas.
- Determinar contas, revisões, eventos e fornecedores afetados usando IDs internos.
- Verificar hipóteses contra evidência; separar confirmado, provável e desconhecido.
- Consultar `SAAS-THREAT-MODEL.md`, runbooks e contratos da fase.

### 4. Erradicar e recuperar

- Corrigir a causa em story própria e passar gates proporcionais.
- Restaurar somente por runbook, com verificação de hashes/contagens e autorização.
- Confirmar isolamento entre contas e ausência de replay antes de reativar.
- Acompanhar regressão e efeitos atrasados de filas/webhooks.

### 5. Comunicar

- Suporte usa mensagem aprovada, sem especular culpado, prazo ou alcance.
- Comunicação a titulares, fornecedores ou autoridade depende de avaliação jurídica e dos fatos do incidente.
- Registrar destinatário, conteúdo aprovado, horário e responsável.

### 6. Encerrar e aprender

- Incident Commander confirma contenção, recuperação e monitoramento.
- Produzir post-mortem sem culpa: impacto, linha do tempo, causa, detecção, resposta, ações e owners.
- Vincular ações a stories e verificar conclusão; atualizar threat model e runbooks.

## Runbooks por cenário

| Cenário | Contenção | Recuperação mínima |
| --- | --- | --- |
| Acesso horizontal | Suspender rota/flag, revogar sessões suspeitas | Provar autorização negativa A/B e revisar logs sanitizados |
| Segredo exposto | Revogar/rotacionar no fornecedor e ambiente | Confirmar uso anterior, atualizar dependências e testar sem revelar valor |
| Corrupção/divergência | Congelar escrita afetada e preservar versões | Comparar hashes/contagens, restaurar cópia aprovada, manter trilha |
| D1/host indisponível | Manter cliente em leitura honesta e pendências separadas | Restaurar serviço, verificar schema, current/history/receipts e filas |
| Pluggy/Open Finance | Suspender sincronização do item/adapter | Reconciliar eventos, consentimento e deduplicação antes de retomar |
| Billing | Suspender mudança automática de entitlement | Reconciliar eventos e restaurar acesso conforme política aprovada |
| WhatsApp/mídia | Pausar webhook/download/processador | Verificar assinatura, replay, quarentena, propostas e descarte |
| Dependência vulnerável | Avaliar exploração e superfície do artefato | Atualizar com gates; documentar risco residual quando não houver correção |

## Evidência permitida

Guardar correlation ID, IDs internos pseudonimizados, revisão, código de erro, timestamps, versão, hash de artefato, decisão e responsável. Conteúdo financeiro, mídia, transcrição, token, cookie, segredo e dado de cartão ficam fora de tickets e post-mortems comuns.

## Exercícios obrigatórios antes da beta externa

- [ ] Acesso entre contas e revogação de sessão.
- [ ] Perda do banco operacional com restore verificado.
- [ ] Segredo de fornecedor comprometido.
- [ ] Webhook duplicado/fora de ordem.
- [ ] Indisponibilidade do provedor com PWA/CLI preservadas.
- [ ] Solicitação de privacidade durante incidente.
- [ ] Comunicação simulada com fatos incompletos.

## Pendências bloqueantes

- Contatos e substitutos de cada papel.
- Ferramenta de incidente e retenção dos registros.
- Critérios temporais coerentes com SLO e capacidade.
- Parecer jurídico sobre comunicação e notificação aplicável.
- Evidência de pelo menos um exercício de mesa e um restore técnico.

