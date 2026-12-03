# Fôlego — checklist de lançamento da beta

Data: 15/10/2026  
Estado: checklist canônica; beta externa **não pronta** enquanto qualquer item bloqueante estiver aberto.

## Gate 0 — escopo e autorização

- [ ] Fase, público, número de convites e duração aprovados sem inventar metas.
- [ ] Story de lançamento válida e owner nomeado.
- [ ] Piloto privado preservado e ambiente beta separado.
- [ ] Nenhuma integração futura entrou por conveniência fora da story.

## Gate 1 — produto e UX

- [ ] Jornadas de convite, login, primeiro registro, retorno e encerramento validadas.
- [ ] Estados loading/empty/error/offline/conflict/permission/success acessíveis.
- [ ] PWA testada em Chromium/WebKit e larguras 320/390/1440.
- [ ] Textos distinguem saldo calculado, simulação, pendência e confirmação.
- [ ] Suporte, privacidade e recuperação aparecem em local acessível.

## Gate 2 — identidade e isolamento

- [ ] `account_id` canônico e identidade externa separada.
- [ ] Autorização no servidor em todas as leituras/mutações.
- [ ] Matriz A/B, troca de sessão, forged headers e enumeração passam.
- [ ] Recovery e revogação aprovados para a fase.
- [ ] Cache, pendências, exportação e service worker separados por conta.

## Gate 3 — dados e migração

- [ ] Schema/migration revisados; origem preservada.
- [ ] Ledger, contagens, hashes, idempotência, CAS e rollback exercitados.
- [ ] Migração real exige confirmação explícita; email nunca mescla contas.
- [ ] Backup independente e restore isolado aprovados.
- [ ] Exclusões não reaparecem após restore.

## Gate 4 — segurança e privacidade

- [ ] Threat model e operação de segurança atualizados.
- [ ] Inventário, finalidade, base aplicável, retenção e descarte aprovados.
- [ ] Aviso de privacidade e termos revisados por responsável humano.
- [ ] Exportação, correção, exclusão e canal do titular ensaiados.
- [ ] Secrets, acessos administrativos, logs e suporte sanitizados.
- [ ] Dependências sem finding crítico aberto e riscos residuais aceitos formalmente.

## Gate 5 — operação

- [ ] Owners, substitutos, canais e cobertura definidos.
- [ ] SLO, RTO, RPO e alertas aprovados com baseline medido.
- [ ] Capacidade/custo medidos em ambiente representativo.
- [ ] Runbooks de suporte, incidente, continuidade e restore exercitados.
- [ ] Go/no-go e rollback têm autoridade definida.

## Gate 6 — integrações ativadas na fase

### Open Finance, se incluído

- [ ] Contrato comercial, widget, consentimento, webhook, fila e revogação aprovados.
- [ ] Isolamento por conta, deduplicação, reconexão e suporte testados.

### Billing, se incluído

- [ ] Oferta/preço validados e obrigações fiscais aprovadas.
- [ ] Webhook, entitlement, conciliação, cancelamento e estorno testados.

### WhatsApp, se incluído

- [ ] API oficial, WABA/número, vínculo e desafio aprovados.
- [ ] Mídia, quarentena, antimalware, OCR/transcrição, retenção e descarte aprovados.
- [ ] Proposta, confirmação, reversão, replay e contingência testados.

## Gate 7 — qualidade e release

- [ ] Lint, typecheck, testes, build e suites E2E passam.
- [ ] CodeRabbit e QA sem blocker.
- [ ] Artefato, hash, migrations e configuração correspondem ao release aprovado.
- [ ] DevOps executa publicação dentro da autorização.
- [ ] Smoke pós-release não cria dado real desnecessário e verifica acesso/health.

## Decisão

| Campo | Valor |
| --- | --- |
| Fase | PENDENTE |
| Ambiente | PENDENTE |
| Data/janela | PENDENTE |
| Autoridade go/no-go | PENDENTE |
| Veredito QA | PENDENTE |
| Riscos aceitos | PENDENTE |
| Resultado | NO-GO até fechamento dos gates aplicáveis |

