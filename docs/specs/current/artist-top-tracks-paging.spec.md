# Paginação das mais tocadas do artista (ARTISTA-1)

Status: **decidido em 2026-12-25, implementado em 2026-12-27** (INV-CAT-08; testes em `tests/e2e/app.spec.ts`; ainda sem teste no iPhone).

Do master [Integrações de música](../../masters/music-integrations.md).

## Relato

A página do artista mostra 20 músicas de uma vez. O usuário quer paginar "assim como o Spotify faz" (captura com 6 itens e "Mostrar mais").

`/api/search?artist=&index=` já entrega em páginas de 20 (`top.nextIndex`); não muda o contrato. O ganho esperado é uma tela mais curta; o efeito na velocidade não foi medido e deve ser pequeno.

## Decisão (usuário, 2026-12-25)

Começar com 5 e "Mostrar mais" de 10 em 10. Tocar e Aleatório seguem com as 20 de hoje. Recusados: parar em 20; carregar ao rolar.

## Critérios de aceite

- **AC1** WHEN a página do artista abrir THEN o sistema SHALL mostrar no máximo 5 músicas mais tocadas, buscando a primeira página de 20 como hoje.
- **AC2** WHILE houver músicas não mostradas (já buscadas ou na próxima página) THEN o sistema SHALL mostrar o botão "Mostrar mais" abaixo da lista; cada toque SHALL mostrar até 10 a mais, buscando a página seguinte só quando as já buscadas não bastarem.
- **AC3** WHEN não houver mais músicas THEN o sistema SHALL NOT mostrar o botão. Músicas repetidas entre páginas SHALL aparecer uma vez.
- **AC4** IF a busca da página seguinte falhar THEN o sistema SHALL manter a lista, avisar e permitir tentar de novo.
- **AC5** Tocar e Aleatório SHALL usar as 20 da primeira página, mesmo com 5 na tela.
- **AC6** WHEN a pessoa tocar numa música THEN a fila SHALL seguir a lista buscada até ali, começando nela.
- **AC7** O sistema SHALL NOT mudar álbuns, artistas semelhantes nem a rádio do artista.
