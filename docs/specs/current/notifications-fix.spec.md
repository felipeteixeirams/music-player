# Conserto da caixa de avisos (AVISOS-1)

Status: **consertado em 2026-12-24** (os dois arquivos voltaram à versão anterior a `e17c32b`; não testado com o Supabase real nem no iPhone).

Do master [Contas e dados](../../masters/accounts-and-data.md). É um defeito, não uma regra nova: o comportamento esperado são os invariantes INV-NOT-01 a 03 do master.

## O defeito

O commit `e17c32b` trocou o cliente dos avisos. Desde então `src/utils/notificationsRemote.ts` lê e marca a tabela `notifications`, que não existe (a tabela é `user_notifications`), engole os erros e devolve lista vazia; `src/utils/notifications.ts` espera `title` e `body` soltos, mas o servidor grava os dois em `payload`. A caixa aparece sempre vazia, e os convites da playlist colaborativa dependem dela.

A versão anterior a `e17c32b` desses dois arquivos é o ponto de partida do conserto.

O mesmo commit reescreveu a migração `0007`, que passou a revogar as permissões só de `anon`. A `0008` já revoga e concede de novo para `authenticated`; não editar a `0007` nem a `0008`, já aplicadas.

## Critérios de aceite

- **AC1** O sistema SHALL ler os avisos de `user_notifications` com o token da própria pessoa, do mais novo ao mais antigo, no máximo 50.
- **AC2** O sistema SHALL mostrar o título e o texto de `payload`; IF faltar o título THEN SHALL mostrar "Aviso".
- **AC3** WHEN a caixa for aberta THEN o sistema SHALL marcar como lidos, só em `read_at`, os avisos pendentes.
- **AC4** IF a tabela faltar ou o banco recusar THEN o sistema SHALL dizer que a caixa está indisponível e o resto do app SHALL seguir.
- **AC5** `tests/notifications.test.ts`, `tests/e2e/notifications.spec.ts` e o `tsc` SHALL passar, sem afrouxar os testes.
- **AC6** As duas exceções `main-avisos-teste` e `main-avisos-lint` SHALL sair de `.esteira/falhas-conhecidas.json`.

Fora deste cartão: a falha de ponta a ponta em `tests/e2e/playlist-suggestions.spec.ts`.
