# Busca enquanto digita (BUSCA-1)

Status: **implementado (BUSCA-1); não testado em aparelho.** Invariantes INV-SEARCH-01 a 08 no [master](../../masters/music-integrations.md).

Escolha de implementação do AC2: os artistas vêm primeiro (entre eles, o nome que casa melhor); depois os demais, pelo nome que casa melhor (igual, começa com, contém), mantendo nos empates a ordem do catálogo.

Do master [Integrações de música](../../masters/music-integrations.md).

## Relato

"Vamos também melhorar a tela de busca", com três capturas do Spotify: resultados enquanto digita, buscas recentes com foto e a tela de explorar.

## Decisão (usuário, 2026-12-25)

Resultados na hora; recentes são os itens abertos; remover a fileira de gêneros. Recusados: manter o filtro local com o botão "Buscar"; recentes só com o texto; manter a fileira.

Fora: sugestões de texto ("abba as melhores") e os cartões verticais de descoberta, porque não há fonte para eles hoje.

## Critérios de aceite

- **AC1** WHEN a caixa de busca ganhar o foco THEN o sistema SHALL mostrar o botão "Cancelar" e, com a caixa vazia, as buscas recentes (ou a grade, se não houver). "Cancelar" SHALL limpar e voltar à grade.
- **AC2** WHEN houver ao menos 2 caracteres e 400 ms sem digitar THEN o sistema SHALL buscar no catálogo online e mostrar numa lista única artistas, álbuns e playlists, músicas e podcasts, cada um com foto e tipo. Os artistas e o nome que casa melhor vêm primeiro.
- **AC3** O sistema SHALL ignorar respostas de um texto que já mudou e não repetir o pedido do mesmo texto.
- **AC4** IF a busca falhar THEN o sistema SHALL avisar e permitir tentar de novo; sem resultado, SHALL dizer que não encontrou.
- **AC5** WHEN a pessoa teclar Enter THEN o sistema SHALL mostrar os resultados completos, com "carregar mais", como hoje.
- **AC6** WHEN um item for aberto ou tocado pela busca THEN ele SHALL entrar nas recentes (até 10, sem repetir, o mais novo em cima), cada um com X, e "Limpar buscas recentes". As recentes SHALL ser guardadas no aparelho separadas por conta (`storage` de `useAuth()`); os termos antigos são descartados.
- **AC7** O sistema SHALL NOT mostrar a fileira de gêneros. A busca por voz e a grade continuam.
- **AC8** Buscar SHALL NOT gastar busca do YouTube; só tocar uma música segue as regras de hoje (INV-PLAY).

## Testes (usuário, 2026-12-27)

A retirada das verificações de `tests/e2e/improvements.spec.ts` sobre os chips de gênero e o termo recente é intencional. O comportamento novo SHALL ter teste: tocar num item recente o abre, o X remove e "Limpar buscas recentes" esvazia.
