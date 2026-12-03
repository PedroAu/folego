# Scan delimitado do build final SW/UI

20/10/2026. Reexecução do mesmo detector reproduzível, após `npm run build` final PASS.
Histórico anterior em `../saas01-dependency-audit/` preservado.

- 121 arquivos texto de fontes; dois candidatos confirmados como fixtures de teste.
- 16 textos do cliente, 84 do servidor e seis do browser artifact: zero matches.
- Dois binários por conjunto cliente/browser foram excluídos; não foram examinados como texto.
- Nove positivos e um negativo sintéticos exercitam o detector, conforme run.sanitized.log.
- Nenhuma credencial confirmada no escopo. Não é scanner completo, análise de histórico ou prova de ausência de segredos ofuscados.
- package.json/lock continuam com os mesmos hashes da auditoria: os três advisories raiz continuam pendentes; não houve remediação nem nova consulta npm audit neste scan.
- Inventários/hashes fixam fontes e artefatos exatos. A triagem conserva as duas ocorrências na saída; não houve supressão de padrão ou impressão de valores.
