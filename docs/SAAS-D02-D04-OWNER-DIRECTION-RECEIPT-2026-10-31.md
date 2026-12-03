# Fôlego — recibo de direção D-02/D-03/D-04

Data: **31/10/2026**, America/Sao_Paulo.  
Aprovador: **Pedro**, owner do produto e desenvolvedor.  
Origem: resposta direta **“autorizo”** após a interpretação explícita do
escopo recomendado da versão exata do pacote
`outputs/financas-pessoais/qa/SAAS-D02-D04-OWNER-DIRECTION-PACKET-2026-10-31.md`,
SHA-256
`0f844828c89fc59ec6ef497fbfc55438dffe8a24905448612e71967f568f3e0c`.

## Direções aprovadas

- `D02-E:1`: planejar a primeira beta operacional para pessoas com 18 anos ou
  mais, mantendo 16/17 no roadmap e sem ativá-los antes do parecer e da
  política versionada de Jurídico/Privacidade.
- `D03-P:1`: priorizar a ficha documental do Auth0 em paralelo ao refinamento
  das políticas. Auth0 continua candidato de avaliação, não fornecedor
  selecionado.
- `D04-M:1`: favorecer passkey na avaliação, condicionada a alternativa
  recuperável aprovada e à demonstração de garantia, freshness, cobertura,
  acessibilidade e ausência de downgrade.

## Alcance da autorização

Esta autorização permite somente pesquisa pública já delimitada e preparação
documental local das três frentes. Ela não fecha D-02, D-03 ou D-04, não altera
o aceite formal de `0/12` da SAAS-02 e não libera implementação.

Continuam **não autorizados**: conta ou tenant de fornecedor, credencial,
sandbox, contato externo, contratação, instalação de SDK, spike, ensaio de
provider, convite real, cadastro, uso de dado pessoal, publicação e abertura
da beta. Valores de TTL, sessões, tentativas, retenção, planos e custos não
podem ser inferidos.

## Gates preservados

- D-02: Jurídico/Privacidade ainda devem avaliar o recorte 18+, aferição etária,
  risco de acesso adolescente e a futura jornada 16/17.
- D-03: Architect, Security, Privacy, Jurídico e Product ainda devem revisar a
  ficha eliminatória; seleção nominal, conta e ensaio têm autorizações próprias.
- D-04: Security, Architect, UX, Support e Privacy ainda devem aprovar método,
  garantia, recovery, fallback, perda total, parâmetros e operação.
- SAAS-01 continua dependência obrigatória; SAAS-02 permanece
  **Draft / NO-GO** e a beta externa permanece **NO-GO**.

Correção posterior do owner deve ser registrada e versionada; silêncio não
amplia este aceite.
