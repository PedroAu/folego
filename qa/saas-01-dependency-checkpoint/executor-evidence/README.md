# SAAS-01 — remediação parcial local de dependências

Dois overrides exatos promovidos após QA independente: Satori 0.33.5 → fflate 0.7.5; core-utils 3.3.2 → esbuild 0.25.12. Override miniflare/sharp preservado; versões diretas não mudaram. O lock mudou somente 28 entradas de fflate/esbuild/binaries opcionais.

## Proveniência do build

**Build executado no candidato isolado, perfil portable, fontes de produção iguais ao pacote ativo e ambiente em allowlist. Não foi executado npm run build padrão no checkout ativo; nenhuma .env.hosted ou .env.bank pessoal foi lida.** Foram comparados os 127 arquivos copiados; 94 fontes/configs de produção e seus inventários coincidiram, excluindo testes e assets gerados. Somente dois testes browser alterados pela outra tarefa divergiram. Foram promovidos dist/, .browser-dist/, public/assets/ e app/shell.ts (121 arquivos gerados); o template public/sw.js foi preservado. Hashes completos em artifact-promotion-manifest.json. Artefatos anteriores estão preservados em .tmp/folego-dependency-candidate/active-artifact-backup/.

## Verificação

- Candidato: executor 8/8 e QA independente 6/6. ZIP64 malformado rejeitado com código13 em processo filho; baseline vulnerável detectado separadamente por QA com timeout/SIGKILL.
- Integração real: Satori TTF e WOFF comprimida derivada deterministicamente com zlib, SVG idêntico, sem rede; DEFLATE ESM/CJS com/sem buffer; loader antigo real; transforms com TS não apagável, sourcemaps úteis/erro de sintaxe; Drizzle generate duas vezes sem aplicar migração.
- Candidato: lint/typecheck/build PASS; npm test 351/351, 8 suites, zero skips. Primeiras falhas de preparação dos harnesses foram preservadas; lint/test foram repetidos somente depois da correção/freeze QA.
- Ativo: npm ci --ignore-scripts PASS; quatro arquivos coincidem com hashes congelados; npm ls --all sem problems e árvore idêntica ao candidato; esbuild efetivo transformou TS. Novo audit6high/0moderate, somente cadeia braces.
- import.meta.url em .cts/CJS continua undefined + warning; baseline e candidato comparados iguais. .ts/.mts e sourcemaps foram testados conforme semântica existente.

**T15 permanece OPEN: braces GHSA-vfj7-8cjw-p6xm sem patch confirmado, seis pacotes high propagados.** Nenhum audit fix force, downgrade amplo, versão fictícia, supressão de advisory, alteração de routing/modelo, commit/push/deploy ou acesso a dados pessoais.

Gates finais no pacote ativo, scan T16 do artifact promovido e regressões browser/runtime pertencem à coordenação e ainda precisam do checkpoint final. Build local isolado não comprova edge hospedado, iPhone físico ou produção.
