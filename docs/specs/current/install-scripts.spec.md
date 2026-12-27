# Scripts de instalação autorizados (BUILD-1)

Status: **implementado em 2026-12-27; falta conferir no log de um build da Vercel.** Prioridade baixa.

Do master [Contas e dados](../../masters/accounts-and-data.md) (configuração e publicação).

O build na Vercel avisa que `esbuild` 0.28.2, `esbuild` 0.27.0 (dev, via `@vercel/node`) e `protobufjs` 7.6.6 têm script de instalação não coberto por `allowScripts`. O deploy conclui. Hipótese: um npm futuro deixa de rodar script não aprovado.

- **AC1** O `package.json` SHALL registrar `allowScripts` para esses pacotes, e o aviso SHALL sair de `npm ci`.
- **AC2** `npm ci`, `npm run build`, `npm run lint` e `npm test` SHALL seguir passando, sem `--force`.

## Como ficou

`package.json` traz `allowScripts` com `esbuild` e `protobufjs` **só pelo nome**, sem versão. O `package-lock.json` não tem `resolved` nessas entradas, e sem ele o npm não consegue casar uma entrada com versão (`esbuild@0.28.2`): o aviso continua. É o que o próprio `npm install-scripts approve` grava aqui ([documentação do npm](https://docs.npmjs.com/cli/commands/npm-approve-scripts)). Consequência: uma versão futura desses dois pacotes também fica autorizada.

Um pacote novo com script de instalação volta a gerar o aviso. Para conferir, com npm 11.16 ou mais novo: `npm install-scripts ls`. No npm 12 o script não aprovado é bloqueado, não só avisado.

Conferido em cópia do projeto com npm 11.21.3 e 12.2.3: `npm install` avisava dos três pacotes antes e não avisa depois. O npm 10.9.9 não conhece o campo.

Achado, anterior a esta mudança e não corrigido: com npm 11.21.3 e 12.2.3, `npm ci` recusa o `package-lock.json` (`EUSAGE`, faltam dependências opcionais de outras plataformas). Com npm 10.9.9 ele passa.

Fora: o aviso `Unknown env config "cache-dir"`, que não vem do repositório (hipótese: variável no painel da Vercel).
