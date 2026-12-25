# Retomar a faixa ao voltar ao app (RETOMA-1)

Status: **implementado em 2026-12-25 (INV-PLAY-29), testado só no Chromium com o player simulado; sem teste no iPhone.**

Do master [Integrações de música](../../masters/music-integrations.md).

## Relato

iPhone, app instalado, 2026-12-25 14:41: apareceu "O iPhone pausou a faixa completa ao sair do app. Toque em ▶ para continuar." O usuário quer que o app se recupere sozinho e siga de onde parou.

## O que se sabe

O iOS pausa o player do YouTube quando o app sai da tela, e nada testado no aparelho o manteve tocando (matriz de compatibilidade, T32). Este cartão não toca fora do app: retoma na volta. **Hipótese:** o iOS aceita retomar sem toque um player já liberado; só o aparelho confirma.

## Decisão (usuário, 2026-12-25)

Retomar sozinho se a pessoa ficou fora por até 10 minutos. Recusadas: retomar sempre; só até 1 minuto.

## Critérios de aceite

- **AC1** WHEN o app voltar à tela após no máximo 10 minutos fora, a faixa completa estava tocando ao sair e o sistema a parou THEN o sistema SHALL tentar retomá-la sozinho, do ponto em que parou, sem mostrar o aviso.
- **AC2** IF a retomada não produzir som THEN o sistema SHALL mostrar o botão ▶ e o aviso atual, sem mostrar "tocando" (INV-PLAY-01).
- **AC3** IF a pessoa ficou fora por mais de 10 minutos THEN o sistema SHALL NOT retomar sozinho e SHALL mostrar o aviso atual.
- **AC4** IF a faixa já estava pausada ao sair THEN o sistema SHALL NOT começar a tocar na volta.
- **AC5** O sistema SHALL registrar no Diagnóstico a tentativa de retomada e o resultado.
- **AC6** O sistema SHALL manter o comportamento de rádio, podcast e prévia (INV-PLAY-05).

## Como ficou

- A volta ao app é examinada 1,5 s depois: relógio parado com a tela ainda em "tocando" significa que o sistema parou a faixa. `youtubeEngine.resume` pede o play (e reposiciona, se o player perdeu o ponto por mais de 2 s).
- **Deu certo** só quando o player diz que toca e o relógio anda 0,5 s; enquanto isso o botão mostra carregamento. Sem isso em 6 s, ▶ com o aviso.
- A ausência é medida pelo relógio do sistema, da saída até a volta. Sair de novo antes de a retomada se resolver mantém o instante da primeira saída.
- Testes: `tests/e2e/playback.spec.ts`, grupo "retomar a faixa completa ao voltar ao app" (INV-PLAY-29). O AC6 é coberto também pelo teste INV-PLAY-05 (prévia).
- Aparelho: roteiro [T37](validation-checklist.spec.md) e linha própria na [matriz](compatibility-matrix.spec.md), ambos em aberto.
