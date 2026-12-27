# Ajustes por categorias (AJUSTES-1)

Status: **decidido em 2026-12-25, implementado em 2026-12-27 (INV-UI-22 e INV-UI-23), a conferir no iPhone.**

Do master [Design system](../../masters/design-system.md).

## Relato

A tela de Ajustes "está ridícula": página de duas telas, tema ocupando o maior espaço, itens técnicos à mostra, "Modo TV" (em Ativado) no iPhone e uma linha sobrando sob "Enviar feedback" (o contêiner escondido do botão de instalar mantém o divisor).

Referências: a [HIG da Apple](https://developer.apple.com/design/human-interface-guidelines/settings) pede o mínimo de ajustes. As páginas de ajuda do Spotify, YouTube Music e Deezer não puderam ser abertas; a comparação com eles não foi verificada.

## Decisão (usuário, 2026-12-25)

Tela curta de categorias; Modo TV só em TV; itens técnicos em "Ajuda e sobre". Recusados: página única enxuta; Modo TV em "Avançado"; diagnóstico só para administrador.

## Critérios de aceite

- **AC1** A primeira tela SHALL mostrar só: cartão da conta, Aparência, Reprodução, Armazenamento, Ajuda e sobre, Administração (só administrador) e Sair. Num iPhone 11 SHALL caber sem rolar.
- **AC2** Cada categoria SHALL abrir sua página, com voltar para "Ajustes". Aparência mostra o valor atual e Armazenamento mostra as faixas novas do dia na própria linha, quando conhecidos.
- **AC3** Aparência: tema e claro/escuro. Reprodução: reprodução automática, com a explicação atual. Armazenamento: cache local e faixas novas hoje. Ajuda e sobre: diagnóstico, feedback, instalar (quando disponível), versão e sessão. Administração: painel e laboratório.
- **AC4** O sistema SHALL mostrar o Modo TV (em Aparência) só quando o navegador for de TV, ou a janela for deitada com pelo menos 900 de largura e 600 de altura.
- **AC5** IF o Modo TV não é mostrado THEN o sistema SHALL ignorar a escolha guardada e decidir como no automático (um "Ativado" antigo no celular deixa de valer).
- **AC6** As linhas SHALL ter o mesmo desenho (ícone, rótulo, valor, seta só quando abrem algo), sem divisor sobrando.
- **AC7** As permissões e o comportamento de cada item SHALL seguir como hoje (INV-ADMIN-01 e 02).

## Na implementação

Separar a linha de ajuste num componente próprio. Atualizar os caminhos "Ajustes > …" no `AGENTS.md` e nos masters.
