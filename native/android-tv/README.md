# AuraStream para Android TV: aplicativo de teste (TVAPP-1)

Casco mínimo: uma tela (`WebView` em tela cheia) com o site de produção, `https://music-player-two-gold.vercel.app`. Serve para saber se, fora do navegador da TV, as setas do controle chegam à página. Não é uma versão para loja. Requisitos em [android-tv-shell.spec.md](../../docs/specs/current/android-tv-shell.spec.md).

Projeto isolado: não entra no `npm ci` nem no `tsc` da raiz, e o app web não o importa. Pode ser apagado inteiro (junto com `.github/workflows/android-tv.yml`, o redirecionamento `/tv.apk` do `vercel.json` e o release `tv-teste`).

## Instalar por link, direto na TV (app Downloader)

| Endereço | Quando vale |
| --- | --- |
| `https://music-player-two-gold.vercel.app/tv.apk` | só depois de o trabalho estar integrado na `main` e a Vercel publicar (redireciona para o de baixo) |
| `https://github.com/felipeteixeirams/music-player/releases/download/tv-teste/tv.apk` | depois da primeira publicação do workflow, inclusive antes de integrar na `main` |

Nenhum dos dois pede login no GitHub. O link é público; o app continua exigindo o login por convite, e o APK não contém segredo.

Os passos abaixo **não foram testados** (nem na Semp TCL, nem o Downloader com esse redirecionamento): são hipótese.

