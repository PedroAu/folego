# Scan delimitado após remediação e build hospedado

20/10/2026. Executado após build2 isolado com VITE_HOSTED_BUILD=1 e promoção dos artefatos equivalentes.

- 130 textos de fontes; dois candidatos existentes em fixtures de testes (bank.test.ts e saas-sw-build.test.ts), sem credencial confirmada. Ocorrências mantidas.
- Cliente16 textos, servidor84 e browser artifact6: zero matches. Dois binários excluídos no cliente/browser.
- Nove positivos e um negativo sintéticos verificam o detector.
- Scan limitado a padrões; não analisa histórico, dependências instaladas ou segredos ofuscados. Não equivale a auditoria completa de segurança.
- Inventários/hashes fixam o escopo. Primeira captura antes da correção de destinoPNG preservada em before-screenshot-path-fix/.
- Audit é independente deste scan: seis pacotes high da cadeia braces permanecem OPEN.
