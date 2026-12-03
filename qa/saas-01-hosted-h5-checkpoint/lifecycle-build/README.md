# Build local após correção de identidade durante operação pendente

O produto passou em lint, typecheck e **383/383 testes**, com zero falhas,
cancelamentos, skips ou todos. Logs e hashes estão em `../lifecycle-gates/`.
A revisão independente aprovou o código para build e ensaios integrados;
isso não conclui H5 nem a story.

Build portable em `.tmp/folego-h5-lifecycle-build`, exit 0 em 3,036 s.
Os 95 inputs foram copiados por allowlist e conferidos antes/depois por SHA-256.
Nenhum `.env*` pessoal ou perfil local foi lido ou copiado. `HOME` e `CODEX_HOME`
foram omitidos; XDG e configurações npm foram isolados. `VITE_HOSTED_BUILD=1`
foi explícito. Package/lock coincidiram com o candidato de dependências
previamente aprovado; o build reutilizou seu node_modules, sem instalação.

Foram promovidos somente os 121 arquivos gerados em `dist/`, `.browser-dist/`,
`public/assets/` e `app/shell.ts`. Os anteriores foram preservados em
`.tmp/folego-h5-lifecycle-build/previous-artifacts`. Os inputs ativos permaneceram
iguais. `promotion.json` registra os inventários completos antes/candidato/depois.

Release H5: `b43c80cc735d67ce1bdc7a806b450d8db36b0e8fc935152eb7f9b20633e2a338`.
O literal do runner foi atualizado para esse hash calculado do inventário
server/client/drizzle. O preflight ainda deve confirmar o hash no runtime.
Os 52 testes anteriores do observador/barreiras/H0/v1 e o focal H5-08 2/2
pertencem ao release anterior `f4a39a…`; não são transferidos para este build.

O patch de braces continua em candidata separada e não está neste build.
Nenhum deploy, integração real ou migração de dados pessoais foi executado.
