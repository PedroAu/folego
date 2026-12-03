# Fôlego — runbook operacional da beta

Data: 15/10/2026  
Estado: operação desenhada; ambientes SaaS, responsáveis e fornecedores ainda não estão ativados.  
Escopo: preparação, abertura controlada, operação diária, mudança e encerramento da beta.

## Fronteiras

- O Site atual continua sendo o piloto privado e não deve ser transformado em beta pública.
- Dev, staging e produção usam dados, chaves, filas e configurações separados.
- Staging utiliza dados sintéticos, salvo autorização e política específica.
- Publicação, migração real, fornecedor, cobrança, banco e WhatsApp exigem gates próprios.
- CLI first: provisionamento, verificação, migração, rollback, auditoria e estados de integrações precisam de operação independente da UI.

## Papéis operacionais

| Papel | Responsabilidade |
| --- | --- |
| Product Owner | Autoriza escopo da fase e critérios de saída |
| Architect | Aprova decisões e compatibilidade entre módulos |
| Data Engineer | Revisa schema, migration, índices e recuperação |
| Developer | Implementa story e registra evidências |
| QA | Emite veredito de qualidade e segurança da entrega |
| DevOps | Opera Git/push/PR/release, ambientes, secrets e deploy |
| Segurança/Privacidade | Revisa tratamento, acesso, incidente e fornecedores |
| Suporte | Atende pelo playbook e escala |

Nomes, contatos e substitutos devem ser registrados antes da beta.

## Ambientes

| Ambiente | Dados | Integrações | Finalidade |
| --- | --- | --- | --- |
| Local | fixtures/SQLite-D1 local | mocks ou sandbox permitido | desenvolvimento e testes |
| Staging | sintéticos por padrão | credenciais separadas e modo de teste | migration, E2E, carga e runbooks |
| Piloto privado | dados atuais do titular | Meu Pluggy pessoal, somente se ativado | continuidade do produto existente |
| Beta/produção | dados de convidados aprovados | contratos comerciais e canais aprovados | operação externa controlada |

## Rotina antes de cada mudança

1. Confirmar story, escopo, ambiente, autorização e responsável.
2. Revisar impacto em identidade, dados, privacidade, integrações e rollback.
3. Executar lint, typecheck, testes, build e suites da story.
4. Revisar migrations aditivas, flags fail closed e compatibilidade.
5. Verificar secrets por nome, sem expor valores em logs ou chat.
6. Executar CodeRabbit e resolver findings conforme severidade.
7. Registrar artefato exato, hash, versão e evidências.
8. Obter parecer QA; DevOps executa publicação somente com autorização.

## Abertura da beta

1. Conferir `BETA-LAUNCH-CHECKLIST.md` e gates da fase.
2. Congelar mudanças não relacionadas durante a janela aprovada.
3. Confirmar monitoramento, alertas, suporte, incidente e backup.
4. Provisionar somente contas convidadas e registrar consentimentos/aceites aplicáveis.
5. Ativar flags gradualmente; não migrar automaticamente por email.
6. Verificar jornadas críticas com conta sintética e, depois, conta beta autorizada.
7. Registrar decisão go/no-go e owners de observação.

## Rotina diária/semanal

- Verificar health/readiness, taxa de erro, latência, filas e backups.
- Revisar 401/403/409/429/503, divergências e tentativas de replay.
- Conferir chamados, incidentes, solicitações de privacidade e dependências.
- Avaliar capacidade/custo com dados medidos, sem transformar correlação em causalidade.
- Revisar integrações e consentimentos expirados sem forçar reconexão.
- Manter logs sanitizados e acesso administrativo auditado.

Cadência final e horários dependem da capacidade da equipe.

## Mudança e rollback

- Flags têm default seguro e valor inválido falha fechado.
- Migration é aditiva; origem permanece até corte aprovado em story própria.
- Rollback preserva estados divergentes e interrompe quando reconciliar automaticamente seria inseguro.
- Reativação ocorre por componente, com monitoramento e idempotência.
- Deploy anterior não é restaurado se schema/dados não forem compatíveis; seguir plano da story.

## Operação por integração

### Identidade

Monitorar resolução, provisionamento, sessão revogada e conta suspensa. Email não autoriza nem mescla. Falha do provider retorna erro honesto sem confiar em header do cliente.

### Open Finance

Monitorar consentimento, estado, última sincronização, webhook/fila, deduplicação e revogação. O fluxo pessoal Meu Pluggy não atende ao SaaS comercial.

### Billing

Gateway é fonte do evento; entitlement interno é fonte de autorização no servidor. Eventos passam por autenticação, idempotência e conciliação. Cliente não escolhe plano.

### WhatsApp

Somente API oficial. Vínculo nasce de sessão autenticada e desafio único. Mídia passa por validação, quarentena e varredura; extração cria proposta, nunca mutação automática ambígua.

## Encerramento ou pausa da beta

1. Suspender novos convites e integrações conforme risco.
2. Informar participantes pelo canal aprovado.
3. Preservar exportação, solicitações de titular e suporte.
4. Revogar secrets/fornecedores que deixarem de ser usados.
5. Aplicar retenção e descarte aprovados.
6. Exportar métricas agregadas e registrar aprendizado.
7. Manter backups/ledger conforme obrigação aprovada e testar não restauração indevida de exclusões.

## Gates

- [ ] Ambientes e acessos separados.
- [ ] Owners/substitutos e canais definidos.
- [ ] Monitoramento, alertas, suporte e incidente exercitados.
- [ ] Backup independente e restore testado.
- [ ] SLO/RTO/RPO e capacidade aprovados.
- [ ] Privacidade, termos e fornecedores revisados.
- [ ] Go/no-go registrado sem pendência crítica.

