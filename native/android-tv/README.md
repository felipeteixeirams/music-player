# AuraStream para Android TV: aplicativo de teste (TVAPP-1)

Casco mínimo: uma tela (`WebView` em tela cheia) com o site de produção, `https://music-player-two-gold.vercel.app`. Serve para saber se, fora do navegador da TV, as setas do controle chegam à página. Não é uma versão para loja. Requisitos em [android-tv-shell.spec.md](../../docs/specs/current/android-tv-shell.spec.md).

Projeto isolado: não entra no `npm ci` nem no `tsc` da raiz, e o app web não o importa. Pode ser apagado inteiro (junto com `.github/workflows/android-tv.yml`, o redirecionamento `/tv.apk` do `vercel.json` e o release `tv-teste`).

## Instalar por link, direto na TV (app Downloader)

| Endereço | Quando vale |
| --- | --- |
| `https://music-player-two-gold.vercel.app/tv.apk` | só depois de o trabalho estar integrado na `main` e a Vercel publicar (redireciona para o de baixo) |
| `https://github.com/felipeteixeirams/music-player/releases/download/tv-teste/tv.apk` | depois de uma publicação do workflow (só a `main` publica, com a chave fixa) |

Nenhum dos dois pede login no GitHub. O link é público; o app continua exigindo o login por convite, e o APK não contém segredo.

Os passos abaixo **não foram testados** (nem na Semp TCL, nem o Downloader com esse redirecionamento): são hipótese.

