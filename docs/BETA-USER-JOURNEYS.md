# Fôlego SaaS — matriz resumida de jornadas da beta

Data original: 15/10/2026  
Atualização de elegibilidade e convite: 21/10/2026

Estado: resumo operacional de UX; não autoriza implementação nem ações externas.

Documento detalhado: [`SAAS-UX-SPEC.md`](./SAAS-UX-SPEC.md).

## Legenda de fase

| Código | Marco |
| --- | --- |
| P0 | Piloto privado preservado |
| P1 | SAAS-01, fundação local com dados sintéticos |
| P2 | Beta privada manual e histórias de identidade/privacidade/operação |
| P3-WA | Beta WhatsApp, após fundação e beta manual |
| P3-OF | Beta Open Finance, após fundação e beta manual |
| P4 | Beta paga |
| P5 | Lançamento público |
| P6 | Mobile nativo, se validado |

P3-WA e P3-OF são trilhas independentes; a legenda não define prioridade entre elas.

## Matriz de jornadas

| Jornada | Fase | Pré-condições | Estados principais | Evidência de validação | Owner primário |
| --- | --- | --- | --- | --- | --- |
| Preservar piloto | P0/P1 | Backup conhecido; acesso privado mantido | disponível, degradado, rollback | piloto segue privado e dados pessoais não mudam; regressão documentada | Product + Dev + QA |
| Aceitar convite | P2 | Convite controlado e política aprovada | emitido, aceito, expirado, recusado, revogado, falha | `aceito` é terminal; reutilização é replay recusado; reemissão/concorrência não duplicam conta; resposta não enumera outra conta | Product + Identity + QA |
| Verificar elegibilidade etária | P2 | Política Jurídico/Privacidade versionada | desconhecida, `<16`, `16`, `17`, `18+`, revisão necessária, recusada | `<16` não provisiona; 16/17 só ativam pelo procedimento aprovado; responsável não recebe acesso financeiro implícito | Product + Privacy/Legal + QA |
| Login e retorno seguro | P1 base; P2 completo | Provedor/adaptador aprovado; destino interno permitido | autenticando, autenticado, 401, 403, 503 | conta resolvida server-side; URL externa não controla retorno | Identity + Security |
| Provisionar conta | P1 | Identidade verificada; provisionamento permitido | criando, ativa, suspensa, falha | concorrência converge; email igual não funde contas | Dev + Architect |
| Aceitar termos/aviso | P2 | Textos e versão aprovados | pendente, aceito, nova versão, recusado | versão registrada; texto acessível antes da confirmação | Product + Privacy/Legal |
| Primeira configuração | P2 | Conta ativa e sessão válida | vazia, configurando, pronta, erro | pt-BR/BRL/fuso coerentes; nenhum atributo autoriza acesso | Product + UX |
| Primeiro movimento | P2 | Conta ativa; core disponível | vazio, editando, inválido, local, sincronizando, confirmado | movimento validado; resumo atualizado; confirmação persistente | Product + Dev + QA |
| Retornar em outro dispositivo | P1/P2 | Mesma identidade vinculada | carregando, confirmado, offline, pendente, conflito | mesma conta vê revisão confirmada; conta diferente não vê dados | Dev + QA |
| Sessão expirar com mutação | P1/P2 | Tentativa ainda não confirmada | sessão expirada, tentativa preservada, reautenticando, confirmada/conflito | tentativa não some nem é enviada para outra conta | Identity + Dev + QA |
| Trocar conta/identidade | P1/P2 | Segunda identidade disponível | sem pendência, pendência bloqueante, troca concluída | cache e fila de A nunca seguem para B | Identity + Dev + QA |
| Listar/revogar sessões | P2 | Autenticação própria e contrato de sessão | atual, ativa, revogando, revogada, falha | token nunca exibido; logout invalida servidor | Identity + Security |
| Recuperar acesso | P2 | Canal e política aprovados | solicitada, enviada quando aplicável, expirada, bloqueada, concluída | resposta neutra; sem enumeração; suporte não recebe segredo | Identity + Support + Security |
| Configurar MFA/passkey | Futuro P2/P5 | Estratégia e provedor decididos | elegível, cadastrando, ativa, desafio, recuperação, removida | método funciona com alternativa aprovada e autenticação recente | Identity + Security + Product |
| Trabalhar offline | P1/P2 | Shell e cópia confirmada disponíveis | offline, leitura, tentativa local, fila, reconectando | interface não chama tentativa de sincronizada; SW exclui API/sessão | Dev + QA |
| Resolver conflito | P1/P2 | Revisão local diverge da nuvem | conflito, exportando tentativa, carregando nuvem, restore | tentativa preservada; nenhuma sobrescrita silenciosa | Product + Dev + QA |
| Consultar histórico/restore | P1/P2 | Histórico da própria conta | lista, detalhe, confirmando, restaurado, erro | restore só da própria conta e cria nova revisão | Dev + QA |
| Exportar backup financeiro | P1/P2 | Conta válida; conexão para ação crítica | preparando, pronto, falhou, substituição pendente | JSON validado; importação confirma antes de substituir | Dev + QA |
| Solicitar exportação de privacidade | P2 | Inventário/retenção/canal aprovados; autenticação recente quando exigida | solicitada, preparando, pronta, expirada, falhou | arquivo privado e completo conforme contrato; status acompanhável | Privacy + Dev + Support |
| Encerrar conta | P2 | Política aprovada; autenticação recente | revisão de efeitos, confirmando, deletion_pending, parcial, concluída | sessões/integrações/dados tratados conforme política; sem prazo inventado | Privacy + Product + Operations |
| Abrir suporte | P2 | Canal e runbook aprovados | escolhendo categoria, enviado, em análise, resolvido | correlation ID sanitizado; nenhum segredo ou conteúdo bruto | Support + Operations |
| Instalar PWA | P2 | Browser compatível | disponível, instrução, instalada, não suportada | uso no navegador continua completo; aparelho físico validado | Product + QA |
| Navegar desktop | P1/P2 | Viewport suportado | sidebar, conteúdo, dialog/página | 1440 px, teclado, foco, sem scroll horizontal | UX + QA |
| Navegar mobile | P1/P2 | Viewport/browser suportado | navegação inferior, Mais, formulário, teclado virtual | 320/390 px, alvos de 44 px, safe area e leitor de tela | UX + QA |
| Conectar instituição | P3-OF | Contrato comercial, widget e privacidade aprovados | não conectada, consentindo, conectada, falha | vínculo usa `account_id`; cobertura não é presumida | Banking + Architect + QA |
| Sincronizar Open Finance | P3-OF | Conexão ativa e webhook/fila operacionais | sincronizando, atualizada, degradada, expirada, reconectar | dedupe, última tentativa/atualização e falhas observáveis | Banking + Operations + QA |
| Revogar conexão bancária | P3-OF | Conexão da própria conta | pausando, removida, revogação externa necessária, concluída | novos jobs cessam; efeito sobre importados é explicado | Banking + Privacy + Support |
| Ver plano/entitlement | P4 | Oferta e entitlement server-side aprovados | sem plano, ativo, ação necessária, cancelado | UI coincide com servidor; cliente não escolhe permissão | Billing + Product + QA |
| Contratar plano | P4 | Preço, gateway, fiscal e termos aprovados | checkout, retorno, processamento, ativa, falha | retorno sozinho não ativa acesso; cartão fica no gateway | Billing + Finance/Legal + QA |
| Cancelar assinatura | P4 | Assinatura ativa e política aprovada | revisando efeito, solicitada, agendada se aplicável, cancelada | condição efetiva vem da fonte de verdade; conta não é excluída | Billing + Support + Product |
| Vincular WhatsApp | P3-WA | Conta oficial, API, consentimento e privacy aprovados | desafio, aguardando, vinculado, expirado, recusado, revogado | desafio único liga número à sessão autenticada correta | Messaging + Security + QA |
| Enviar texto | P3-WA | Número vinculado | recebida, extraindo, esclarecimento, proposta, rejeitada | proposta rastreável; entrada ambígua não grava | Messaging + Product + QA |
| Enviar áudio/foto/documento | P3-WA | Número vinculado; formatos e limites aprovados | fila, download, quarentena, scan, extração, falha | MIME/tamanho/scan verificados; mídia não vai para log | Messaging + Security + Privacy |
| Confirmar proposta do WhatsApp | P3-WA | Proposta da própria conta com campos obrigatórios | pendente, corrigindo, confirmando, confirmada, conflito | mesma validação/idempotência do core; retry não duplica | Messaging + Finance Core + QA |
| Reverter lançamento do WhatsApp | P3-WA | Lançamento confirmado e regra de reversão disponível | revisando, revertendo, revertido, falha | nova operação auditável preserva mensagem/proposta/origem | Finance Core + QA |
| Desvincular WhatsApp | P3-WA | Vínculo ativo e sessão recente quando exigida | confirmando, desvinculado, falha | novas mensagens não geram proposta; registros não somem silenciosamente | Messaging + Privacy + Support |

