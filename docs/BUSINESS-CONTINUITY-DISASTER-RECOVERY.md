# Fôlego — continuidade e recuperação de desastre

Data: 15/10/2026  
Estado: estratégia documentada; valores de RTO/RPO, fornecedores e ensaios permanecem pendentes de medição e aprovação.  
Escopo: PWA, APIs, identidade, D1/SQL futuro, integrações e operação da beta.

## Serviços e degradação segura

| Capacidade | Dependência | Comportamento seguro durante falha |
| --- | --- | --- |
| Abrir PWA | host, assets, service worker | Exibir shell/cópia confirmada quando disponível; informar desatualização |
| Login/sessão | provedor de identidade | Não criar fallback inseguro; manter dados locais separados |
| Ler/gravar nuvem | API + banco | Leitura da última cópia confirmada; pendência separada; não afirmar salvamento |
| Restore/histórico | banco + API | Bloquear restore se origem não puder ser validada |
| Open Finance | provedor, webhook, fila | PWA/CLI manual continuam; mostrar última sincronização real |
| Billing | gateway, webhook | Não remover acesso por evento não autenticado ou não conciliado |
| WhatsApp | Meta, mídia, OCR/transcrição | PWA/CLI continuam; propostas não confirmadas não viram lançamento |
| Suporte | ferramenta/canal | Canal alternativo aprovado sem transportar dados financeiros |

## Cenários

1. Falha regional ou ampla do host.
2. Banco indisponível, corrompido ou migration incompatível.
3. Provedor de identidade indisponível ou comprometido.
4. Perda/rotação de segredo de integração.
5. Fila atrasada, webhook repetido ou processador indisponível.
6. Deploy defeituoso ou dependência vulnerável.
7. Conta operacional bloqueada ou fornecedor encerrado.
8. Indisponibilidade de pessoas-chave.

## Estratégia

- **Prevenir:** ambientes e secrets separados, migrations aditivas, flags fail closed, least privilege, revisão de dependências e mudanças rastreadas.
- **Detectar:** health/readiness, erro/taxa/latência, falha de backup, atraso de fila, divergência de ledger e alertas por fornecedor.
- **Conter:** desligar fluxo afetado, preservar origem, impedir replay e manter canais equivalentes independentes.
- **Recuperar:** seguir backup/restore, validar isolamento e reativar por etapas.
- **Aprender:** post-mortem, ações com owner, atualização de risco, runbook e story.

## RTO e RPO

O PRD proíbe inventar valores. Antes da beta externa:

1. medir tempo real de detecção, restore e validação em ambiente representativo;
2. estimar volume e frequência de escrita por fluxo;
3. identificar perda aceitável por dados financeiros, identidade, billing e mensagens;
4. confrontar risco do usuário, capacidade da equipe, custo e recursos do fornecedor;
5. aprovar RTO/RPO por classe e registrar responsáveis;
6. repetir o exercício até que a evidência atenda os valores aprovados.

## Ordem de recuperação

1. Identidade e autorização.
2. Banco e integridade por conta.
3. API financeira e leitura.
4. Gravações/CAS/restauração.
5. Auditoria e suporte.
6. Open Finance, billing e WhatsApp, um por vez, com replay controlado.

## Dependência de fornecedor

Cada fornecedor futuro precisa de owner, contatos, status page, limites, exportação, encerramento, retenção, suboperadores e plano de saída registrados. Nenhum fornecedor está aprovado apenas por ser citado na arquitetura.

## Exercícios

- Trimestralidade ou frequência final: **PENDENTE DE RISCO E CAPACIDADE**.
- Exercício de mesa: indisponibilidade + comunicação + privacidade.
- Restore técnico: backup independente em ambiente isolado.
- Failover/degradação: integração externa falha sem bloquear PWA/CLI.
- Pessoa-chave: substituto executa o runbook com acesso mínimo.

## Gate

- [ ] Mapa de dependências e contatos aprovado.
- [ ] Backup independente e restore ensaiados.
- [ ] RTO/RPO medidos e aprovados.
- [ ] Alertas e escalas exercitados.
- [ ] Degradação segura testada para cada integração ativa.
- [ ] Plano de saída de fornecedor registrado.
- [ ] Post-mortem e ações de exercício concluídos.

