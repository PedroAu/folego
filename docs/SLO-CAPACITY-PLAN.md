# Fôlego — plano de SLO, desempenho e capacidade

Data: 15/10/2026  
Estado: indicadores e método definidos; metas numéricas aguardam baseline medido, risco e capacidade da equipe.  
Escopo: beta privada e fases Open Finance, billing e WhatsApp.

## Regra de decisão

O PRD exige SLO, RTO, RPO e orçamentos antes da beta externa, mas proíbe números inventados. Este documento define o que medir e como aprovar os valores. Nenhum campo pendente representa meta vigente.

## SLIs

| Jornada | Indicador | Segmentação obrigatória |
| --- | --- | --- |
| Abrir e autenticar | proporção de sessões concluídas; latência | ambiente, cliente e provedor |
| Ler snapshot | sucesso e latência ponta a ponta | revisão zero/preenchida, região observada |
| Salvar mutação | sucesso, latência e 409 legítimo | tipo de mutação, tamanho, cliente |
| Histórico/restore | sucesso, latência e integridade | quantidade de revisões e tamanho |
| PWA/offline | shell disponível e pendência preservada | Chromium/WebKit e largura |
| Open Finance | sync concluído, atraso e reconexão | conector, estado e página, sem conteúdo financeiro |
| Billing | evento autenticado/conciliado e atraso | tipo de evento e gateway |
| WhatsApp | webhook aceito, proposta pronta e falha por etapa | texto/mídia/processador |
| Suporte | primeira resposta, solução e reabertura | categoria e severidade |
| Backup/restore | execução, verificação e duração | ambiente, tamanho e versão |

## Baseline

1. Instrumentar correlation ID e timestamps sanitizados.
2. Medir em dev/staging separados com carga sintética representativa.
3. Registrar volume, distribuição e percentis sem dados financeiros.
4. Executar testes em 320, 390 e 1440 px, Chromium e WebKit.
5. Repetir durante beta com consentimento e política aprovados.
6. Propor metas somente depois de conhecer capacidade e impacto.

## Modelo de SLO

| SLO | Janela | Meta | Evidência | Owner |
| --- | --- | --- | --- | --- |
| Disponibilidade de leitura | PENDENTE | PENDENTE DE BASELINE | dashboard/runbook | PENDENTE |
| Confirmação de gravação | PENDENTE | PENDENTE DE BASELINE | métricas API/CAS | PENDENTE |
| Integridade/isolamento | contínua | zero acesso cruzado é requisito de segurança, não error budget | testes negativos/incidentes | Segurança |
| Recuperação | PENDENTE | PENDENTE DE RTO/RPO | exercícios restore | PENDENTE |
| Integrações | PENDENTE por fase | PENDENTE DE CONTRATO E BASELINE | métricas por etapa | PENDENTE |
| Suporte | PENDENTE | PENDENTE DE COBERTURA | ferramenta de chamados | PENDENTE |

## Capacidade

Medir e limitar:

- tamanho de snapshot e request, mantendo o limite atual de 1 MiB até decisão rastreável;
- número de revisões e custo de retenção;
- contas ativas, gravações e leituras por janela;
- CPU/memória do Worker e consultas D1;
- fila, retries, idade do evento e dead letters;
- páginas, contas e movimentos por sincronização bancária;
- tamanho/tipo de mídia e custo de OCR/transcrição;
- eventos de billing, conciliação e reprocessamento;
- volume de suporte e capacidade humana.

Teste de carga precisa usar contas e dados sintéticos, respeitar limites do fornecedor e ter critério de parada. A extrapolação é identificada como hipótese.

## Alertas e error budget

Alertas se baseiam em quebra de SLO aprovado, aumento anômalo de erro, atraso de fila, falha de backup, divergência de migration/ledger, repetição de webhook, 401/403/409/429/503 e sinais de acesso indevido. Error budget nunca autoriza falha de isolamento, perda silenciosa, secret exposto ou gravação financeira sem confirmação.

## Gate antes da beta externa

- [ ] Instrumentação e dashboards sanitizados verificados.
- [ ] Baseline representativo registrado com método reproduzível.
- [ ] Metas, janelas, owners e alertas aprovados.
- [ ] RTO/RPO alinhados ao plano de continuidade.
- [ ] Carga/degradação testadas e capacidade humana avaliada.
- [ ] Custos observados e limites de segurança documentados.

