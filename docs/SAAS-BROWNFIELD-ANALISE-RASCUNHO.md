# Evolução SaaS — análise brownfield

Estado: **rascunho de análise**, seção inicial refinada com o proprietário em 01/12/2026. Não é aceite de QA nem autorização de publicação, migração ou contratação. Esta análise complementa os documentos existentes; não substitui suas decisões e evidências.

## Objetivo e fontes

Analisar como a evolução de uma aplicação privada de finanças pessoais para um SaaS B2C se integra à arquitetura existente, preservando o piloto. A referência de produto é [PRD-SAAS.md](./PRD-SAAS.md); a direção arquitetural existente está em [SAAS-ARCHITECTURE.md](./SAAS-ARCHITECTURE.md). A fundação e seus critérios estão na [SAAS-01](../../../docs/stories/SAAS-01.story.md); as decisões pendentes, em [OPEN-DECISIONS-REGISTER.md](./OPEN-DECISIONS-REGISTER.md).

O PRD estabelece beta manual por convite, com contas individuais. Open Finance comercial, cobrança e WhatsApp são fases posteriores. A análise não acrescenta requisitos de produto nem presume autorização para executá-las.

## Estado observado

- O projeto contém uma PWA e um núcleo financeiro em TypeScript, com API, persistência D1, histórico, controle de concorrência e tratamento de pendências locais. O README descreve o piloto privado e seus limites de operação.
- A arquitetura SaaS propõe um monólito modular com conta interna, identidade por adaptador e contratos entre módulos. Existem documentos específicos para identidade, privacidade, banco e cobrança; novas decisões devem ser rastreadas e reconciliadas com eles.
- Em `server/saas/identity.ts`, a identidade verificada por `(provider, subject)` é usada para resolver a conta interna. Em `server/saas/api.ts`, a conta resolvida no servidor acompanha a operação financeira. Consultas examinadas em `server/saas/finance.ts` usam `account_id` para dados atuais, histórico e recibos; `expectedAccountId` é precondição de consistência, não seletor de propriedade.
- As flags SaaS em `server/saas/flags.ts` têm padrão desligado e combinações inválidas são recusadas. A existência desses padrões não comprova a configuração atual de qualquer ambiente hospedado.
- O adaptador Sites em `app/api/v1/service.ts` fornece `allowProvision: true` ao contexto da API. Isso, isoladamente, não comprova uma política de convites; os controles próprios da beta precisam ser definidos e validados na fase de identidade.
- O código e os testes locais demonstram implementação e cobertura de cenários específicos, não aceite integral. A SAAS-01 permanece `In Progress / NEEDS_WORK`; o acompanhamento registra AC11/T10 abertos. O estado hospedado não foi verificado nesta análise.

## Limites e pontos de validação

1. **Isolamento entre contas:** concluir a matriz de testes A/B para leitura, escrita, histórico, restauração, identificadores forjados, troca de sessão, caches e pendências offline; distinguir evidência local da evidência do ambiente autorizado.
2. **Compatibilidade e migração:** manter o legado e a origem preservados; corte, equivalência e rollback exigem os critérios e a story próprios documentados. Não associar dados por email.
3. **Identidade para beta:** validar convites, provedor, sessão, revogação, recovery e autenticação adicional conforme as decisões da SAAS-02 e os gates aplicáveis.
4. **Dados e operação:** D1 é a base atual; a decisão para escala continua aberta, dependente de benchmark, custo, migração e recuperação. Backup independente, restauração, capacidade, alertas e suporte precisam de evidências apropriadas.
5. **Privacidade e lançamento:** retenção, descarte, direitos do titular, textos e operação requerem aprovações e exercícios aplicáveis. O [checklist de beta](./BETA-LAUNCH-CHECKLIST.md) mantém `NO-GO` até fechar os itens bloqueantes.

## Limite desta revisão

Foram consultados o PRD, a arquitetura existente, a story, o acompanhamento, o checklist e trechos dos módulos de identidade, API e finanças. Não houve auditoria exaustiva de todos os caminhos, execução de testes, verificação da configuração hospedada ou alteração operacional. Achados de documentos anteriores são históricos e não substituem evidência atual do ambiente.

## Escopo e estratégia de integração

Sequência apresentada e validada pelo proprietário nesta conversa em 01/12/2026:

1. Concluir e validar a fundação de contas da SAAS-01, mantendo a compatibilidade com o piloto e respeitando os gates existentes.
2. Preparar identidade, sessões e convites na SAAS-02, usando a conta interna como vínculo com o domínio financeiro.
3. Fechar os controles de privacidade, recuperação e operação necessários à beta manual.
4. Tratar banco comercial, cobrança e WhatsApp em fases próprias, conforme as decisões e gates existentes; sua prioridade relativa permanece aberta no PRD.

Esta validação confirma a leitura da sequência; não concede aceite técnico da story nem autoriza ações externas. Contratos detalhados, banco e infraestrutura seguem sujeitos às decisões e revisões aplicáveis.
