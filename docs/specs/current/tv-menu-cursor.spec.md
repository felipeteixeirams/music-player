# Cursor do controle no menu e nas músicas (TV-6)

Status: **decidido em 2026-12-30, não implementado.**

Do master [Design system](../../masters/design-system.md). Continua o [controle remoto na TV](tv-remote-navigation.spec.md).

## Relato

Na TV, o "Início" preenchido parece ser o cursor, mas o cursor estava numa música, sem borda visível: a seta para baixo rolava o conteúdo. Indo para a esquerda, caiu em "Ajustes".

## Decisão (usuário, 2026-12-30)

No menu lateral o cursor é o preenchimento; nas músicas, a borda. A tela só troca com OK (recusado: trocar ao passar a seta).

## Critérios de aceite

Valem onde há menu lateral e o uso é por controle remoto ou teclado. No toque e no mouse nada muda.

- **AC1** WHEN o app abrir THEN o cursor SHALL estar no "Início" do menu, visível, sem apertar nada antes.
- **AC2** O item do menu com o cursor SHALL ter o preenchimento de destaque; a tela atual, sem o cursor, SHALL ficar marcada só pela cor do texto.
- **AC3** Cima e baixo no menu SHALL mover o cursor de item em item (até Ajustes), sem trocar de tela e sem rolar o conteúdo. OK SHALL abrir a tela.
- **AC4** Direita SHALL levar ao conteúdo; esquerda, a partir da primeira coluna, SHALL voltar ao item da tela atual (não ao mais próximo).
- **AC5** No conteúdo o cursor SHALL ser a borda e SHALL estar sempre visível, na tela e não encoberto pelo mini player.

- **AC6** WHEN "voltar" levar ao Início (ou a outra tela) THEN o cursor SHALL acompanhar: no item do menu da tela mostrada. Visto na TV em 2026-12-30: a tela voltou ao Início e o cursor ficou em "Buscar".

Exceção esclarecida (usuário, 2026-12-30): ao voltar dos Avisos abertos pelo sino para o Início, o cursor vai para o "Início" do menu, como no AC6, e não para o sino. Recusado: manter no sino.
