# SAAS-01 — correção do modo do build isolado, tentativa2

**Este checkpoint substitui somente o artefato da primeira promoção. O build1/promoção1 foi insuficiente para H4: compilou o frontend local porque o executor omitiu a flag pública VITE_HOSTED_BUILD=1 do ambiente isolado.** O exit0 de build1, APIs e hash de root não demonstravam uso do cliente cloud. A falha, os logs, os artefatos e a primeira promoção foram preservados, sem reclassificar a falha como aprovação de UI.

Causa verificada: src/main.ts:7 exige import.meta.env.VITE_HOSTED_BUILD==='1'; docs/ARCHITECTURE.md:133 documenta a flag pública; scripts/build-hosted.mjs usa --mode hosted, mas esse argumento sozinho não define a flag. Nenhum arquivo .env pessoal foi aberto para descobrir o valor.

Build2: npm run build executado **apenas no candidato isolado**, perfil portable e ambiente em allowlist com **VITE_HOSTED_BUILD=1 explícito**; exit0. Nenhum build padrão foi executado no checkout ativo, nenhuma .env.hosted/.env.bank foi lida ou copiada. Templates e fontes de produto não foram alterados.

Guard estático4/4: painel 'Seu banco privado na nuvem' e texto de HTTPS privado presentes; instrução de ambiente local e chamada bancária localhost ausentes no JS gerado. Isso verifica seleção do modo no artefato; o guard de renderização no navegador deve passar antes das 31 jornadas e pertence ao executor de runtime.

Antes da segunda promoção, 93 arquivos de fontes/configs efetivamente usados coincidiram por SHA-256 entre ativo e candidato, com inventários conferidos. app/shell.ts e public/assets/ são outputs regenerados e foram excluídos da comparação dos inputs nesta rodada. Os quatro outputs autorizados foram promovidos novamente: dist/, .browser-dist/, public/assets/, app/shell.ts (121 arquivos). Template public/sw.js preservado. Hashes e configuração pública explícita em artifact-promotion-manifest-2.json.

Preservação: candidato/failed-hosted-mode-build-1/ contém o primeiro build; candidato/active-artifact-backup-2-before-hosted-mode-fix/ contém a primeira promoção antes de substituí-la; candidato/active-artifact-backup/ contém os artefatos anteriores à remediação. Os snapshots anteriores de evidências não foram sobrescritos.

Dependências/testes sem alteração: dois overrides, manifest/lock e testes continuam nos quatro hashes congelados aprovados. 351/351 testes e lint/types anteriormente aprovados continuam sendo a evidência daquele recorte; não foram repetidos porque apenas a configuração pública de compilação mudou. O build necessário foi repetido para a tentativa2. Audit segue6high/0moderate da cadeia braces; **T15 OPEN**. Scan T16 novo, guard runtime e browser das duas tentativas devem ser registrados pela coordenação, sem reutilizar o scan do artefato1.
