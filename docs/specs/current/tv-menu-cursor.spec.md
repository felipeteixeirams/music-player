# Cursor do controle no menu e nas músicas (TV-6)

Status: **implementado em 2026-12-30 (INV-TV-06 a 09, testes em `tests/e2e/tv-responsive.spec.ts`), a conferir na TV.**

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

## Como ficou

- Causa do relato: sem nada focado, o `body` contava como o item atual; a primeira seta era medida do meio da página inteira, pulava para um item lá embaixo (a tela rolava) e a esquerda achava "Ajustes", o item do menu mais próximo dali.
- O cursor só é desenhado com `<html data-cursor="keys">`: no navegador de TV desde a abertura; fora dele, depois de uma seta ou Tab. Um toque ou clique tira a marca.
- O foco sem apertar nada (AC1) é só no navegador de TV. No computador com teclado não há como saber antes: a primeira seta põe o cursor no item da tela atual.
- AC6 vale para a troca de aba pelo "voltar", inclusive a dos Avisos abertos pelo sino (pela tecla ou pelo botão "Início" da tela).
- Tela longa sem itens para focar (Avisos, partes das Estatísticas): cima e baixo rolam a página até o fim, e só depois baixo vai ao mini player. Enquanto se lê, o item com o cursor pode sair da tela; a seta contrária o traz de volta e a esquerda vai ao menu.
- O conteúdo que muda sem tecla nenhuma (o feed que chega, "Tocadas recentemente" entrando acima, o mini player): o item com o cursor é focado de novo se a fileira foi redesenhada, e trazido à tela se saiu dela.
- Vindo de fora, cima e baixo pousam no cartão ou na linha da música, não num botão pequeno dentro dele; a partir de um desses botões, seguem a coluna.

Exceção aceita (usuário, 2026-12-30): em tela longa sem itens selecionáveis, o cursor pode sair de vista durante a leitura e volta com a seta para cima (vale sobre o AC5).
