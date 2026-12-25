# Convite pendente aparece uma vez nos Avisos (AVISOS-3)

Status: **implementado em 2026-12-25** (testes em `tests/notifications.test.ts` e `tests/e2e/shared-playlists.spec.ts`, invariante INV-NOT-04); falta conferir no iPhone.

Do master [Contas e dados](../../masters/accounts-and-data.md).

## Defeito

Na tela Avisos, o cartão do convite pendente e o item `colab_invite` da lista mostram a mesma frase. O CI de `270d6c5` falhou em `tests/e2e/shared-playlists.spec.ts:135` por achar o texto em dois elementos. A duplicação na tela foi inferida do código, não vista no aparelho.

## Decisão (usuário, 2026-12-25)

Mostrar uma vez. Recusado: só ajustar o teste.

## Critérios de aceite

- **AC1** WHILE um convite estiver pendente e o cartão dele com Aceitar e Recusar estiver na tela THEN o sistema SHALL NOT repetir o aviso desse convite na lista.
- **AC2** WHEN o convite for respondido ou cancelado THEN o aviso SHALL aparecer na lista, como hoje.
- **AC3** IF os convites pendentes não puderem ser lidos THEN o aviso SHALL aparecer na lista.
- **AC4** A contagem de não lidos e a marcação de lidos SHALL NOT mudar (INV-NOT-02). Se o único aviso for o do convite, a tela SHALL NOT dizer "Nenhum aviso por enquanto".
- **AC5** O teste de COLAB-3 AC5 SHALL verificar que a frase aparece uma única vez depois que o cartão surge, sem ser afrouxado.
