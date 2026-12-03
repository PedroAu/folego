# Linux arm64 Braces staging — tentativa preservada

Data: 02/12/2026. Escopo: clone privado das dependências Linux arm64 preparadas para Q1 e aplicação do patch versionado `folego-braces-depth-v2`. Nenhum build, lint, typecheck, teste de produto ou deploy foi executado neste recorte. A cópia P0 R7 e o `linux-deps-prep/input/node_modules` original não foram alterados.

## Execução única

`stage_linux_braces.py` (SHA-256 `3a547ca974f9c95beabc9a7b16d1ec6a4a267cb00b53f60e08f5818deae9b2f8`) foi executado uma vez. O clone privado `work/node_modules` coincidiu com o original antes do patch: 46.789 arquivos, 32 symlinks, 825.580.375 bytes lógicos e digest de árvore `5370a5e06945a9288570ac77f38d2122cca0368af7104292ae541a8f986fbba5`. O original conservou esse digest após o clone. O comando offline `node scripts/braces-patch.mjs apply` no contêiner `node:22.23.5-bookworm-slim` fixado pelo image ID `sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb` terminou com exit 0 e informou Braces 3.0.3 `patched`.

A etapa seguinte `node scripts/braces-patch.mjs verify` terminou com exit 1. Ela usa `withPatchLock()` e tenta criar `.braces-depth-v2.lock`, enquanto o clone estava montado somente para leitura. A tentativa foi interrompida e preservada como **`EXPLICIT_NO_GO`** em `stage-result.json` (SHA-256 `958ab0d8451819ebb5b2165de6ba7d279410cec2424a543c1928d9d410778020`). Nenhum patch ou tentativa de staging foi repetido. O erro é de desenho da verificação de leitura, sem evidência de falha da aplicação do patch.

## Reconciliação somente leitura

`reconcile_readonly.py` (SHA-256 `b443fa5414b7520760fabbf30413e0418b816e72392f6e2d3becd6748883687c`) executou uma verificação nova, somente leitura, sem aplicar patch nem limpar o estado anterior. `readonly-reconciliation.json` (SHA-256 `ff74df8ce0cb622db3e266c8b2a786601404f5704d245303e426735778fd8836`) registra:

- Original após a tentativa ainda com digest `5370a5e06945a9288570ac77f38d2122cca0368af7104292ae541a8f986fbba5`.
- Clone após o patch com 46.790 arquivos, 32 symlinks e digest `efe916a493007dfb4f51fa9798513b6daf6ad416165f46f7fdf591d9af20c938`.
- Todos os caminhos fora de `node_modules/braces` idênticos ao original: 46.779 arquivos, 32 symlinks e digest `70bc9d28511518be3533dcd5744ad438faee42d761fb539ed62000c4320ebe44` em ambas as árvores.
- Os 11 arquivos de Braces no clone têm exatamente os hashes `patchedSha256` do manifest versionado. O `verifyUnlocked()` exportado e a carga/expansão simples de Braces 3.0.3 passaram com exit 0 em contêiner `--network none`, root e montagem somente leitura, capacidades removidas, usuário sem privilégio e HOME/TMP privados.

Essa reconciliação caracteriza o clone como **candidato de dependências corrigidas**, mas não muda o NO-GO da primeira tentativa nem estabelece P1/P2, G0 ou build PASS. O plano operacional P1 precisa de uma nova identidade prospectiva, trocar a verificação que requer lock por `verifyUnlocked()` em montagem de leitura e obter QA dos bytes, mounts, write-set, orçamento, limpeza e vínculo com a release antes de executar o build.
