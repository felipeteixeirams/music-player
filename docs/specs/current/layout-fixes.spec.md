# Ajustes de layout (LAYOUT-1 e LAYOUT-2)

Do master [Design system](../../masters/design-system.md). Saiu de uma auditoria visual de 2026-12-24 em Chromium (iPhone 11, 375x667 e 1280x800), não no aparelho. São defeitos de tela, sem regra de negócio nova.

## LAYOUT-1: o que quebra o uso

- **AC1** WHEN a pessoa tocar em "⋯" numa faixa, com a página rolada em qualquer ponto, THEN o sistema SHALL mostrar o menu encostado na base da tela visível. Causa medida: `main.page-enter` mantém um `transform` depois da animação, e o `fixed` de dentro passa a ser relativo ao `main`. O teste SHALL conferir a posição do menu na janela, sem depender de o Playwright rolar até o botão.
- **AC2** WHEN o diálogo "Apagar playlist" abrir em 375x667 THEN os dois botões SHALL ficar visíveis e acima da barra de abas.
- **AC3** O menu do artista no player SHALL ter fundo opaco (hoje usa a classe inexistente `bg-elevated-1`).
- **AC4** A folha "Criar com IA" SHALL usar as cores do tema, legível no claro e no escuro (hoje o fundo é `#141418` fixo).

## LAYOUT-2: o que incomoda

- **AC1** WHEN o Início abrir sem feed salvo THEN "Escolhidos para você" SHALL começar no primeiro cartão.
- **AC2** Os carrosséis SHALL alinhar o primeiro cartão visível com os títulos (16 px), também depois de rolar.
- **AC3** O campo de busca SHALL mostrar um só "X".
- **AC4** WHEN a largura for menor que 420 px THEN as listas de faixas SHALL esconder a duração para sobrar espaço ao título, mantendo os três botões.
- **AC5** O cartão "Importar do Spotify" SHALL ser legível no tema claro (contraste de texto de pelo menos 4,5:1).

## Fora destes cartões

Os 15 achados de polimento da auditoria (nomes repetidos em álbum e podcast, textos cortados, estados vazios, etiqueta "PWA Ready", botões esticados em tela larga e outros).
