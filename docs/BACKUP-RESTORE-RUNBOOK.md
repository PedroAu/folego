# Fôlego — runbook de backup e restauração

Data: 15/10/2026  
Estado: procedimento documental; backup independente, credenciais, agenda e ensaio em ambiente SaaS ainda precisam ser implementados e aprovados.  
Escopo: dados financeiros, identidade interna, histórico, recibos idempotentes, auditoria e configurações recuperáveis.

## Objetivo e limites

O histórico de 50 revisões no mesmo D1 ajuda a recuperar alterações do usuário, mas não substitui backup independente contra perda do banco ou do ambiente. Exportação JSON do usuário também não substitui backup operacional. Este runbook define o processo exigido por NFR-011 sem afirmar que a infraestrutura já existe.

## Conjuntos protegidos

| Conjunto | Requisito de backup | Observação |
| --- | --- | --- |
| `accounts` e identidades | Sim | Subject externo e dados de contato exigem proteção e acesso restrito |
| Estado atual, histórico e recibos | Sim | Manter relação, revisões, hashes e idempotência |
| Ledger de migração | Sim | Necessário para provar associação e rollback |
| Consentimentos/conexões | Metadados necessários | Secrets e tokens seguem cofre/fornecedor, não backup comum |
| Entitlements/billing | Sim quando ativado | Conciliar com gateway; não guardar cartão completo |
| Auditoria | Sim conforme retenção aprovada | Conteúdo financeiro bruto deve permanecer ausente |
| WhatsApp/propostas/mídia | Conforme política da fase | Mídia e transcrição usam retenção própria e mínima |
| Código e migrations | Git/artefato aprovado | Associar restore à versão e ao hash corretos |

## Invariantes

- Backup é cifrado em trânsito e repouso pelo mecanismo aprovado.
- Destino, credenciais e chaves são separados do banco operacional.
- Acesso é mínimo, auditado e não depende de um único operador.
- Restore preserva ownership por `account_id`, revisões, receipts e vínculos.
- Conta excluída não reaparece silenciosamente após restore; tombstone/política aprovada deve ser aplicada.
- Nenhum teste usa dados pessoais reais quando fixtures sintéticas atendem ao objetivo.

## Procedimento de backup

1. Confirmar ambiente, versão de schema, migrations e hash do artefato.
2. Executar mecanismo consistente do provedor, sem exportar secrets para arquivo comum.
3. Registrar identificador, início/fim, resultado, tamanho, versão e responsável.
4. Verificar integridade pelo mecanismo disponível e por metadados/contagens sanitizadas.
5. Armazenar no destino independente com política de retenção aprovada.
6. Alertar em ausência, falha, crescimento anômalo ou impossibilidade de verificar.

Agenda, retenção e classes de backup permanecem **PENDENTES DE RPO/RTO, capacidade, custo e revisão de privacidade**.

## Ensaio de restauração

1. Abrir change/incident e escolher backup autorizado.
2. Restaurar em ambiente isolado, sem acesso de usuários e sem integrações externas ativas.
3. Aplicar código/migrations compatíveis com o backup.
4. Verificar schema, foreign keys, contagens e hashes canônicos.
5. Testar duas contas sintéticas e provar isolamento, current/history/receipts, CAS e restore como nova revisão.
6. Verificar ledger, exclusões/tombstones e ausência de reativação indevida.
7. Testar filas/webhooks em modo desativado ou com fixtures; impedir replay externo.
8. Registrar duração por etapa, perda observada, divergências e decisão de aprovação.
9. Descartar com segurança o ambiente de ensaio conforme retenção.

## Restauração em incidente

- Incident Commander autoriza o ponto e o ambiente.
- Escritas são interrompidas quando necessárias para uma imagem consistente.
- Origem e estados divergentes são preservados; não usar última escrita vence.
- Restore é validado antes de rotear usuários. Para recuperação de backup, manter escritas bloqueadas até que a identidade da versão restaurada permita distinguir o estado recuperado do estado que o cliente editou. Se o ambiente reutilizar números de revisão, um mesmo `baseRevision` não basta. A recuperação exige uma geração persistida validada na escrita ou uma barreira equivalente que impeça o reenvio de bases anteriores.
- O ensaio deve restaurar uma revisão que coincida com a de uma edição offline sobre outro snapshot. A mutação antiga deve ser recusada e mantida para reconciliação explícita após reler o estado. Sem prova desse comportamento, manter a rota de escrita fechada. O restore versionado do app, que cria uma revisão nova, é um fluxo distinto.
- Integrações retornam gradualmente, com idempotência e monitoramento.
- Suporte comunica estado aprovado e preservação de pendências locais.

## Critérios de aprovação

- [ ] Backup independente configurado no ambiente correto.
- [ ] Chaves, acessos, destino e retenção aprovados.
- [ ] Monitoramento confirma execução e verificação.
- [ ] Ensaio isolado conclui schema, contagens, hashes e isolamento.
- [ ] RTO e RPO medidos e comparados com decisões aprovadas.
- [ ] Conta excluída não reaparece e eventos externos não são repetidos.
- [ ] Evidência registra somente metadados sanitizados.

