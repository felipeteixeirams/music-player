# Navegação pelo controle remoto e modo leve no app de TV (TV-1)

Status: **implementado em 2026-12-30 (INV-TV-01 a 04, testes em `tests/e2e/tv-responsive.spec.ts`), a conferir na TV.**

Do master [Design system](../../masters/design-system.md). Continua o [app de teste](android-tv-shell.spec.md).

## Relato

Primeiro teste na TV (instalou e abriu): com dois níveis de menu, um "voltar" fecha os Ajustes em vez de voltar um nível. O usuário pede revisão da navegação nos menus e desempenho numa TV modesta.

No código, `remoteBackRef` (`App.tsx`) fecha os Ajustes sem olhar a página ou a folha aberta e não conhece as demais folhas.

## Critérios de aceite

- **AC1** WHEN "voltar" for acionado THEN o sistema SHALL fechar só o nível mais alto aberto (confirmação, folha, página de categoria, menu), um por vez, em todas as folhas e menus do app. Só sem nível aberto e na primeira tela o app de TV SHALL sair.
- **AC2** WHEN um menu, folha ou página abrir pelo controle THEN o foco SHALL ir para dentro dela; ao fechar, SHALL voltar ao item que a abriu.
- **AC3** WHILE uma folha estiver aberta THEN as setas SHALL ficar dentro dela, e o item focado SHALL estar visível.
- **AC4** O app de TV SHALL se identificar ao site de modo que o modo leve ligue no automático.

## Voltar na raiz das abas (usuário, 2026-12-30)

- **AC5** WHEN "voltar" for acionado na primeira tela de Rádio, Biblioteca ou Buscar, sem nada aberto, THEN o sistema SHALL ir ao Início; só no Início o app de TV SHALL sair. Recusado: sair direto. Substitui o trecho "na primeira tela" do AC1.

## Como ficou

- A regra vale só em navegador de TV (`isRemoteDevice`, o mesmo identificador do modo leve); iPhone, toque e mouse não mudam.
- AC5: na raiz de Rádio, Biblioteca ou Buscar, "voltar" abre o Início (a página usa a tecla, então o APK não sai); só no Início o app sai.
- Na busca de podcasts, o texto digitado é um nível: "voltar" limpa a busca. O programa aberto da tela de podcasts volta à mesma categoria ou busca (a tela fica montada por baixo, só na TV).
- Quando a página chega depois (artista, seções que carregam), o foco espera no "voltar" do topo, nunca na barra lateral, e vai ao conteúdo ou ao item que abriu assim que ele aparece; a próxima tecla ou toque encerra a espera.
- A vista de letra ou fila do player e o modo de reordenar não contam como nível.
- O APK precisa ser gerado de novo para o modo leve automático e para o "voltar" dentro dos Ajustes; o APK anterior clica no "OK" dos Ajustes e fecha tudo.