1. Na TV, abra a Play Store e instale o **Downloader** (da AFTVnews).
2. Permita instalar apps por ele: Configurações > Apps > Segurança e restrições > Fontes desconhecidas > Downloader (os nomes dos menus variam).
3. Se o AuraStream TV já estiver instalado, desinstale-o (ver [Atualizar](#atualizar)).
4. Abra o Downloader, digite o endereço da tabela e confirme. Ao terminar o download, escolha **Instalar**.
5. Depois de instalar, apague o arquivo baixado pelo próprio Downloader.

### Qual versão está no link

Na página [Releases](https://github.com/felipeteixeirams/music-player/releases/tag/tv-teste), o release **Android TV (teste)** (marcado como *pre-release*) diz no título e no texto o commit, o branch e a execução que geraram o `tv.apk`. Confira antes de instalar. A tag `tv-teste` é fixa e não se move: vale o commit escrito no texto.

Só publicam a `main` e o branch `feat/TVAPP-1` (enquanto não é integrado), por `push` que mude `native/android-tv/` ou o workflow, ou pelo botão **Run workflow**. Um `pull_request` nunca publica. Cada publicação substitui o arquivo anterior.

## Baixar o APK pelo Actions

1. No GitHub, abra o repositório, aba **Actions**, workflow **Android TV (APK de teste)**.
2. Abra uma execução verde disparada por `push` ou `workflow_dispatch` (o evento aparece na lista) em um branch **deste repositório**, e confira que o commit mostrado é o que você espera instalar. Não instale APK de execução de `pull_request`: o código pode ser de outra pessoa (um PR de fork nem publica o APK). A execução roda sozinha quando algo em `native/android-tv/` muda; o botão **Run workflow** só aparece depois que o workflow estiver na `main`.
3. Em **Artifacts**, baixe `aurastream-tv-apk` (é preciso estar logado no GitHub; o arquivo fica 30 dias). Descompacte: sai `app-debug.apk`.

## Instalar na TV

Os nomes dos menus variam com o fabricante e a versão do Android; os passos abaixo são os usuais do Android/Google TV e **não foram conferidos na Semp TCL**.

### Com um computador na mesma rede (adb)

1. Na TV: Configurações > Sistema > Sobre; aperte OK sete vezes em **Versão do SO** (ou **Build**) até aparecer "Você agora é um desenvolvedor".
2. Em Configurações > Sistema > Opções do desenvolvedor, ligue **Depuração USB** (em algumas TVs, **Depuração de rede** ou **Depuração sem fio**). Anote o IP da TV em Configurações > Rede.
3. No computador, com o [Platform Tools](https://developer.android.com/tools/releases/platform-tools) instalado:

```bash
adb connect IP_DA_TV:5555     # aceite o pedido que aparece na TV
adb install app-debug.apk     # termina com "Success"
```

Se a TV só oferecer **Depuração sem fio**, use antes `adb pair` com o código que ela mostra, e o IP e a porta da própria tela.

4. Ao terminar, desligue a depuração.

### Sem computador (pendrive)

Copie o APK para um pendrive, abra-o na TV com um gerenciador de arquivos e permita a instalação de "fontes desconhecidas" para esse gerenciador. A TV pode não trazer um gerenciador (hipótese: nesse caso, instale um pela Play Store).

O app aparece na tela inicial (ou em "Seus apps") como **AuraStream TV (teste)**.

### Atualizar

Cada execução do workflow assina o APK com uma chave de depuração nova (não há keystore no repositório). Por isso uma versão nova não instala por cima: rode `adb uninstall app.aurastream.tv` antes, e **o login se perde**. Mudanças no site não pedem APK novo.

## O que testar

A abertura (sem tela branca) e, com a rede da TV desligada, a tela de erro e o **Tentar de novo**; login com o código por e-mail, navegar pelas telas com as setas, tocar uma música completa, voltar (na primeira tela, voltar sai do app), fechar e abrir de novo (deve continuar logado).

## Como se comporta

- Setas e OK vão direto à página. O "voltar" chega a ela como a tecla `GoBack`: a página diz no `<html>` (`data-tv-back="page"`) que fecha um nível por vez, e o app então não clica em nada. Numa página que não diz isso (tela de login, site antigo), com uma folha, um diálogo ou o menu "⋯" aberto o app fecha o que está por cima (pelo botão de fechar ou cancelar, ou pelo fundo; nunca por outro botão). Se não houver o que fechar, o app fecha.
- O identificador do navegador leva `AuraStreamTV (Android TV)` no fim, e o site liga o modo leve no automático.
- Ao abrir, as barrinhas do ícone e o nome **AuraStream** surgem sobre fundo preto e ficam até o app estar pintado (TV-2, [spec](../../docs/specs/current/tv-splash.spec.md); TV-4, [spec](../../docs/specs/current/tv-single-splash.spec.md): o casco consulta o atributo `data-app-paint` da página; um site sem ele aparece no primeiro desenho). Enquanto a página está coberta, as teclas do controle não chegam a ela.
- Se a página principal não carregar (sem rede, erro HTTP ou mais de 30 s sem aparecer), a tela diz que não foi possível carregar e oferece **Tentar de novo** (OK); "voltar" sai do app. Falha de capa, script ou outro recurso da página não conta.
- Sem ponte nativa (`addJavascriptInterface`), sem acesso a arquivo ou conteúdo, sem backup, depuração do WebView desligada, só HTTPS. Permissão única: `INTERNET`.

## Endereços que o app pode abrir

| Onde | Endereço | Por quê |
| --- | --- | --- |
| Tela principal | `music-player-two-gold.vercel.app` | é o app |
| Quadros (iframes) | o mesmo, `www.youtube.com` e `about:blank` | o player oculto é um iframe do YouTube (`src/utils/youtubeEngine.ts`) |

O Supabase não precisa estar na lista: o login é por código digitado no app, e o app só o chama por `fetch`, sem navegar até ele. Todo o resto é recusado em silêncio, sem abrir outro aplicativo.

A lista vale para **navegação**. Os recursos que a página carrega (capas, rádios, podcasts, letras, scripts do YouTube, chamadas ao Supabase) não são filtrados, só obrigados a usar HTTPS: os endereços de rádios e podcasts são muitos e mudam. Hipótese a conferir: o `WebView` pode não consultar o app para todo quadro aninhado, e recusar um quadro de anúncio do YouTube pode atrapalhar o player.

## Verificar sem Android SDK

```bash
bash native/android-tv/checks/run.sh   # precisa de python3 e JDK
```

O "voltar" tem ainda um teste num Chromium, sobre páginas com a mesma estrutura das folhas do app (precisa do `npm ci` da raiz; fora do CI deste workflow):

```bash
node native/android-tv/checks/back-script.mjs   # CHROMIUM_PATH aponta para outro navegador, se preciso
```

O workflow roda o `run.sh`, compila e confere o APK (`checks/check.py --apk`).
