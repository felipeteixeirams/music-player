# Uma abertura só no app de TV (TV-4)

Status: **decidido em 2026-12-30, não implementado.**

Do master [Design system](../../masters/design-system.md). Continua a [abertura do app de TV](tv-splash.spec.md).

Hoje a abertura nativa sai no primeiro desenho do HTML e em seguida aparece a do site.

- **AC1** WHEN o app de TV abrir THEN o sistema SHALL mostrar a abertura nativa até o app estar pintado (inclusive a tela de login), sem uma segunda abertura visível.
- **AC2** IF o app não ficar pintado em 30 s (inclusive JavaScript que não chega) THEN o sistema SHALL mostrar a tela de erro com tentar de novo.
- **AC3** No navegador e no celular nada SHALL mudar.
