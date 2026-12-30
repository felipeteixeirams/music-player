# Base documental

Este arquivo é o **único ponto de entrada** da documentação do repositório para agentes. Comece aqui, selecione o master relacionado à tarefa e siga os links dele até os satélites necessários. Não trate a busca textual por arquivos em `docs/` como substituta desta navegação.

## Hierarquia

```text
docs/README.md (root: entrada única)
  -> docs/masters/*.md (visão consolidada por domínio)
       -> docs/specs/current/*.md (especificações ativas e granulares)
       -> docs/specs/archive/*.md (decisões e especificações substituídas, se houver)
```

- **Root**: este arquivo. Mantém o mapa da documentação, as regras de navegação e o estado de cada master. Deve continuar sendo a única página de entrada geral dentro de `docs/`.
- **Master**: documento de domínio em `docs/masters/`. Explica contexto, componentes envolvidos, contratos atuais, decisões e links para os satélites do domínio. Não duplica especificações detalhadas.
- **Satélite**: documento específico em `docs/specs/current/` enquanto estiver vigente. Registra requisitos, plano, decisões e critérios verificáveis. Especificações substituídas podem ser movidas para `docs/specs/archive/` com o master atualizado.

Masters e satélites são documentos navegáveis por links, não pontos de entrada globais. Um agente deve chegar até eles por este root e pelo master aplicável.

## Como navegar

1. Identifique o domínio da tarefa nesta lista de masters.
2. Leia o master inteiro para entender o estado e os limites do domínio.
3. Abra os satélites indicados pelo master. Para implementação, leia todos os satélites ativos que definem o comportamento tocado.
4. Confira o código real e o estado do workspace antes de agir; a documentação orienta, mas não substitui validação no código.
5. Se a tarefa não tiver master, use o código e as instruções do repositório, e proponha/adote um novo master somente quando houver um domínio documental coerente. Não crie um índice concorrente.

## Masters

| Domínio | Master | Satélites ativos | Estado |
| --- | --- | --- | --- |
| Integrações musicais e reprodução | [Integrações musicais](masters/music-integrations.md) | [Contratos, mappers e testes](specs/current/music-integration-contracts.spec.md); [Playlists inteligentes por encomenda](specs/current/smart-playlists.spec.md); [Roteiro de validação em produção](specs/current/validation-checklist.spec.md); [Matriz de compatibilidade](specs/current/compatibility-matrix.spec.md); [Fontes de áudio, descobertas e decisões](specs/current/audio-sources-decisions.spec.md); [Avaliação do Capacitor](specs/current/capacitor-evaluation.spec.md); [Descoberta de funcionalidades](specs/current/feature-discovery.spec.md) | Busca (Deezer + reserva iTunes), coleções fiéis e paginadas, rádio ao vivo e mix por gênero, prévia e faixa completa via YouTube (2026-10-25); playlists inteligentes sob encomenda (2026-11-07); pendente: reserva do feed. |
| Contas e dados por usuário | [Contas e dados](masters/accounts-and-data.md) | [Esquema, RLS e cota por usuário](specs/current/user-data-schema.spec.md); [Playlists colaborativas (esboço revisado)](specs/current/collaborative-playlists.spec.md); [Sino de avisos no Início](specs/current/notifications-bell.spec.md); [Convite pendente nos Avisos](specs/current/invite-shown-once.spec.md); [Aviso do login com o servidor fora do ar](specs/current/login-server-errors.spec.md); [Retomar a faixa ao voltar ao app](specs/current/resume-after-leaving.spec.md); [Mais tocadas do artista](specs/current/artist-top-tracks-paging.spec.md); [Topo da playlist](specs/current/playlist-header.spec.md); [Ajustes por categorias](specs/current/settings-categories.spec.md); [App de teste para Android TV](specs/current/android-tv-shell.spec.md); [Controle remoto na TV](specs/current/tv-remote-navigation.spec.md) (implementado em 2026-12-30, a conferir na TV); [Abertura do app de TV](specs/current/tv-splash.spec.md); [Uma abertura só na TV](specs/current/tv-single-splash.spec.md); [Chave fixa do app de TV](specs/current/tv-signing-key.spec.md) (implementada em 2026-12-30; chave a cadastrar pelo usuário, a conferir no GitHub e na TV); [Cursor do controle no menu](specs/current/tv-menu-cursor.spec.md) (implementado em 2026-12-30, INV-TV-06 a 09, a conferir na TV); [Confirmação ao salvar o perfil](specs/current/profile-saved-feedback.spec.md); [Busca enquanto digita](specs/current/search-as-you-type.spec.md); [Scripts de instalação](specs/current/install-scripts.spec.md); [npm ci com npm 11 e 12](specs/current/npm-lockfile.spec.md) | Schema, RLS, limites e cota validados em testes; login por convite com código por e-mail e rotas protegidas pelo token (2026-10-26); favoritos, playlists e escolhas de versão por conta com migração (2026-10-26); cache compartilhado de vídeos e cota diária por pessoa (2026-10-26); histórico de reprodução por conta (2026-10-26); rastreabilidade dos logs e relatório de erros do app (`rid`, `sid`, `uid`, `/api/report`, 2026-10-28); tela de login sem WebGL no Android (2026-10-28, causa ainda hipótese); sino de avisos no Início no lugar da faixa (2026-12-25, a conferir no aparelho); convite pendente uma vez nos Avisos (2026-12-25, a conferir no aparelho). |
| Design system da interface | [Design system](masters/design-system.md) | [Tokens, materiais e fases](specs/current/design-system.spec.md) | Direção Apple Music definida; fundação, barras, listas, rádio, player aberto e janelas implementados em 2026-10-25; modo claro (só no navegador) e extras do iOS 26 (barra de abas que recolhe, deslizar o mini player) implementados; fase 7 (paridade de estrutura com o Apple Music) completa: títulos grandes, Buscar com grade, cápsula e pílula, Rádio em grade e Biblioteca em seções; em 2026-10-28: aparência por escolha, home com 14 coleções e cartões "Escolhidos para você", artistas e álbuns, rolagem ao topo (a validar no aparelho: T16 a T22). |

## Regras de manutenção

- Todo novo domínio documental deve ser registrado neste root e possuir um master em `docs/masters/` antes de ganhar satélites, salvo uma exceção temporária explicitamente justificada.
- Todo satélite ativo deve ser ligado pelo master do seu domínio; todo master deve ser ligado por este root.
- Manter links relativos e verificar destinos ao mover documentos.
- Ao substituir um satélite, não apagar o contexto histórico: atualizar o master e arquivar o documento antigo em `docs/specs/archive/` quando apropriado.
- Não criar outro `README.md`, `index.md`, catálogo ou arquivo de navegação geral sob `docs/`. Páginas de master/satélite podem ter títulos e sumários locais, mas não devem se apresentar como entrada geral.
- Evitar copiar o mesmo requisito em várias camadas. O root indexa, o master sintetiza e direciona, e o satélite detalha e define critérios de aceite.
- `AGENTS.md` na raiz explica aos agentes que esta hierarquia existe e deve ser seguida; as instruções detalhadas da base permanecem aqui.
- Cada master lista os **invariantes** do domínio (ids `INV-…`); `tests/docs.test.ts` reprova se um invariante ficar sem teste que o cite, se um link quebrar, se um satélite ficar sem master ou se um número dito na documentação deixar de ser verdade.
- A [matriz de compatibilidade](specs/current/compatibility-matrix.spec.md) diz o que funciona em cada ambiente, com a evidência. Ao relatar ou investigar uma "regressão", consulte-a primeiro.
