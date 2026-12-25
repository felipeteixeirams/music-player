# Topo e linhas da playlist mais limpos (LAYOUT-3)

Status: **implementado em 2026-12-25; falta conferir no iPhone.**

Do master [Design system](../../masters/design-system.md).

## Relato

"Está com muito botão ali em cima." O usuário trouxe capturas da playlist do Spotify no iPhone como inspiração.

## Decisão (usuário, 2026-12-25)

- Topo no formato do Spotify, sem capa: foto de quem usa com ➕ para colaborar; ⋯ à esquerda; aleatório e ▶ redondo à direita.
- Em cada faixa da playlist, só o ⋯.
- O menu ⋯ leva só o que o app já faz.
- Fora: compartilhar link para fora do app (recusado) e baixar para ouvir sem internet (INV-UI-02: o player do YouTube não entrega arquivo).

## Critérios de aceite

Valem para a playlist pessoal e para a compartilhada.

- **AC1** O sistema SHALL mostrar, sob o nome, a foto do perfil (ou um ícone, sem foto) e, WHEN colaborar estiver disponível para esta pessoa e esta playlist, um botão ➕ com nome acessível "Colaborar". A informação "com Fulano" ou "Convite enviado a Fulano · aguardando" SHALL continuar visível.
- **AC2** O sistema SHALL mostrar na linha de ações só o ⋯ ("Opções da playlist") à esquerda e, à direita, o aleatório (nome acessível "Aleatório") e um ▶ redondo (nome acessível "Tocar"). Sem faixas, os dois ficam desabilitados.
- **AC3** O menu ⋯ SHALL reunir as ações que aquela playlist já oferece hoje a essa pessoa (reordenar, ordenar A–Z e por artista, renomear, colaborar, cancelar convite, remover a convidada, sair, excluir/apagar), com as mesmas permissões e confirmações. O sistema SHALL NOT criar ação nova.
- **AC4** WHILE estiver reordenando THEN o sistema SHALL mostrar o botão "Concluir" à vista, sem precisar abrir o menu.
- **AC5** Em cada faixa de uma playlist o sistema SHALL mostrar só o ⋯ como botão. O menu da faixa SHALL oferecer "Favoritar" ou "Remover dos favoritos" e "Remover da playlist", além do que já tem. O desfazer da remoção continua como hoje.
- **AC6** Listas que não são playlist SHALL NOT mudar.

## Como ficou

- `LibraryScreen.tsx`: `PlaylistHeader` é o topo das duas playlists e `OptionsSheet` o menu "⋯", com `--safe-bottom` e rolagem quando não couber. Entradas, na ordem: Reordenar (2 faixas ou mais), Ordenar por título e por artista (só na pessoal, 2 faixas ou mais), Renomear playlist, Colaborar, Cancelar convite, Remover a convidada, Sair, Apagar (pessoal) ou Excluir (compartilhada). "Reordenar" some do menu enquanto "Concluir" está à vista.
- `TrackList.tsx` com `onRemove` (só as playlists passam) mostra só o "⋯"; `TrackActionsSheet.tsx` então acrescenta "Favoritar" ou "Remover dos favoritos" e "Remover da playlist".
- Testes: `LAYOUT-3 AC1` a `AC5` em `tests/e2e/shared-playlists.spec.ts`, `AC6` em `tests/e2e/app.spec.ts`.
