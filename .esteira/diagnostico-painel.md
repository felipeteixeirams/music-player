# Diagnóstico: o painel da esteira mostra só um projeto (2026-12-23)

Defeito do **plugin esteira** (versão 0.4.20), não deste projeto. O código do plugin não está neste repositório. Conserto adiado pelo usuário.

## Sintoma

Esteira ativada em dois projetos; o painel mostra só um.

## Causa

- O hook de início de sessão recebe `CLAUDE_PLUGIN_DATA` e registra os projetos em `$CLAUDE_PLUGIN_DATA/projetos.json`.
- O comando do painel, rodado pela skill no terminal, não recebe a variável e cai em `~/.claude/esteira-dados` (`core/vagas.py`, `pasta_dados`).
- Lá a lista está vazia; a skill manda registrar o projeto atual e gerar de novo, e sobra um.

## Reprodução (dois projetos de teste, registrados pelo hook)

| Passo | Projetos no painel |
| --- | --- |
| Gerar sem a variável | 0 |
| Registrar o projeto atual e gerar | 1 |
| Gerar com `CLAUDE_PLUGIN_DATA` do hook | 2 |

## Contorno

Gerar o painel com `CLAUDE_PLUGIN_DATA` apontando para a pasta de dados do plugin, depois de abrir uma sessão em cada projeto.

## Conserto proposto

1. `gerar_painel.py` aceita `--dados` (como `papeis.py`) e a skill informa a pasta do plugin.
2. Teste: registrar dois projetos pelo hook, gerar sem a variável, esperar dois.
3. Conferir os outros usos da pasta reserva (vagas, pausa, memória, recusa): provável, não testado.

## Limite à parte: sessões na nuvem

Cada contêiner só conhece os próprios projetos. Ideia não prototipada: um artefato privado com banco, onde cada sessão grava o retrato da sua fila e a página junta todos.
