# `npm ci` com o npm 11 e 12 (NPM-1)

Status: **implementado em 2026-12-27.** Prioridade baixa; o CI só exercita o npm 10 (Node 22).

Do master [Contas e dados](../../masters/accounts-and-data.md) (configuração e publicação).

Segundo o orquestrador, `npm ci` falha com npm 11.21.3 e 12.2.3 (`package-lock.json` desatualizado) e passa com o npm 10. Não conferido na sessão de decisões.

- **AC1** `npm ci` SHALL passar com npm 10, 11 e 12, sem `--force` nem `--legacy-peer-deps`.
- **AC2** O lock regenerado SHALL NOT mudar versões de dependências diretas; `npm run build`, `npm run lint` e `npm test` SHALL seguir passando.
- **AC3** IF for possível sem quebrar o AC1 THEN as versões do `allowScripts` SHALL ficar fixadas.

## Como ficou

O lock estava atrás do `package.json` (versão do projeto `0.0.0`, `express` ainda em `dependencies`) e sem as entradas dos binários opcionais de outras plataformas, que o npm 11 e o 12 exigem. Foi atualizado com `npm install --package-lock-only` no npm 11.21.3: nenhum pacote já presente mudou de versão nem saiu; só o número do próprio projeto passou a `1.5.0`, entraram as entradas opcionais que faltavam e os pacotes do `express` passaram a `dev`.

**AC3:** o `allowScripts` fixa `esbuild@0.27.0 || 0.28.2` e `protobufjs@7.6.6`. O npm só casa uma entrada com versão quando o lock tem `resolved`, então `resolved` e `integrity` desses três pacotes foram copiados do registro npm. Ao atualizar um deles, atualize o `allowScripts` (conferir com `npm install-scripts ls`). Isto substitui o "só pelo nome" de [Scripts de instalação autorizados](install-scripts.spec.md).

Conferido em cópias do projeto com npm 10.9.9, 11.21.3 e 12.2.3: `npm ci` passa sem `--force` nem `--legacy-peer-deps` e não altera o lock; no 11 e no 12, `npm install-scripts ls` não aponta script sem revisão.

Fora: grande parte das entradas antigas do lock continua sem `resolved` e sem `integrity` (o npm não os preenche sozinho).
