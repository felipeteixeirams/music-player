# Uma abertura só no app de TV (TV-4)

Status: **implementado em 2026-12-30; a compilar no CI e conferir na TV.**

Do master [Design system](../../masters/design-system.md). Continua a [abertura do app de TV](tv-splash.spec.md).

Hoje a abertura nativa sai no primeiro desenho do HTML e em seguida aparece a do site.

- **AC1** WHEN o app de TV abrir THEN o sistema SHALL mostrar a abertura nativa até o app estar pintado (inclusive a tela de login), sem uma segunda abertura visível.
- **AC2** IF o app não ficar pintado em 30 s (inclusive JavaScript que não chega) THEN o sistema SHALL mostrar a tela de erro com tentar de novo.
- **AC3** No navegador e no celular nada SHALL mudar.

## Como ficou (2026-12-30)

- `index.html` nasce com `<html data-app-paint="pending">`; `src/main.tsx` troca para `painted` quando a abertura do site saiu (`#splash`) e há algo desenhado em `#root`: o app, o login ou a tela de erro da página. A espera pela sessão (tela vazia) não conta.
- O casco não tem ponte nativa: depois do primeiro desenho (`onPageCommitVisible`) pergunta a cada 200 ms, por `evaluateJavascript` com um script constante (`LoadState.PAINT_SCRIPT`), e só tira a abertura quando a resposta deixa de ser `pending`. Os 30 s contam do início do carregamento até essa resposta.
- **APK novo com site anterior** (sem a marca): a resposta é `null` e o site aparece no primeiro desenho, como no TV-2, sem espera nem erro (e com a abertura em duplicidade até o site novo ser publicado).
- **APK anterior com site novo:** ignora a marca e se comporta como antes.
- No navegador e no celular só muda o atributo, invisível.
- Não conferido em aparelho: que o `WebView` coberto pela abertura desenha quadros (`requestAnimationFrame`, de que dependem a saída da abertura do site e a marca); se não desenhasse, o app pararia na tela de erro.
