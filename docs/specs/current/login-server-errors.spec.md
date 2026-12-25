# Aviso do login quando o servidor está fora do ar (LOGIN-1)

Status: **decidido e implementado em 2026-12-25; a conferir no aparelho.**

Do master [Contas e dados](../../masters/accounts-and-data.md).

## Relato

iPhone, 2026-12-25 14:35 (horário do usuário, 18:35 UTC): ao pedir o código apareceu "O servidor não conseguiu enviar o e-mail agora"; pouco depois o login funcionou. Para o usuário, o aviso deveria dizer que o servidor estava indisponível.

A hora coincide com uma publicação na Vercel, mas o pedido do código vai do aparelho direto ao Supabase e a Vercel só troca a versão quando a nova está pronta. A causa não foi confirmada (os logs de autenticação do Supabase não foram consultados).

Antes deste cartão, `describeAuthError` (`src/utils/authClient.ts`) tratava todo erro 5xx como falha no envio do e-mail.

## Decisão (usuário, 2026-12-25)

Separar os dois casos. Recusadas: um texto único para os dois; deixar como está.

## Critérios de aceite

- **AC1** IF o erro do login for do servidor (status 500 ou maior) sem indicar falha no envio do e-mail THEN o sistema SHALL mostrar "O servidor está indisponível no momento. Tente de novo em um minuto.".
- **AC2** IF o erro indicar falha no envio do e-mail (`unexpected_failure`, ou mensagem com "sending") THEN o sistema SHALL manter o texto atual ("O servidor não conseguiu enviar o e-mail agora…").
- **AC3** WHEN a confirmação do código falhar por erro do servidor sem falha de envio THEN o sistema SHALL mostrar o texto do AC1.
- **AC4** O sistema SHALL manter os demais avisos (sem conexão, e-mail inválido, limite de pedidos, código incorreto) e a resposta igual para e-mail com e sem convite (INV-AUTH-04).

O aviso visível é coberto também por ponta a ponta (`tests/e2e/login.spec.ts`, com `supabaseMock.ts` se preciso; liberado pelo usuário em 2026-12-25).

O teste atual de `tests/authClient.test.ts` que espera "não conseguiu enviar" num 502 passa a esperar o texto do AC1: é a regra que mudou.
