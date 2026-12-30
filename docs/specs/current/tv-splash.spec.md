# Abertura do app de TV (TV-2)

Status: **implementado em 2026-12-30 em `native/android-tv/`; a compilar no CI e conferir na TV.**

Do master [Design system](../../masters/design-system.md). Continua o [app de teste](android-tv-shell.spec.md).

## Decisão (usuário, 2026-12-30)

Logo com animação leve ao abrir. Ícone: manter as barrinhas atuais (recusada a nota musical vermelha). A animação usa as barrinhas e o nome.

## Critérios de aceite

- **AC1** WHEN o app de TV abrir THEN o sistema SHALL mostrar as barrinhas e o nome "AuraStream" surgindo suavemente sobre fundo escuro, sem tela branca, até o site estar visível.
- **AC2** A animação SHALL ser leve (sem vídeo nem biblioteca nova) e SHALL NOT atrasar o carregamento.
- **AC3** IF o site não carregar THEN o sistema SHALL NOT ficar preso na abertura: mostra que não conseguiu carregar e permite tentar de novo com o OK.

## Como ficou (2026-12-30)

- O que cobre o `WebView` é decidido por `LoadState` (abertura, site ou erro), testado só com o JDK (`checks/LoadStateTest.java`); a tela está em `res/layout/overlay.xml`.
- "Site visível" é o primeiro desenho da página (`onPageCommitVisible`). A partir daí a abertura some com um fade de 250 ms e o foco vai para o site.
- "Não carregar" é erro de rede ou HTTP da página principal, também depois de o site aparecer, ou 30 s sem o primeiro desenho. O limite de 30 s foi escolhido na implementação, não pelo usuário.
- Limites conhecidos (não conferidos em aparelho): o erro só olha a página principal, então se ela abre e o JavaScript do site não chega, fica a tela de carregamento do próprio site; um erro de certificado, que o app nunca ignora, pode só ser percebido pelo limite de tempo; com o service worker do site instalado, sem rede o site pode abrir do cache em vez de mostrar o erro.


## Complemento (usuário, 2026-12-30)

A espera de 30 s antes da tela de erro está confirmada. A abertura em duplicidade (app de TV e depois a do site) vira o TV-4.
