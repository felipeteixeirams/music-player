# Confirmação ao salvar o perfil (PERFIL-1)

Status: **implementado em 2026-12-25, a conferir no aparelho (iPhone e leitor de tela).**

Do master [Contas e dados](../../masters/accounts-and-data.md).

## Decisão (usuário, 2026-12-25)

O botão "Salvar" fica verde. Recusadas: mensagem verde acima do botão; fechar a folha e avisar.

## Critérios de aceite

- **AC1** WHEN o perfil for salvo com sucesso THEN o sistema SHALL transformar o botão em "✓ Salvo", em verde, por 3 segundos, e depois voltar a "Salvar".
- **AC2** O texto cinza "Perfil salvo." SHALL sair da vista, e o leitor de tela SHALL continuar ouvindo a confirmação.
- **AC3** WHEN a pessoa mudar o nome ou a foto depois de salvar THEN o botão SHALL voltar a "Salvar" na hora.
- **AC4** IF salvar falhar THEN o sistema SHALL manter o aviso de erro atual e NOT ficar verde.

A regra que não pode quebrar é a INV-PROF-04 do master. Testes: `tests/e2e/profile.spec.ts` (títulos "PERFIL-1 AC…").
