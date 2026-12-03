# T15 — braces: investigação isolada, sem candidata promovível

Verificado em 2026-10-20, aproximadamente 15:58 UTC. **Recomendação técnica: T15 permanece OPEN. Não existe correção publicada confirmada para instalar.** Nenhuma alteração foi feita no pacote ativo, lock, node_modules ou outputs de build. A candidata não foi instalada e os gates completos não foram repetidos, pois não houve mudança de dependência/código.

O [advisory oficial GHSA-vfj7-8cjw-p6xm](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm) classifica versões até 3.0.3 como vulneráveis e não informa versão corrigida. O [registro oficial de braces](https://registry.npmjs.org/braces) ainda publica 3.0.3 como latest; nenhuma versão publicada supera 3.0.3. A [issue upstream #70](https://github.com/micromatch/braces/issues/70) permanece aberta. Snapshots integrais: `github-advisory.stdout`, `registry-braces.stdout`, `upstream-issue-70.stdout`.

## Cadeia efetiva e auditoria

`vinext@1.1.0 → vite-plugin-commonjs@0.10.4 → vite-plugin-dynamic-import@1.6.0 → fast-glob@3.3.3 → micromatch@4.0.8 → braces@3.0.3`.

`attempt-2-npm-ls-affected.stdout` registra a árvore instalada, exit0. `affected-lock-entries.json` registra versões, integridades, dependências e classificação do lock. Toda essa cadeia está classificada como desenvolvimento.

Auditorias novas foram feitas numa cópia **apenas de package.json/package-lock.json**, em `.tmp/folego-braces-candidate/`, sem instalação e sem scripts:

| Consulta | Resultado | Evidência |
|---|---|---|
| `npm audit --package-lock-only --json --ignore-scripts` | exit1; 6 high, 0 moderate, 0 critical | `attempt-2-npm-audit-all.stdout` |
| Mesmo comando com `--omit=dev` | exit0; 0 vulnerabilidades reportadas | `attempt-2-npm-audit-prod.stdout` |

O segundo resultado delimita a classificação npm; não substitui o audit completo nem fecha T15. O primeiro audit atribui os seis registros à mesma raiz braces. A sugestão automática de `vinext@0.0.15` remove a cadeia por downgrade amplo; não é patch de braces nem prova de compatibilidade e não foi aplicada.

O [Vinext latest 1.2.1](https://registry.npmjs.org/vinext/latest) ainda depende de `vite-plugin-commonjs:^0.10.4`. As versões latest dos outros quatro intermediários continuam iguais às instaladas, com os mesmos vínculos até braces3.0.3. Portanto subir apenas Vinext não apresenta correção desta cadeia. Consultas integrais e resumos `registry-*-summary.json` preservados.

## Alcance observado

`installed-code-path.stdout` e `inspected-dependency-source-sha256.json` sustentam este caminho estático:

1. `vinext/dist/config/next-config.js:456` configura o plugin CommonJS durante carregamento/compilação de configuração.
2. `vite-plugin-commonjs/dist/index.mjs:274` transforma `require()` dinâmico extraído do código e chama `globFiles`.
3. `vite-plugin-dynamic-import/dist/index.mjs:512` usa `fastGlob.sync` com padrões derivados da expressão de import e caminho do módulo.
4. `fast-glob/out/utils/pattern.js:137` chama `micromatch.braces` com `expand:true`; `micromatch/index.js:456` delega a braces.

É um caminho de ferramentas de desenvolvimento/compilação que processa fontes/configuração/imports. Não foi encontrado import direto dessa cadeia no produto (`src`, `server`, `app`, `db`, `build`, `scripts`), nem marcadores da cadeia nos JS/JSON e shell dos artefatos atuais (`dist`, `.browser-dist`, `public/assets`, `app/shell.ts`). Os arquivos de busca vazios com exit1 representam ausência de correspondência, não erro do comando. `dist/server/vinext-externals.json` também contém `[]` no artefato examinado.

**Inferência limitada:** esta inspeção não encontrou caminho de entrada HTTP/dados financeiros até braces no runtime compilado. Busca textual não demonstra ausência absoluta após minificação; não foi feito rastreamento dinâmico de todos os ramos. A presença instalada continua relevante para ferramentas que processem código/configuração não confiável, incluindo ambientes de desenvolvimento expostos. Não há prova de exploração remota do endpoint da aplicação, e nenhum ataque contra endpoint foi executado.

Prova sintética adicional, em subprocessos Node v25.8.1 com memória128MiB e timeout8s: entrada de 9.999 caracteres/profundidade4.999 lançou `RangeError: Maximum call stack size exceeded` em `braces.compile` e `braces.expand`. Ambos os erros foram capturados; nenhum servidor ou processo da aplicação foi encerrado. Profundidade4.500 passou nessa máquina; profundidade8.192 excedeu o limite de caracteres e foi rejeitada por `SyntaxError`, portanto essa primeira tentativa não era prova do advisory. Resultados preservados em `attempt-2-library-*.stdout` e `bounded-library-depth-*.stdout`. O limite de caracteres e `rangeLimit` existente não equivale a limite de profundidade.

## Opções e recomendação

| Opção | Avaliação / condição para próximo trabalho |
|---|---|
| Pin de versão corrigida oficial | Preferida quando existir. Verificar advisory, publicação e cadeia; montar candidata isolada e passar gates antes de propor promoção. Hoje indisponível. |
| Patch/fork mínimo com limite de profundidade no parser | Possível investigação futura, com decisão de arquitetura e proveniência do patch. Exige casos de compatibilidade e negação de serviço, lock reproduzível e validação do compilador. Não implementar unilateralmente: muda a semântica de uma dependência e não equivale a corrigir o advisory no npm. |
| Substituir o plugin CommonJS/dynamic-import ou glob engine | Pode remover a cadeia, mas exige arquitetura e comparação de resolução/compilação de imports, configuração Next e build/runtime. Não é override intercambiável comprovado. |
| Atualizar apenas Vinext para1.2.1 | Mantém o mesmo vínculo vulnerável segundo os manifests publicados; não justifica candidata nem gates completos para esta remediação. |
| Downgrade para Vinext0.0.15 / `audit fix --force` | Mudança ampla incompatível sem base de compatibilidade; não aplicada. |
| Operar somente no escopo local controlado já autorizado, com risco documentado | Pode limitar exposição de ferramentas ao código/configuração confiável. Não corrige a biblioteca, não zera o audit, não autoriza produção e não fecha T15. Aceitação de risco/release pertence aos responsáveis. |

Sem suppressões, overrides fictícios, instalação de pacote, provider calls, gasto, deploy, commit ou publicação. Uma futura candidata deverá reutilizar o procedimento de build portable sanitizado, sem `.env*`/`.wrangler` e com `VITE_HOSTED_BUILD=1` explícito. Nenhum build foi necessário nem executado nesta investigação.

## Preservação e falhas

192 fontes/configs/manifest/lock/outputs inventariados permaneceram iguais por SHA-256 entre início, fim da coleta e verificação final; veja `active-before-sha256.json`, `active-after-sha256.json`, `active-integrity.json`, `final-active-integrity.json`. O inventário não inclui dados pessoais, `.env*`, estado `.wrangler` ou todos os node_modules. Os módulos inspecionados têm hashes próprios registrados após a coleta.

`failed-attempts.json` documenta a consulta inicial Python com problema no certificado local e a tentativa npm com conflito de dois caminhos `/dev/null`. Foram corrigidas usando curl com validação TLS padrão e configurações npm isoladas com caminhos distintos. As saídas anteriores foram preservadas; nenhuma foi reclassificada como PASS. `command-results.json` e `command-results-attempt-2.json` contêm comandos, horários e exits. `collect.py` agora cria um subdiretório `recheck-*` a cada execução para preservar esta evidência; ele faz consultas e provas da biblioteca, não instala nem compila.

Esta recomendação é técnica de dependências; o veredito de QA e a atualização da story ficam com a coordenação. A ownership desta tarefa limitou-se a esta pasta de evidências e `.tmp/folego-braces-candidate/`.
