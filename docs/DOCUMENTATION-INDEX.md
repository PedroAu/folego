# Fôlego — índice canônico da documentação

Data: 21/10/2026  
Escopo: piloto privado e evolução SaaS B2C.  
Regra: documentação descreve requisitos e gates; não comprova implementação, publicação, contratação, consentimento ou operação real.

## 1. Produto e pesquisa

| Documento | Finalidade |
| --- | --- |
| [PRODUCT-BRIEF.md](./PRODUCT-BRIEF.md) | Problema e escopo do piloto pessoal |
| [PRD-SAAS.md](./PRD-SAAS.md) | Requisitos, fases e gates do SaaS B2C |
| [MARKET-RESEARCH-SAAS.md](./MARKET-RESEARCH-SAAS.md) | Evidência externa, concorrência e hipóteses |
| [SAAS-DOCUMENTATION-READINESS.md](./SAAS-DOCUMENTATION-READINESS.md) | Auditoria da cobertura documental e bloqueios |
| [DOCUMENTATION-GOVERNANCE.md](./DOCUMENTATION-GOVERNANCE.md) | Owners, precedência, estados e mudança documental |
| [OPEN-DECISIONS-REGISTER.md](./OPEN-DECISIONS-REGISTER.md) | Decisões humanas e externas ainda abertas, com owners e gates |
| [OWNER-DIRECTION-DECISIONS-2026-10-30.md](./OWNER-DIRECTION-DECISIONS-2026-10-30.md) | Direções do owner para D-02, D-03, D-04 e D-07, com limites e pendências preservados |

## 2. Arquitetura e contratos técnicos

| Documento | Finalidade |
| --- | --- |
| [ARCHITECTURE.md](./ARCHITECTURE.md) | ADRs históricos do piloto |
| [FULLSTACK-ARCHITECTURE.md](./FULLSTACK-ARCHITECTURE.md) | Visão full stack unificada e alinhamento SaaS |
| [SAAS-ARCHITECTURE.md](./SAAS-ARCHITECTURE.md) | Direção modular, fases e roadmap técnico |
| [ADR-011-IDENTITY-SESSIONS.md](./ADR-011-IDENTITY-SESSIONS.md) | Decisão de conta interna e identidade neutra |
| [SAAS-01-API-CONTRACT.md](./SAAS-01-API-CONTRACT.md) | API da fundação de conta e finanças |
| [SAAS-01-DATA-MIGRATION.md](./SAAS-01-DATA-MIGRATION.md) | Migração aditiva, ledger e rollback |
| [SAAS-02-IDENTITY-ARCHITECTURE.md](./SAAS-02-IDENTITY-ARCHITECTURE.md) | Cadastro, recovery, MFA/passkey e sessões |
| [SAAS-02-IDENTITY-DECISION-PACKET.md](./SAAS-02-IDENTITY-DECISION-PACKET.md) | Proposta D-02/D-03/D-04, alternativas de IdP, menores, políticas e gate atual |
| [SAAS-03-PRIVACY-ARCHITECTURE.md](./SAAS-03-PRIVACY-ARCHITECTURE.md) | Exportação, exclusão, retenção e auditabilidade |
| [SAAS-04-OPEN-FINANCE-ARCHITECTURE.md](./SAAS-04-OPEN-FINANCE-ARCHITECTURE.md) | Integração comercial multiusuário |
| [SAAS-05-BILLING-ARCHITECTURE.md](./SAAS-05-BILLING-ARCHITECTURE.md) | Planos, entitlements e cobrança |
| [WHATSAPP-INTEGRATION-ARCHITECTURE.md](./WHATSAPP-INTEGRATION-ARCHITECTURE.md) | Canal oficial, mídia, proposta e confirmação |
| [SAAS-THREAT-MODEL.md](./SAAS-THREAT-MODEL.md) | Ameaças, controles e matriz negativa |
| [SECURITY-OPERATIONS.md](./SECURITY-OPERATIONS.md) | Rotinas de segurança, acesso, secrets e vulnerabilidades |

## 3. Experiência web e mobile

| Documento | Finalidade |
| --- | --- |
| [DESIGN-CONTRACT.md](./DESIGN-CONTRACT.md) | Contrato visual do piloto |
| [WEB-MOBILE-STRATEGY.md](./WEB-MOBILE-STRATEGY.md) | PWA primeiro e critérios para app nativo |
| [SAAS-UX-SPEC.md](./SAAS-UX-SPEC.md) | Navegação, jornadas, estados, conteúdo e acessibilidade SaaS |
| [BETA-USER-JOURNEYS.md](./BETA-USER-JOURNEYS.md) | Matriz de fases, pré-condições, estados, evidências e owners |
| [IPHONE.md](./IPHONE.md) | Instalação e limites da PWA no iPhone |

## 4. Dados, privacidade e termos

