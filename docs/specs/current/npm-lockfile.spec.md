# `npm ci` com o npm 11 e 12 (NPM-1)

Status: **decidido em 2026-12-27, não implementado.**

Do master [Contas e dados](../../masters/accounts-and-data.md) (configuração e publicação).

Segundo o orquestrador, `npm ci` falha com npm 11.21.3 e 12.2.3 (`package-lock.json` desatualizado) e passa com o npm 10. Não conferido na sessão de decisões.

- **AC1** `npm ci` SHALL passar com npm 10, 11 e 12, sem `--force` nem `--legacy-peer-deps`.
- **AC2** O lock regenerado SHALL NOT mudar versões de dependências diretas; `npm run build`, `npm run lint` e `npm test` SHALL seguir passando.
- **AC3** IF for possível sem quebrar o AC1 THEN as versões do `allowScripts` SHALL ficar fixadas.
