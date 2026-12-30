# Abertura do app de TV (TV-2)

Status: **decidido em 2026-12-30, não implementado.**

Do master [Design system](../../masters/design-system.md). Continua o [app de teste](android-tv-shell.spec.md).

## Decisão (usuário, 2026-12-30)

Logo com animação leve ao abrir. Ícone: manter as barrinhas atuais (recusada a nota musical vermelha). A animação usa as barrinhas e o nome.

## Critérios de aceite

- **AC1** WHEN o app de TV abrir THEN o sistema SHALL mostrar as barrinhas e o nome "AuraStream" surgindo suavemente sobre fundo escuro, sem tela branca, até o site estar visível.
- **AC2** A animação SHALL ser leve (sem vídeo nem biblioteca nova) e SHALL NOT atrasar o carregamento.
- **AC3** IF o site não carregar THEN o sistema SHALL NOT ficar preso na abertura: mostra que não conseguiu carregar e permite tentar de novo com o OK.