| Documento | Finalidade | Estado de uso externo |
| --- | --- | --- |
| [CLOUD.md](./CLOUD.md) | Persistência e recuperação do piloto | Implementado com limites registrados |
| [BANKS.md](./BANKS.md) | Fluxo pessoal Meu Pluggy do piloto | Ativação real pendente |
| [DATA-INVENTORY-RETENTION.md](./DATA-INVENTORY-RETENTION.md) | Inventário e decisões de retenção/descarte | Requer campos e owners finais |
| [LGPD-PRIVACY-OPERATIONS.md](./LGPD-PRIVACY-OPERATIONS.md) | Direitos, solicitações, incidentes e operadores | Requer revisão jurídica/operacional |
| [BETA-PRIVACY-NOTICE-DRAFT.md](./BETA-PRIVACY-NOTICE-DRAFT.md) | Aviso de privacidade da beta | Draft; não publicar sem preencher e revisar |
| [BETA-TERMS-DRAFT.md](./BETA-TERMS-DRAFT.md) | Termos de uso da beta | Draft; não publicar sem preencher e revisar |

## 5. Operação e lançamento

| Documento | Finalidade |
| --- | --- |
| [SUPPORT-PLAYBOOK.md](./SUPPORT-PLAYBOOK.md) | Atendimento, classificação e escalonamento |
| [INCIDENT-RESPONSE-PLAN.md](./INCIDENT-RESPONSE-PLAN.md) | Segurança, privacidade, integridade e comunicação |
| [BACKUP-RESTORE-RUNBOOK.md](./BACKUP-RESTORE-RUNBOOK.md) | Backup independente e restore verificável |
| [BUSINESS-CONTINUITY-DISASTER-RECOVERY.md](./BUSINESS-CONTINUITY-DISASTER-RECOVERY.md) | Degradação, continuidade e recuperação |
| [SLO-CAPACITY-PLAN.md](./SLO-CAPACITY-PLAN.md) | SLIs, baseline, SLO/RTO/RPO e capacidade |
| [BETA-OPERATIONS-RUNBOOK.md](./BETA-OPERATIONS-RUNBOOK.md) | Preparação e rotina operacional da beta |
| [BETA-LAUNCH-CHECKLIST.md](./BETA-LAUNCH-CHECKLIST.md) | Gates e decisão go/no-go |

## 6. Stories e sequência

| Story | Resultado | Estado atual |
| --- | --- | --- |
| [SAAS-01](../../../docs/stories/SAAS-01.story.md) | Conta interna, migração e API v1 | In Progress / NEEDS_WORK; sem aceite final QA |
| [SAAS-02](../../../docs/stories/SAAS-02.story.md) | Identidade pública e onboarding | Draft / NO-GO; pacote de decisão pronto, D-02/D-03/D-04 abertas |
| [SAAS-03](../../../docs/stories/SAAS-03.story.md) | Privacidade e ciclo de dados | Draft; depende de revisão jurídica/operacional |
| [SAAS-04](../../../docs/stories/SAAS-04.story.md) | Open Finance comercial | Backlog; depende de contrato/provedor |
| [SAAS-05](../../../docs/stories/SAAS-05.story.md) | Billing e entitlements | Backlog; depende de oferta/gateway/fiscal |
| [SAAS-06](../../../docs/stories/SAAS-06.story.md) | Segurança e observabilidade | Draft; depende de baseline e owners |
| [SAAS-07](../../../docs/stories/SAAS-07.story.md) | Operação da beta | Backlog; depende de capacidade e canais |
| [SAAS-08](../../../docs/stories/SAAS-08.story.md) | Entrada oficial pelo WhatsApp | Backlog; depende de conta oficial e processadores |

## 7. Rastreabilidade do PRD

| Requisitos | Artefatos primários |
| --- | --- |
| FR-001–FR-008; NFR-001–NFR-008 | ADR-011, API SAAS-01, SAAS-02, threat model, UX spec |
| FR-009–FR-017; NFR-017 | arquitetura full stack, core/piloto, UX spec |
| FR-018–FR-025; NFR-009–NFR-016 | CLOUD, API/migration SAAS-01, UX spec, backup/restore |
| FR-026–FR-030; CON-001–CON-004 | migration SAAS-01, ADR-011, stories SAAS-01/02 |
| FR-031–FR-034; NFR-014–NFR-016 | web/mobile strategy, UX spec, user journeys, iPhone |
| FR-035–FR-039; NFR-026–NFR-029 | SAAS-03, inventário, operações LGPD, notices e incidentes |
| FR-040–FR-046; CON-005–CON-006 | SAAS-04, BANKS como limite do piloto, UX e operação |
| FR-047–FR-051; CON-007 | SAAS-05, termos, UX e operação |
| FR-052–FR-055; NFR-021–NFR-025 | full stack, stories, runbooks, segurança, lançamento |
| FR-056–FR-066; NFR-030–NFR-036; CON-015–CON-018 | arquitetura/story SAAS-08, UX, privacidade, suporte e incidente |
| CON-008–CON-014 | PRD, arquitetura SaaS, web/mobile, governança e stories |

## 8. Leitura recomendada

1. `PRD-SAAS.md` para objetivos e limites.
2. `SAAS-DOCUMENTATION-READINESS.md` para o gate atual.
3. Story da fase pretendida.
4. Arquitetura e contratos dessa fase.
5. UX, privacidade, segurança e runbooks aplicáveis.
6. Evidências de QA/deploy somente para saber o que foi realmente executado.

