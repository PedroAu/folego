# Scan delimitado do checkpoint H1/H2/H3

Executado sobre o build hospedado isolado do transporte corrigido. Mesmo método e nove controles positivos/um negativo sintéticos do checkpoint anterior, todos PASS.

- Fonte: 135 textos e dois binários excluídos. Três candidatos mantidos: fixtures `tests/bank.test.ts`, `tests/personal-bank-redirect.test.ts` e `tests/saas-sw-build.test.ts`. O novo candidato é um token fictício do teste de redirect, sem credencial real confirmada.
- Cliente:16 textos; servidor:84; browser artifact:6. Zero matches; dois binários excluídos em cliente/browser.
- Inventários e hashes fixam o escopo. Padrões não cobrem histórico, dependências instaladas ou segredos ofuscados; não constituem auditoria integral.
- Audit continua separado: seis nós high de braces permanecem abertos, com lockfile inalterado.