1. Na TV, abra a Play Store e instale o **Downloader** (da AFTVnews).
2. Permita instalar apps por ele: Configurações > Apps > Segurança e restrições > Fontes desconhecidas > Downloader (os nomes dos menus variam).
3. Se o AuraStream TV instalado for um APK anterior à chave fixa, desinstale-o uma vez (ver [Atualizar](#atualizar)).
4. Abra o Downloader, digite o endereço da tabela e confirme. Ao terminar o download, escolha **Instalar**.
5. Depois de instalar, apague o arquivo baixado pelo próprio Downloader.

### Qual versão está no link

Na página [Releases](https://github.com/felipeteixeirams/music-player/releases/tag/tv-teste), o release **Android TV (teste)** (marcado como *pre-release*) diz no título e no texto o commit, o branch e a execução que geraram o `tv.apk`. Confira antes de instalar. A tag `tv-teste` é fixa e não se move: vale o commit escrito no texto.

Só a `main` publica, por `push` que mude `native/android-tv/` ou o workflow, ou pelo botão **Run workflow**, e só com a [chave fixa](#chave-de-assinatura-fixa) cadastrada: sem ela o arquivo publicado fica como está (a execução fica verde, com um aviso). Um `pull_request` e os outros branches nunca publicam. Cada publicação substitui o arquivo anterior.

## Baixar o APK pelo Actions

1. No GitHub, abra o repositório, aba **Actions**, workflow **Android TV (APK de teste)**.
2. Abra uma execução verde disparada por `push` ou `workflow_dispatch` (o evento aparece na lista) em um branch **deste repositório**, e confira que o commit mostrado é o que você espera instalar. Não instale APK de execução de `pull_request`: o código pode ser de outra pessoa (um PR de fork nem publica o APK). A execução roda sozinha quando algo em `native/android-tv/` muda; o botão **Run workflow** só aparece depois que o workflow estiver na `main`.
3. Em **Artifacts**, baixe `aurastream-tv-apk` (é preciso estar logado no GitHub; o arquivo fica 30 dias). Descompacte: sai `app-debug.apk`. Esse arquivo é assinado com uma chave de depuração nova a cada execução: não instala por cima do app do release. Para uso normal, prefira o [link](#instalar-por-link-direto-na-tv-app-downloader).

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

O APK do release é assinado com a mesma chave em toda publicação e o `versionCode` é o número da execução do workflow, que só cresce: uma versão nova instala por cima, sem perder o login (a conferir na TV). A passagem de um APK antigo (chave de depuração) para o primeiro com a chave fixa exige **desinstalar uma vez** (`adb uninstall app.aurastream.tv` ou pelas configurações da TV), e o login se perde nessa vez. O workflow recusa publicar um `versionCode` que não seja maior que o publicado (por exemplo, ao repetir uma execução antiga). Mudanças no site não pedem APK novo.

## Chave de assinatura fixa

Feita uma vez, só com o iPhone (Safari). A chave é criada num **Codespace** (um computador Linux do GitHub, aberto no navegador; há uma cota gratuita mensal) e vai dele direto para os segredos, sem aparecer na tela, em log ou no repositório. Estes passos **não foram testados no iPhone**. Nunca cole a senha ou o token num chat.

Antes: este trabalho precisa estar integrado na `main`. Recomendação, antes dos passos: proteja a `main` (**Settings** > **Branches**, exigir pull request e o check `checks`), porque quem consegue alterar a `main` consegue ler a chave.

### 1. Criar o environment restrito à `main`

No Safari: repositório > **Settings** > **Environments**. Se `tv-release` já aparecer na lista, abra-o: ao integrar na `main`, o workflow roda e o GitHub o cria **sem restrição**. Só se não aparecer, use **New environment**, nome `tv-release`. Na página dele, em **Deployment branches and tags**, escolha **Selected branches and tags** > **Add deployment branch or tag rule**, tipo **Branch**, nome `main`. Deixe só essa regra. Não crie esses segredos em **Secrets and variables** (segredo de repositório é visível a qualquer branch).

### 2. Criar a senha

No app **Senhas** do iPhone, crie um item "AuraStream TV" com uma senha forte (12 caracteres ou mais) e copie-a. Ela fica guardada ali.

### 3. Criar um token que só grava segredos deste repositório

Abra <https://github.com/settings/personal-access-tokens/new> (token **Fine-grained**). Validade: a menor que a tela oferecer (em **Custom**, o dia seguinte). **Repository access**: **Only select repositories** > `music-player`. Em **Permissions** > **Repository permissions**, só **Environments**: **Read and write** (o GitHub acrescenta **Metadata** de leitura). Gere e deixe a página aberta para copiar. Não dê outra permissão.

### 4. Rodar o script no Codespace

1. No repositório, **Code** > **Codespaces** > **Create codespace on main**.
2. No terminal, embaixo (se não aparecer: menu > **Terminal** > **New Terminal**), digite `bash native/android-tv/signing/create-key.sh` e Enter.
3. Cole a senha quando pedir, Enter; volte à página do token, copie-o, cole quando pedir, Enter. Nada aparece enquanto se cola: é esperado. Se o Safari perguntar se pode colar, permita. Se a senha tiver menos de 12 caracteres ou o token vier vazio, o script pergunta de novo.
4. No fim deve aparecer `Pronto` e a impressão digital (`SHA256:`), que é pública.

Ele grava os segredos `ANDROID_TV_KEYSTORE` (a chave, em base64) e `ANDROID_TV_KEYSTORE_PASSWORD` (a senha) no environment `tv-release`; dá para conferir os nomes (não os valores) na página do environment.

O script para sem gravar nada se o environment não aceitar só a `main`, ou se não conseguir consultar o GitHub (falha de rede ou limite de consultas: espere alguns minutos e rode de novo). Se falhar na gravação, rode de novo no mesmo Codespace: ele reaproveita a chave criada.

**Se os segredos já existirem**, o script avisa e só continua se você digitar `SUBSTITUIR`. Se você só quer publicar ou instalar, aperte Enter para cancelar e vá ao passo 6: rodar em outro Codespace cria **outra** chave, e a TV exigiria desinstalar. Digite `SUBSTITUIR` apenas para repetir, no mesmo Codespace, uma gravação que falhou pela metade, ou para trocar a chave de propósito (inclusive se ela e a cópia se perderam).

### 5. Guardar a cópia e limpar

1. Cópia da chave (recomendado): na lista de arquivos do Codespace, abra `native/android-tv`, toque e segure em `aurastream-tv.p12` > **Download**, e guarde no app **Arquivos** (iCloud). O arquivo é protegido pela senha. O GitHub não deixa ler um segredo depois de gravado: esta é a única cópia fora dele.
2. Apague o token: <https://github.com/settings/personal-access-tokens> > o token > **Revoke** (ou **Delete**).
3. Apague o Codespace em <https://github.com/codespaces>.

### 6. Publicar e instalar

Repositório > **Actions** > **Android TV (APK de teste)** > **Run workflow** em `main`. Confira que o release diz "Assinado com a chave fixa". Na TV, desinstale o app antigo uma vez e instale pelo link.

### Se perder a chave

Quem perder a chave (segredos apagados e sem a cópia e a senha) precisa criar outra, e a TV exige **desinstalar** e entrar de novo. Trocar a chave de propósito tem o mesmo efeito.

### O que protege a chave, e o que não protege

O GitHub só entrega os segredos a um job do environment `tv-release` rodando na `main`: um branch que edite o workflow, ou um pull request, não os recebe. Quem consegue **alterar a `main`** consegue alterar o workflow e ler a chave: proteja a `main` (exigir pull request e o check `checks`) e revise toda mudança em `.github/workflows/`. Quem administra o repositório pode mudar o environment.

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
