# Sino de avisos no Início (AVISOS-2)

Status: **implementado em 2026-12-25** (testes em `tests/e2e/notifications.spec.ts`); falta conferir no iPhone.

Do master [Contas e dados](../../masters/accounts-and-data.md). Muda como o aviso aparece; a leitura e a marcação (INV-NOT-01 a 03) não mudam, salvo o trecho de INV-NOT-01 que cita o aviso no Início.

## Relato

iPhone, app instalado, 2026-12-24: a faixa "Você tem 1 aviso novo" abaixo do título do Início empurra todo o conteúdo para baixo ("achei ridículo"; "poderia ser um sino para centralizar notificações").

## Decisão (usuário, 2026-12-25)

Sino no topo do Início, ao lado da engrenagem, só quando houver aviso novo (ajuste do usuário no mesmo dia; a primeira versão o mostrava sempre). Alternativas recusadas: contador na engrenagem com Avisos dentro de Ajustes; bolinha na aba Biblioteca.

Referências pesquisadas: YouTube Music e Deezer usam um sino para os avisos ([9to5Google](https://9to5google.com/2024/04/09/youtube-music-notifications-bell/), [suporte da Deezer](https://support.deezer.com/hc/en-gb/articles/360020057438-Deezer-Notification-Center-And-Artists-New-Releases)); a Apple recomenda sinal discreto, como um contador, com o app aberto ([HIG](https://developer.apple.com/design/human-interface-guidelines/notifications)).

## Critérios de aceite

- **AC1** O sistema SHALL NOT mostrar a faixa de aviso no conteúdo do Início, haja ou não avisos novos.
- **AC2** WHEN houver avisos não lidos THEN o sistema SHALL mostrar na primeira tela do Início, na linha do título e à esquerda da engrenagem, um botão de sino do mesmo tamanho e estilo dela, inclusive na tela larga (onde a engrenagem não aparece).
- **AC3** O sistema SHALL mostrar o número de não lidos sobre o sino ("9+" acima de 9) e o nome acessível do botão SHALL dizê-lo ("Avisos, 2 novos"; "Avisos, 1 novo").
- **AC4** IF não houver não lidos, ou a caixa estiver carregando ou indisponível, THEN o sistema SHALL NOT mostrar o sino. Os avisos já lidos seguem na linha Avisos da Biblioteca.
- **AC5** WHEN o sino for tocado THEN o sistema SHALL abrir a tela Avisos.
- **AC6** WHEN a tela Avisos tiver sido aberta pelo sino THEN o botão de voltar SHALL dizer "Início" e levar ao Início. Aberta pela linha Avisos da Biblioteca, SHALL seguir dizendo "Biblioteca".
- **AC7** O sistema SHALL manter a linha Avisos da Biblioteca e a contagem dela.

## Fora deste cartão

Sino nas outras abas, novos tipos de aviso e notificação do sistema (push).
