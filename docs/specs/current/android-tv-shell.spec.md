# Aplicativo de teste para Android TV (TVAPP-1)

Status: **implementado em 2026-12-30 ([projeto](../../../native/android-tv/README.md)); APK a compilar no CI, publicar no release e testar na TV.**

Do master [Design system](../../masters/design-system.md).

## Relato

A TV do usuário (Semp TCL, Android/Google TV) abre o app no navegador, mas as setas movem um cursor. O site já tem navegação por setas, voltar e teclas de mídia (`src/utils/tvRemote.ts`). Hipótese: o navegador consome as setas; num WebView elas chegam à página.

## Decisão (usuário, 2026-12-30)

Teste pequeno primeiro. Recusados: versão completa já; só tentar pelo navegador.

## Critérios de aceite

- **AC1** O repositório SHALL ter um projeto Android isolado em `native/android-tv/` (WebView em tela cheia do site de produção `https://music-player-two-gold.vercel.app`), fora do `npm ci` e do `tsc` da raiz, com a exceção registrada no `AGENTS.md`.
- **AC2** Um workflow do GitHub Actions SHALL gerar o APK de teste como artefato, sem segredo no repositório, e um README SHALL dizer como baixar e instalar na TV.
- **AC3** O app SHALL aparecer na tela inicial da Android TV e não exigir tela de toque.
- **AC4** As setas, OK e voltar SHALL chegar à página; voltar na primeira tela SHALL sair do app.
- **AC5** O login SHALL persistir entre aberturas, e a reprodução SHALL ser permitida sem toque na tela.
- **AC6** O WebView SHALL NOT expor ponte nativa à página, SHALL aceitar só HTTPS e SHALL abrir apenas o domínio do app e o necessário ao player.

## Teste na TV (usuário)

Login, navegação pelas telas, tocar uma música completa, voltar. Fora deste cartão: ícone definitivo, ajustes de foco, Play Store.

## Instalação por link (usuário, 2026-12-30)

- **AC7** O APK SHALL ser baixável em um endereço curto do próprio site (`/tv.apk`), sem login no GitHub, para instalar na TV com o app Downloader; o README SHALL dar o passo a passo. O link é público (o login por convite continua exigido dentro do app) e o APK SHALL NOT conter segredo. Só vale depois de integrado na `main` e publicado.

Publicação (usuário, 2026-12-30): o workflow publica o APK num GitHub Release de teste e `/tv.apk` redireciona para ele (`vercel.json`), sem binário no repositório; substitui o `public/tv.apk`. O job de publicação usa `contents: write` só em push ou disparo manual, com nova revisão de segurança. Integração na `main` autorizada pelo usuário em 2026-12-30, quando a nova revisão de segurança passar.

Como ficou (2026-12-30, a conferir no GitHub, na Vercel e na TV): tag fixa `tv-teste`, prerelease, asset `tv.apk`. Publicam só `main` e `feat/TVAPP-1`, por `push` ou disparo manual: o branch do cartão entra para o endereço direto do release valer antes de integrar (o botão de disparo manual só existe com o workflow na `main`), e outro branch não troca, sem que se veja, o APK que a pessoa instala. O título e o texto do release dizem commit, branch e execução. Depois do merge e da exclusão do branch, `feat/TVAPP-1` pode sair da condição. A condição não é barreira contra quem tem permissão de push: essa pessoa pode editar o workflow no próprio branch.
