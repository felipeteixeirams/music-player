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

## Decisões complementares (usuário, 2026-12-25)

- **AC7** O sistema SHALL retomar só quando a música parou no momento da saída. IF ela parou depois, já fora do app (pausa da própria pessoa, fone removido), THEN SHALL mostrar o ▶ sem retomar. Separar os dois casos pode não ser possível em toda situação; só o teste no iPhone confirma.
- **AC8** IF a pessoa sair de novo antes de a retomada se resolver THEN os 10 minutos SHALL contar da primeira saída.
- **AC9** Uma faixa que ainda carregava ao sair SHALL NOT ser retomada.

O temporizador de sono que não pausa a faixa completa é outro cartão (SONO-1).

## Como ficou

- A volta ao app é examinada 1,5 s depois: relógio parado com a tela ainda em "tocando" significa que o sistema parou a faixa. `youtubeEngine.resume` pede o play (e reposiciona, se o player perdeu o ponto por mais de 2 s).
- **Deu certo** só quando o player diz que toca e o relógio anda 0,5 s; enquanto isso o botão mostra carregamento. Sem isso em 6 s, ▶ com o aviso.
- A ausência é medida pelo relógio do sistema, da saída até a volta. Sair de novo antes de a retomada se resolver mantém o instante da primeira saída (AC8) e faz o player parar de insistir enquanto o app está fora.
- Só se retoma a faixa e o vídeo que tocavam na saída, sem início pendente: se a fila mudou de faixa fora do app, a volta não toca a anterior, e uma faixa ainda carregando segue com o próprio vigia (AC9).
- **AC7:** a distinção é pela posição: se o vídeo andou mais de 3 s depois da saída, ele não parou ao sair, e fica o ▶ com o aviso. Não se distingue: pausa nos primeiros 3 s fora, ou player que perdeu a posição (nos dois casos retoma); só o iPhone confirma o que ele informa. Uma pausa pelos controles da tela de bloqueio que passam pelo app já deixa a faixa pausada, sem retomada.
- Um erro do player durante a volta termina em som ou, em 6 s, em ▶ com o aviso, mesmo que a tentativa passe por outra versão ou pela prévia.
- Sair da conta (ou a sessão cair) para o player oculto: sem play pendente, nem por toque. Vale também fora da retomada.
- Testes: `tests/e2e/playback.spec.ts`, grupo "retomar a faixa completa ao voltar ao app" (INV-PLAY-29). O AC6 é coberto também pelo teste INV-PLAY-05 (prévia).
- Aparelho: roteiro [T37](validation-checklist.spec.md) e linha própria na [matriz](compatibility-matrix.spec.md), ambos em aberto.
