# Scripts de instalação autorizados (BUILD-1)

Status: **decidido em 2026-12-27, não implementado.** Prioridade baixa.

Do master [Contas e dados](../../masters/accounts-and-data.md) (configuração e publicação).

O build na Vercel avisa que `esbuild` 0.28.2, `esbuild` 0.27.0 (dev, via `@vercel/node`) e `protobufjs` 7.6.6 têm script de instalação não coberto por `allowScripts`. O deploy conclui. Hipótese: um npm futuro deixa de rodar script não aprovado.

- **AC1** O `package.json` SHALL registrar `allowScripts` para esses pacotes, e o aviso SHALL sair de `npm ci`.
- **AC2** `npm ci`, `npm run build`, `npm run lint` e `npm test` SHALL seguir passando, sem `--force`.

Fora: o aviso `Unknown env config "cache-dir"`, que não vem do repositório (hipótese: variável no painel da Vercel).
