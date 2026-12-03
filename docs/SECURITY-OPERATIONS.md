# Fôlego — operação de segurança

Data: 15/10/2026  
Estado: controles e rotinas documentados; execução e owners dependem de cada fase.  
Referências: `SAAS-THREAT-MODEL.md`, `INCIDENT-RESPONSE-PLAN.md` e stories aprovadas.

## Superfícies

1. Identidade, sessão, recuperação e MFA/passkey futuro.
2. API/BFF, CSRF/origin, validação, rate limit e erros.
3. Banco por `account_id`, migrations, backup e restore.
4. PWA, cache, service worker, exportação e pendências.
5. Secrets e acessos administrativos.
6. Open Finance, webhooks e filas.
7. Billing, entitlements e conciliação.
8. WhatsApp, mídia, OCR/transcrição e conteúdo não confiável.
9. Dependências, build, artefato e cadeia de publicação.
10. Suporte, logs, telemetria e solicitações de privacidade.

## Rotinas

| Rotina | Evidência | Gate |
| --- | --- | --- |
| Revisão de acesso | lista de papéis, necessidade e remoções | antes da beta e periodicamente |
| Revisão de secrets | inventário por ambiente, rotação e owner | antes de ativar integração |
| Dependências | audit, lockfile, superfície do artefato e exceções | cada release |
| Testes negativos | matriz A/B, sessão, forged input, replay e tamanho | cada mudança de autorização |
| Migrations | schema, compatibilidade, fault injection e rollback | cada migration |
| Logs | amostra sanitizada sem conteúdo sensível | cada nova telemetria |
| Backup/restore | exercício isolado e hashes/contagens | antes da beta e cadência aprovada |
| Fornecedores | contrato, retenção, suboperadores, incidente e saída | antes da ativação |
| Incident drill | linha do tempo, comunicação e ações | antes da beta |

## Gestão de vulnerabilidade

- CRITICAL bloqueia entrega até correção ou remoção comprovada da superfície.
- HIGH exige análise imediata e decisão arquitetural/QA antes de release.
- MEDIUM vira dívida com impacto, owner e prazo aprovado.
- Findings são avaliados no código fonte, dependências e artefato; ausência de string no bundle é evidência limitada.
- Não usar `audit fix --force` sem revisão de compatibilidade.
- Exceções registram pacote, caminho, superfície, mitigação, expiração e aprovadores.

O piloto possui advisories residuais documentados em `qa/CLOUD-DEPENDENCIES.md`; eles devem ser reavaliados quando lockfile, runtime ou entradas mudarem.

## Secrets

- Armazenamento exclusivo em mecanismo de secrets do ambiente.
- Nunca em Git, bundle, backup, ticket, screenshot, chat ou telemetria.
- Escopo mínimo por ambiente e integração.
- Rotação após exposição, mudança de owner, incidente ou política aprovada.
- Logs mostram apenas presença/estado, nunca valor.

## Acesso administrativo

Conta individual, MFA quando disponível, least privilege, sessão revogável e trilha auditável. Ações de exportação, exclusão, migração, restore, billing e alteração de fornecedor requerem autenticação recente e autorização explícita. Acesso emergencial precisa de registro e revisão posterior.

## Conteúdo e dados não confiáveis

Toda entrada do navegador, webhook, banco, recibo, PDF, imagem, áudio, OCR, transcrição e modelo é não confiável. Validar esquema, tamanho, tipo real, ownership, assinatura/timestamp e regras determinísticas. Conteúdo não pode alterar instruções do sistema nem escolher `account_id`.

## Gate de segurança

- [ ] Threat model atualizado e mudanças mapeadas.
- [ ] Testes negativos e de isolamento passam.
- [ ] Dependências e artefato revisados.
- [ ] Secrets/acessos/ambientes verificados.
- [ ] Logs e suporte sanitizados.
- [ ] Backup, rollback e incidente exercitados.
- [ ] Fornecedores e tratamento de dados aprovados.
- [ ] QA emite veredito sem finding crítico aberto.