## Estados transversais obrigatórios

| Estado | Evidência mínima |
| --- | --- |
| Loading | texto específico e anúncio acessível; ações incompatíveis bloqueadas |
| Empty | ausência real e próxima ação; nenhum dado fictício tratado como real |
| Local/pending | mensagem explícita de que falta confirmação do servidor |
| Offline | última cópia confirmada identificada; tentativa local separada |
| Conflict | tentativa preservada; carregar nuvem ou exportar tentativa |
| Partial | campo/origem indisponível marcado; sem inferência silenciosa |
| Error | explicação, preservação, próximo passo e correlation ID sanitizado |
| Success | mudança persistente na tela; toast não é evidência única |
| Permission/consent | estado textual e caminho oficial de autorizar/revogar |

## Matriz de rastreabilidade resumida

| Bloco | PRD | Principal fase |
| --- | --- | --- |
| Conta, login e sessão | FR-001–FR-008; NFR-001–NFR-008 | P1/P2 |
| Núcleo financeiro | FR-009–FR-017; NFR-017 | P1 regressão/P2 uso |
| Sync, offline e recovery de dados | FR-018–FR-025; NFR-009–NFR-016 | P1/P2 |
| Migração do piloto | FR-026–FR-030; CON-001–CON-004 | P1 |
| Web/mobile PWA | FR-031–FR-034; NFR-014–NFR-016 | P1/P2 |
| Privacidade e encerramento | FR-035–FR-039; NFR-026–NFR-029 | P2 |
| Open Finance | FR-040–FR-046; CON-005–CON-006 | P3-OF |
| Planos/cobrança | FR-047–FR-051; CON-007 | P4 |
| Desempenho/tarefas longas | NFR-018–NFR-020 | P2 e integrações futuras |
| CLI/operação e suporte | FR-052–FR-055; NFR-021–NFR-025 | P1/P2 |
| WhatsApp | FR-056–FR-066; NFR-030–NFR-036; CON-015–CON-018 | P3-WA |

## Lacunas que bloqueiam jornadas futuras

| Lacuna | Jornadas afetadas | Owner para fechar |
| --- | --- | --- |
| Provedor público, recovery e MFA/passkey | login público, sessões e recuperação | Product + Architect + Security |
| Convites e textos legais | convite, onboarding e beta externa | Product + Privacy/Legal + Operations |
| Retenção, exportação e exclusão | privacidade e encerramento | Privacy/Legal + Architect |
| Suporte, incidente e SLO/RTO/RPO | erros, suporte e indisponibilidade | Operations + DevOps + Product |
| Contrato Open Finance | consentimento, sync e revogação | Product + Banking + Privacy |
| Oferta, preço, fiscal e gateway | planos, checkout e cancelamento | Product + Finance/Legal + Billing |
| Conta oficial e processadores do WhatsApp | vínculo, mídia, extração e resposta | Product + Messaging + Security + Privacy |
| Pesquisa e linha de base | metas de ativação/uso, nativo e priorização | Product + UX Research |

Nenhuma lacuna deve ser preenchida com métrica, prazo, preço, fornecedor ou cobertura presumidos.
