# Instruções para agentes

## Base documental

Este repositório mantém a documentação de domínio em uma hierarquia **root -> master -> satélite**. Antes de alterar um domínio documentado, comece pelo único ponto de entrada geral: [docs/README.md](docs/README.md). O root aponta para os masters; cada master direciona aos satélites ativos com o contexto e os critérios específicos.

Procedimento obrigatório:

1. Leia `docs/README.md` para localizar o master aplicável.
2. Leia o master e os satélites ativos que cobrem a tarefa.
3. Inspecione o código e `git status` antes de editar; documentação não substitui o estado real do workspace.
4. Se código e documentação divergirem, investigue e atualize o documento proprietário correto. Não crie uma segunda página de entrada em `docs/`.
5. Ao adicionar documentação, atualize o master e o root para manter a navegação root -> master -> satélite. Detalhe requisitos granulares em satélites; não sobrecarregue o root.

`docs/README.md` é a única entrada geral da base documental. Os masters e satélites são acessados por seus links e não devem ser tratados como índices globais. Instruções operacionais específicas deste repositório podem ser adicionadas aqui; contexto de domínio e especificações extensas pertencem à hierarquia de `docs/`.

## Perguntas ao usuário

Preferência do usuário (2026-12-25), válida para todas as sessões e papéis da esteira (decisão, orquestrador, manual) e para os subagentes que falem com o usuário: **nunca fazer pergunta no texto do chat.** Toda pergunta, pedido de aprovação, confirmação ou oferta ("quer que eu…?") vai pela ferramenta de perguntas (`AskUserQuestion`), com opções e uma recomendada. A pergunta precisa se entender sozinha, sem depender do texto anterior. Sem a ferramenta, diga o que ficou pendente como afirmação, sem pergunta.

## Branches e Pull Requests

Um branch existe para conduzir um único trabalho e deve ser mergeado e excluído ao final. Branch aberto ou abandonado por muito tempo é falta de controle.

- Não trabalhe direto na `main`: crie um branch a partir da `main` atualizada, com um objetivo só.
- Não crie branches auxiliares. Se o trabalho continuar, continue no mesmo branch em vez de abrir outro que o contenha.
- Só abra Pull Request quando o usuário pedir. O branch segue o PR até o merge.
- Depois do merge, o branch deve ser excluído do remoto. Se o ambiente não permitir a exclusão (o gateway Git de sessões na nuvem retorna 403), informe ao usuário quais branches sobraram e como apagá-los, em vez de contornar a restrição.
- Antes de encerrar o trabalho, liste os branches remotos (`git branch -r`) e relate qualquer um que tenha criado e que continue aberto.
- Para checar se um branch é seguro de apagar, compare com a `main` (`git rev-list --count origin/main..<branch>`) e confira se o PR dele foi mergeado.

## Fluxo de implementação (obrigatório)

Base: o estudo de frameworks de agentes (Fabro, heliohq/ship, OpenHands) e a auditoria de um fluxo com spec em portões (arXiv 2611.05094, 2026-11). A lição que mais pesou: controles que são só instrução são seguidos pelo mesmo modelo que executa a tarefa, e o estudo mediu que falham. Por isso cada portão aqui tem um verificador fora do agente: o CI, o revisor com contexto limpo ou o usuário. Nada disso se declara sozinho.

**Âmbito.** Fluxo completo: mudança de comportamento visível; `api/`; `src/context/` ou `src/utils/` que toque um invariante `INV-…`; migração ou schema; dados do catálogo. Fluxo leve (só lint, `npm test` e a razão escrita no PR): texto, documentação sem regra, CSS sem comportamento. Na dúvida, completo.

**Fases** (cada uma gera um artefato e tem um portão):

1. **Domínio e spec.** Ler `docs/README.md`, o master e os satélites. Escrever: objetivo, critérios de aceite numerados (AC1, AC2…), invariantes tocados e a lista exata de arquivos que serão alterados. Artefato: seção "Spec" na descrição do PR (ou no commit de documentação). Portão: decisão de domínio vai ao usuário no formato de pergunta, com contexto, alternativas e recomendação.
2. **Testes antes do código.** Um teste por AC: unitário, ou ponta a ponta quando o comportamento é visível. O teste de cada invariante cita o id. Rodar e registrar que os testes novos **falham** antes da mudança (RED). Portão: falha registrada.
3. **Implementação.** Só nos arquivos da lista da spec. Arquivo fora da lista: parar e reportar. Commits pequenos, um por AC quando possível.
4. **Verificação por ferramenta.** `npm run lint`, `npm test`, `npm run test:e2e -- --trace off` e o job `checks` verde. O agente cita a saída ou o link da execução; "passou" sem saída não vale. Portão: CI verde.
5. **Revisão independente.** Um subagente novo, com contexto limpo, recebe só: a spec, o diff, os invariantes tocados e um checklist fechado (invariante violado? teste sem id? AC sem teste? segredo em log? resposta de `api/` que quebra cliente antigo? cache sem as duas chaves? layout sem `--safe-bottom`?). Não recebe a conversa de implementação. Saída: achados com arquivo:linha em P1, P2 ou P3. Portão: zero P1 e zero P2. No máximo duas rodadas de correção; depois, parar e reportar. Re-revisão só da parte corrigida.
6. **Aparelho.** Se o PR toca reprodução, login, sincronização, tela cheia ou layout, a descrição diz o que foi testado no iPhone e o que não foi. Quem marca "testado em aparelho" é o usuário. O agente nunca marca.
7. **Entrega.** PR só quando o usuário pedir (regra já existente). Depois de aberto, o CI é o portão: no máximo três tentativas de correção, depois parar e reportar.

**Regras de parada** (sem exceção): arquivo fora da spec; teste anterior que falha sem explicação; achado P1 na revisão; resposta ambígua do usuário (não é aprovação); pedido de apagar arquivo ou dado, que precisa de confirmação explícita; conflito com um invariante. Ao parar, registrar o motivo e não reescrever o registro para parecer aprovado.

**Modelos por fase** (recomendação, a confirmar): especificação e revisão com o modelo de maior capacidade (Opus 5.5); implementação com Sonnet 5.5; tarefas mecânicas (texto de PR, data na matriz, conferência de links) com Haiku 5.5. O revisor, quando possível, não é o mesmo modelo que implementou.

**Quanto cada controle vale hoje:**

| Controle | Quem verifica | Força |
| --- | --- | --- |
| Este texto | o próprio agente | fraca: só instrução |
| Checklist do template de PR | revisor humano | média: depende de quem revisa |
| Revisão com contexto limpo (fase 5) | subagente separado | média: depende do checklist |
| Job `checks` obrigatório na `main` | GitHub | forte: pendente, ação do usuário |
| Hooks do harness | ferramenta local | forte: não configurado no repositório |

Enquanto o job `checks` não for obrigatório, o fluxo depende de disciplina. Não vender como garantia.

## Dependências

O gerenciador é o npm, e `package-lock.json` é o único lockfile. `npm ci` deve funcionar sem `--force` nem `--legacy-peer-deps`. **Exceção documentada (2026-11-02):** `native/capacitor/` é um protótipo isolado do Capacitor (casco nativo para testar o segundo plano no iPhone) com o próprio `package.json` e `package-lock.json`; não entra no `npm ci` da raiz, não é importado pelo app web e é excluído do `tsc` (`tsconfig.json`). Pode ser apagado inteiro se o protótipo for descartado. Ver o [README do casco](native/capacitor/README.md) e a [avaliação do Capacitor](docs/specs/current/capacitor-evaluation.spec.md). **Segunda exceção, mesmo molde (2026-12-30):** `native/android-tv/` é o app de teste para Android TV (um `WebView` do site de produção, em Java, sem biblioteca), compilado com Gradle só pelo workflow `android-tv.yml`, que publica o APK de teste como `tv.apk` do prerelease `tv-teste` (só de `main`, num job separado, o único com `contents: write` e com a chave fixa de assinatura, dois segredos do environment `tv-release` restrito à `main`, que não faz checkout nem executa código do repositório; a chave e a senha nunca vão para o repositório, log, artefato ou chat, TV-5; `/tv.apk` em `vercel.json` redireciona para ele); não é um pacote npm, não entra no `npm ci` nem no `tsc` da raiz e pode ser apagado inteiro junto com o workflow. Ver o [README](native/android-tv/README.md) e a [especificação](docs/specs/current/android-tv-shell.spec.md). Antes de adicionar um pacote, confirme que algum código vai importá-lo; remova o que deixar de ser usado.

Decisão de 2026-10-25: os pacotes abaixo vieram do template do Google AI Studio, nunca foram importados no projeto e foram removidos. Não os adicione de novo sem uma necessidade concreta e registrada aqui. Exceção registrada em 2026-11-08: `@google/genai` voltou com uso real (ver a linha dele na tabela).

| Pacote | Por que não é necessário |
| --- | --- |
| `@google/genai` | **Registrado em 2026-11-08, com uso:** as playlists inteligentes (`api/_smartPlaylist.ts`, rota `api/smart-playlist`, [especificação](docs/specs/current/smart-playlists.spec.md)) interpretam o pedido em linguagem natural com a API do Gemini, no servidor, usando `GEMINI_API_KEY`; sem a chave, um gerador de reserva responde. Fora dessa funcionalidade o app não chama a API Gemini: busca, feed e reprodução usam Deezer, iTunes e YouTube. Não use o pacote em outro lugar sem registrar aqui. |
| `dotenv` | Nenhum código lê `.env`. Em produção as variáveis vêm da Vercel (`YOUTUBE_API_KEY`) e, no AI Studio, dos Secrets da plataforma. |
| `motion` | Nenhuma animação usa a biblioteca; as transições são CSS/Tailwind. |
| `autoprefixer` | O Tailwind v4 roda pelo plugin do Vite (`@tailwindcss/vite`) e não há `postcss.config`. |

O player do YouTube é `src/utils/youtubeEngine.ts` (API de iframe do próprio YouTube, carregada de `https://www.youtube.com/iframe_api`); `react-player` e `youtube-video-element` saíram em 2026-10-27 porque recriavam o iframe a cada faixa, fora do toque. Não os adicione de novo.

`@vercel/node` é devDependency só pelos tipos (`VercelRequest`, `VercelResponse`). O `npm audit` aponta vulnerabilidades apenas nas dependências dele (ferramentas de build, fora do bundle das funções) e a correção sugerida (`npm audit fix --force`) faria downgrade para a v4: não aplique sem avaliar.

## Funções da Vercel

Todo arquivo `.ts` em `api/` cujo nome não começa com `_` vira uma função serverless, e o plano Hobby aceita no máximo 12 por deploy; passar disso faz o deploy falhar. Por isso `api/` guarda só endpoints (hoje 11: `admin`, `category`, `feed`, `health`, `media`, `radio`, `report`, `resolve`, `search`, `smart-playlist` e `spotify-import`), helpers levam o prefixo `_` e os testes ficam em `tests/` (os de `api/` em `tests/api/`). `tests/vercel-functions.test.ts` falha se um teste entrar em `api/` ou se o total passar de 12. Antes de criar um endpoint novo, avalie se ele cabe em uma rota existente.

## Interface em PWA no iPhone

O app roda em tela cheia (`viewport-fit=cover` e barra de status `black-translucent`), então o conteúdo chega até o recorte e o indicador de início do iPhone. Barras fixas ou fixadas ao topo e à base somam `var(--safe-top)` e `var(--safe-bottom)` (definidas em `src/index.css` a partir de `env(safe-area-inset-*)`, valendo 0 onde não há recorte) ao próprio espaçamento: o título grande e a faixa fixa sobre a barra de status (`TopBar`), a navegação inferior (cápsula flutuante com o mini player em pílula acima dela, num contêiner fixo em `bottom: max(0.5rem, calc(var(--safe-bottom) - 0.8rem))` (21 px da borda no iPhone 11, como no Apple Music) e com 21 px de margem lateral: `BottomNavBar`; ao rolar a página para baixo ela recolhe e, tocando música, vira uma linha só com o círculo da aba atual, o mini player e o círculo da busca), o aviso offline. O conteúdo reserva `10rem + var(--safe-bottom)` no fim (`App`) e o aviso fixo da base (nova versão a 11rem) fica acima desse contêiner. Ao criar um elemento `fixed` ou `sticky` encostado em uma borda da tela, faça o mesmo. Para testar sem o aparelho, sobrescreva as variáveis no navegador (iPhone 11: 48px no topo e 34px na base).

**Exceção: app instalado no iPhone (INV-UI-15).** Na tela inicial, em iOS com `display-mode: standalone`, `src/utils/standalone.ts` tira `viewport-fit=cover` antes do primeiro desenho (sem isso o WebKit pinta uma faixa branca embaixo e um vidro sobre a barra de status). Lá `env(safe-area-inset-top)` vale 0, o topo começa abaixo da barra de status, e `--safe-bottom` reserva 34 px (sem teclado); com um campo focado (`data-editing`) a folga volta a ser a do teclado. No navegador, no Android e no Mac instalado nada muda. Não ponha `env(safe-area-inset-bottom)` direto num componente: use `var(--safe-bottom)`.

## Testes e integração contínua

- `npm test`: unitários e de handlers (`*.test.ts` em `src/` e `tests/`, com `node:test`). `npm run test:e2e`: ponta a ponta com o Playwright (`tests/e2e/*.spec.ts`), contra o app construído e servido pelo `server.ts`. O sufixo importa: `.test.ts` é do `npm test` e `.spec.ts` é do Playwright, e um não enxerga o outro.
- Os testes de ponta a ponta nunca tocam a Deezer, o YouTube nem a internet: `stubApi` (`tests/e2e/fixtures.ts`) responde todas as rotas `/api/*`. Por isso `playwright.config.ts` usa `serviceWorkers: 'block'`: o service worker do app faz as requisições por conta própria e `page.route` não as vê, o que fazia os testes receberem dados reais. Ao criar uma rota nova, acrescente a resposta dela em `stubApi`.
- `tests/e2e/api.spec.ts` é a exceção: chama as rotas reais, só para o que não precisa de terceiros (proteção das rotas, validação de parâmetros, `health`, `version.json`).
- Toda mudança de comportamento visível (navegação, abas, listas, favoritos, Rádio, ajustes) deve ganhar ou atualizar um teste de ponta a ponta. Antes de abrir um PR rode `npm run lint`, `npm test` e `npm run test:e2e`; localmente o Playwright usa os navegadores já instalados (`CHROMIUM_PATH` aponta para outro executável, se preciso).
- `.github/workflows/ci.yml` roda em todo PR e em todo push na `main`. Tipos, testes unitários e build (`static`) rodam sempre. O ponta a ponta (`e2e`, dois shards em paralelo) roda em todo push na `main` e em todo PR que mude código ou configuração (`src/`, `api/`, `public/`, `tests/`, `scripts/`, arquivos de build e `package.json`); um PR só de documentação pula o e2e. O job `checks` é o status exigido pela proteção do branch: passa quando `static` passou e o e2e passou ou foi pulado de propósito. Em Settings > Branches, a regra "Require status checks to pass" deve apontar para `checks`. Os relatórios do Playwright são guardados por shard quando falham.

## Proteção das rotas públicas

Toda rota de `api/` (menos `health`) passa por `await guard(req, res, POLICIES.<tipo>)` de `api/_guard.ts`, e o `server.ts` aplica a mesma regra em um middleware de `/api`. A regra tem três partes, nesta ordem (as baratas primeiro, para uma enxurrada não chegar ao Supabase): login (`Authorization: Bearer` verificado em `api/_auth.ts` consultando `/auth/v1/user` do Supabase, com a confirmação lembrada por 1 minuto; sem as variáveis o login fica desligado localmente e, na Vercel, a rota recusa com 503 em vez de abrir), e as duas abaixo: só páginas do próprio site (`Sec-Fetch-Site: same-origin`, ou `Origin`/`Referer` com o mesmo host nos navegadores antigos) e um limite de requisições por endereço por minuto (`resolve` 40, `audio` 30, demais 120). O objetivo é proteger a cota diária da YouTube Data API (cada busca de vídeo custa 100 das 10.000 unidades) e a banda; o limite é contado na memória de cada instância e os cabeçalhos podem ser forjados por um script, então isto não substitui o firewall da Vercel contra um ataque distribuído. Ao criar uma rota nova: use `guard` (ou `guardUser`, quando precisar saber quem chama) e uma política (crie uma em `POLICIES` se o custo for diferente), limite o tamanho das entradas e só ponha `Cache-Control` em respostas bem-sucedidas (falha não se cacheia); resposta que depende do usuário (`resolve`, por causa da cota) leva `private, no-store`. Uma chamada sem objeto `headers` (teste unitário, chamada interna) não passa pelo guard. Exceção: `/api/media?kind=image` (capas) não exige login (`requireLogin: false` em `POLICIES.media`), porque um `<img>` não envia o cabeçalho; só serve imagens dos CDNs do catálogo (INV-MEDIA-01 e 02, em [docs/masters/music-integrations.md](docs/masters/music-integrations.md)). Ao pôr uma imagem de capa nova na interface, use `RemoteImage` e não `<img>`, para ela funcionar também onde o domínio do CDN é bloqueado.

## Desempenho: estado que muda várias vezes por segundo

`useAudio()` não traz o relógio da reprodução: posição e duração ficam em `usePlaybackTime()` (contexto separado), porque cada componente que lê `useAudio()` renderiza de novo quando o valor do contexto muda e o relógio muda cerca de 4 vezes por segundo. Só quem mostra o tempo (`ExpandedPlayer`) deve usá-lo. O valor de `useAudio()` é memoizado: ao incluir um campo novo, ele precisa ser estável (`useMemo`/`useCallback`) e entrar na lista de dependências, senão a lista de 100 faixas volta a renderizar a cada tick. Callbacks que precisam do tempo atual leem `currentTimeRef`/`durationRef`, e os controles da tela de bloqueio chamam `mediaActionsRef`. As linhas de `TrackList` usam `content-visibility: auto`, então o navegador não monta o que está fora da tela.

## Atualização do app e compatibilidade da API

Um deploy novo não reinicia as sessões abertas: um PWA aberto (no iPhone costuma voltar do segundo plano sem recarregar) segue com o código antigo até recarregar. Por isso:

- Mudanças nas respostas de `api/` devem ser compatíveis com o cliente anterior: acrescente campos, não renomeie nem remova. Para quebrar um contrato, publique primeiro uma versão que aceite os dois formatos e só depois remova o antigo.
- `vite.config.ts` grava `version.json` no build e define `__APP_VERSION__`. `UpdateBanner` compara os dois quando o app volta ao primeiro plano (e a cada 10 minutos) e oferece "Atualizar"; nunca recarrega sozinho para não cortar a música. `public/sw.js` não intercepta `/version.json`.
- `vercel.json` responde 200 com HTML para qualquer arquivo inexistente. Um chunk com hash de um deploy anterior não dá 404: o navegador recebe HTML no lugar de JavaScript. o player do YouTube não é mais um chunk (é um script do YouTube, baixado por `youtubeEngine.preload()` na abertura do app); ao criar outro `import()` dinâmico necessário para tocar, faça um pré-carregamento parecido.


## Login e variáveis do Supabase

O app é fechado por convite (Supabase Auth, código de 6 dígitos por e-mail digitado no próprio app, que funciona no PWA do iPhone; link mágico abriria o Safari e não o app instalado). O código vale 90 s, há espera de 60 s para reenviar e a tela responde igual para e-mail sem convite (`src/utils/loginCode.ts`; o modelo do e-mail está em `supabase/templates/magic-link.html` e é colado à mão no painel; os tempos precisam casar com os do painel). Detalhes em [docs/masters/accounts-and-data.md](docs/masters/accounts-and-data.md). A integração da Vercel prefixa as variáveis com `DATABASE_`: o cliente lê `DATABASE_VITE_SUPABASE_URL` e `DATABASE_VITE_SUPABASE_ANON_KEY` (ou `PUBLISHABLE_KEY`), por isso `vite.config.ts` usa `envPrefix: ['VITE_', 'DATABASE_VITE_']`. Esse prefixo é estreito de propósito: `DATABASE_SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_SUPABASE_JWT_SECRET` e as `DATABASE_POSTGRES_*` não podem entrar no bundle; não alargue o prefixo e confira com `grep` em `dist/` se mexer nisso. Chamadas às rotas `/api` pelo cliente usam `apiFetch` (`src/utils/apiFetch.ts`), que envia o login e, num 401, renova a sessão uma vez antes de deslogar. Nos testes de ponta a ponta o login aponta para um mock (`tests/e2e/supabaseMock.ts`) e o app é construído com `npm run build:e2e` (`.env.e2e`); `stubApi` já entra logado, e `stubApi(page, { signedIn: false })` mostra o login.

## Dados por usuário no aparelho

Favoritos, playlists e escolhas de versão são da conta: leia e grave sempre pelo `storage` de `useAuth()` (chaves sufixadas pelo id do usuário), nunca por `localStorage` direto, e chame `emitUserDataChanged()` depois de salvar para a sincronização enviar a mudança; para reagir a dados vindos da conta, escute `onUserDataApplied` e releia o armazenamento. Dado novo que deva seguir o usuário entre aparelhos entra em `UserDataSnapshot` (os podcasts seguidos, `podcasts`, já entram; a posição dos episódios não, porque muda a cada poucos segundos: tem a própria sincronização em `podcastProgressSync.ts`) (`src/utils/userData.ts`), no diff, no cliente REST e numa migração SQL; o que é do aparelho (cache de início, limite de cache) fica em `localStorage` puro. Nos testes e2e `stubApi` cria um usuário novo por teste (cada um com a própria conta no mock), para testes em paralelo não compartilharem dados.

## Cache de vídeos e cota por usuário

`/api/resolve` passa pelo cache compartilhado (`video_cache`) e pela cota diária (`consume_resolve`) antes de gastar uma busca do YouTube; as regras ficam em `api/_resolveEndpoint.ts`, usadas pela função da Vercel e pelo `server.ts`. O servidor fala com o banco com `DATABASE_SUPABASE_SERVICE_ROLE_KEY` (só variável de ambiente do servidor; nunca em variável com prefixo `VITE_`/`DATABASE_VITE_`, nunca no repositório). Sem ela a rota funciona como antes (sem cache nem limite). Ao mudar o contrato da rota, só acrescente campos (clientes antigos continuam abertos). Migrações novas entram como `0003_*.sql` etc. e o teste de `tests/db/` carrega todas em ordem.

## Histórico de reprodução

O histórico não passa pelo `UserDataSnapshot`: só cresce, então cada reprodução entra numa fila de envio (`recordPlay` em `src/utils/playHistory.ts`) e `PlayHistorySync` a envia e lê a lista da conta. Quem conta a reprodução é `PlayedCounter`, alimentado pelo relógio do player em `AudioContext` (nos dois caminhos: áudio nativo e player oculto); mexer em como o relógio chega lá exige conferir o histórico nos testes e2e (`tests/e2e/history.spec.ts` usa faixas de 4 s com áudio de verdade, silencioso, via `stubApi(page, { shortTracks: true })`). Chamadas REST ao Supabase com o token do usuário usam `createRestCaller` (`src/utils/supabaseRest.ts`).

## Rastreabilidade dos logs

Toda linha de log escrita durante um pedido começa com `rid=` (o pedido), `sid=` (a sessão do app no aparelho), `uid=` (o id da conta, depois do login) e `route=` (`api/_trace.ts`; o `guard` inicia o rastro e `installTraceLogging` põe a etiqueta em `console.log/info/warn/error`). O app gera `sid` (uma abertura) e `rid` (um pedido) em `src/utils/trace.ts` e os envia em `X-Session-Id` e `X-Request-Id` pelo `apiFetch`, que também registra `[Net] <status> rid=… sid=…` quando uma chamada falha; o servidor devolve `X-Request-Id`. Erros que o app não tratou (`window.onerror`, promessas rejeitadas e a `ErrorBoundary`) vão para `POST /api/report` (sem exigir login: o erro pode estar na tela de login) e viram `[Client] kind=… v=… mode=pwa|browser ua=… msg=… stack=… recent=…`, com o fim do log de reprodução. O código da sessão aparece na tela de erro e no relatório de Ajustes > Ajuda e sobre > Diagnóstico: com ele se acha tudo no log da Vercel (`sid=<código>`). Nunca ponha e-mail, token ou chave num log (`scrub`); o id da conta inteiro é aceito (decisão do usuário, 2026-10-28). Ao criar uma rota, use `guard` (já inicia o rastro) e não crie outro formato de linha. Detalhes e invariantes (`INV-OBS-01` a `03`) em [docs/masters/accounts-and-data.md](docs/masters/accounts-and-data.md).

## Falhas de login: 401 e 503

`api/_auth.ts` separa o que é do usuário (401: sem token, sessão inválida) do que é do servidor (503: login não configurado, chave pública recusada, Supabase fora do ar). Mantenha essa separação: o cliente (`apiFetch`) encerra a sessão só num 401, então um erro de configuração que virasse 401 deslogaria todo mundo. Toda recusa vai para o log com `[Auth] <status> <código> (<detalhe>) <método> <caminho>` e nunca com token, chave ou e-mail; ao criar um novo tipo de recusa, dê um `code` e um `detail`, e um teste em `tests/api/auth.test.ts`.

## Verificação da configuração

A configuração de que o app depende é verificada por `api/_config.ts` ao iniciar (log `[Config] …`), em `/api/health` (`?deep=1` consulta o Supabase), no CI (`scripts/check-bundle.mjs`: segredos de mentira não podem ir ao `dist/`) e depois de cada deploy de produção (`.github/workflows/post-deploy.yml` -> `scripts/check-deploy.mjs`). A resposta de `/api/health` é pública: só ids e níveis, nunca nomes de variáveis nem valores; os nomes vão só para o log. Ao criar uma variável de ambiente, declare-a em `.env.example` e em `DOCUMENTED_VARS` de `tests/config.test.ts` (o teste reprova variável não declarada); se algo depender dela, acrescente a verificação e a linha da tabela em [docs/masters/accounts-and-data.md](docs/masters/accounts-and-data.md).

## Início da reprodução (toque, segundo plano)

No iPhone um áudio só começa por causa de um toque e logo depois dele: nada que fique entre o toque e o `play()` pode esperar a rede sem um plano. Mantenha: o desbloqueio do elemento de áudio no toque (`unlockAudioElement` em `playTrack`), o vigia de início (`expectPlayback`/`playbackStarted`/`engineReady` em `AudioContext`: a tela não pode mostrar "tocando" sem som) e o `apiFetch` sem esperas no caminho do toque (token em memória; não chame `getSession()` ali). As funções da Vercel ficam em `gru1` (`vercel.json`), perto do banco: não mude a região sem medir o `/api/resolve`. Todo toque que inicia música (faixa, rádio, rádio ao vivo, ▶) chama `primeInTap` em `AudioContext` (desbloqueia o áudio e cria o player antes de qualquer espera de rede); um caminho novo de início precisa fazer o mesmo. O player oculto do YouTube é criado assim que o app abre (`youtubeEngine.preload()` e `prime('abertura')` em `App`, sem espera: um toque 1 s depois da abertura chegou antes dos 2 s antigos e falhou, relatório de 2026-10-28) ou, se ainda não existir, no toque (`youtubeEngine.prime()`), para estar pronto quando o toque chegar, e é um só pela sessão: as faixas seguintes entram nele por `loadVideoById`, sem novo iframe. Faixa de vídeo ainda desconhecido: sem prévia como ponte (decisão do usuário, 2026-10-28). O botão de reproduzir mostra carregamento (`PlaybackIcon`: anel animado, sem texto, `aria-busy`) de `isBuffering` até o som começar de verdade (`playbackStarted`) ou o vigia desistir, e a faixa completa começa pelo player do YouTube, que tenta de novo sozinho (nada de botão: INV-PLAY-07 a 11). A prévia só toca quando não há faixa completa (sem vídeo, cota do dia acabada) ou ela falhou. Evidência do aparelho (2026-10-27, app instalado, relatório do Diagnóstico): a faixa começou sozinha quando o vídeo já era conhecido e o player já estava pronto no toque (`loadVideoById` dentro do toque); falhou quando o player ainda carregava ou a busca passava de ~1 s.  A tentativa de liberar o player com um vídeo-reserva mudo no toque (`unlock`, PR #58) foi retirada (2026-10-28) e **refeita em seguida** (`youtubeEngine.unlockPlayback()` em `primeInTap`, só para faixa de vídeo ainda desconhecido e com o player parado, em todo toque; INV-PLAY-10): os relatórios do aparelho mostraram que um vídeo carregado depois da busca, fora do toque, nem chega a carregar; é hipótese até o T26. Prévia tocando ao lado do player (PRs #56 a #62) também foi retirada: a cada tentativa de iniciar um vídeo que o iOS recusava, o som da prévia era tirado. Faixa completa = player oculto do YouTube: no T04 (2026-10-25) ela seguiu tocando no Edge com a tela bloqueada e parou no app instalado (PWA), mas **o T04 não se reproduz mais** (T32, 2026-11-02): o laboratório e o app pausaram o vídeo no Edge tanto ao trocar de app quanto com a tela bloqueada (o iOS pode ter mudado; versão real não conferida), e no app instalado nada o manteve tocando; só o áudio nativo (rádios, podcasts) segue. Ver a [matriz](docs/specs/current/compatibility-matrix.spec.md). Ao investigar "parou em segundo plano" ou "não toca no primeiro toque", primeiro descubra se é o PWA ou o navegador (o PWA não tem barra de endereço). O que acontece em cada início vai para `logPlayback` (Ajustes > Ajuda e sobre > Diagnóstico); ao mexer nesse fluxo, registre os novos passos ali. Detalhes em [docs/masters/music-integrations.md](docs/masters/music-integrations.md).

## Prévia do Deezer vence em 15 minutos

O link de prévia do Deezer é assinado (`hdnea=exp=…`) e para de funcionar cerca de 15 minutos depois de a lista ser feita, enquanto o feed fica em cache por horas (CDN e aparelho). Por isso `playPreview` renova o link antes de tocar um vencido (`GET /api/search?preview=deezer-<id>`, INV-PREV-01 a 03). Ao criar um caminho que toque uma prévia, passe por ele (ou por `isPreviewStale`) em vez de usar `track.sources.previewUrl` direto. `apiFetch` não espera a biblioteca de sessão mais de 2,5 s (ela pode travar no iOS depois do app ficar fora) e nunca encerra a sessão por demora, só por um 401 do servidor.

## Vídeo conhecido antes do toque

Tocar uma faixa não deve esperar a rede quando o vídeo já é conhecido: `resolveFullTrack` responde na hora com o que o aparelho guarda (`ResolvedStore`) e `prefetchResolved` (carrosséis, listas e a fila) pergunta em lote ao cache compartilhado (`POST /api/resolve` com `lookup`, que nunca busca nem gasta cota). Ao criar uma lista ou carrossel de faixas novo, chame `prefetchResolved`; ao mexer no cache do servidor, mantenha as duas chaves (id do catálogo e música, `cacheKeysFor`) e a denúncia que limpa as duas. A única coisa que gasta busca do YouTube é a resolução de uma faixa que ninguém tocou: no toque, ou antes dele pela pré-resolução (`warmResolve`, `GET /api/resolve?warm=1`, `src/utils/warmResolve.ts`), que procura em tempo ocioso o vídeo das 2 próximas da fila e das 2 primeiras de cada cartão personalizado. (Desligada por padrão desde 2026-10-29; religa-se com `VITE_WARM_RESOLVE=1` no build.) Ela divide o mesmo total diário dos toques, mas só até `dailyLimit - WARM_RESERVE` (a parte restante fica para os toques; INV-PLAY-14); ao criar um novo ponto de pré-resolução, passe por `warmResolve` e não por `resolveFullTrack`.

## Cota do YouTube esgotada: disjuntor

Quando a cota diária da YouTube Data API acaba, o primeiro erro `quotaExceeded` abre um disjuntor (`api/_youtubeBreaker.ts`, tabela `service_state` da migração `0003`, compartilhado entre as instâncias): a busca oficial para até a meia-noite do Pacífico, e as buscas seguintes vão direto à busca web (`via web-api-suspended`). A pré-resolução fica desligada enquanto isso e a resposta de `/api/resolve` traz `youtube: 'suspended'`. Ele nunca impede a busca e falha aberto (sem banco ou sem a tabela vale só na instância). Com o limite diário de faixas novas da pessoa esgotado, a fila pula as faixas sem vídeo e prefere as de vídeo conhecido (`src/utils/smartQueue.ts`, `origin: 'queue'` em `loadAndPlayTrack`, INV-PLAY-16); uma faixa tocada com o dedo (`origin: 'tap'`) nunca é pulada: um novo caminho que avance a fila deve chamar `loadAndPlayTrack` com `'queue'`. Ao tratar um novo tipo de falha da reprodução ou da busca, acrescente a linha ao "Mapa de falhas da reprodução" do [master de integrações](docs/masters/music-integrations.md) (INV-PLAY-15). A migração `0003_service_state.sql` é aplicada à mão no painel do Supabase (SQL Editor), como as anteriores.

## Triagem: relato de problema ou "regressão"

Antes de dizer que algo regrediu (ou que "não tem como resolver"), nesta ordem:

1. **Ambiente:** é o app instalado (PWA, sem barra de endereço) ou o navegador? Qual versão do app? O relatório de Ajustes > Ajuda e sobre > Diagnóstico de reprodução abre com isso (versão, `APP INSTALADO (PWA)` ou `NAVEGADOR`, sistema e navegador): peça-o inteiro.
2. **Matriz:** a linha da [matriz de compatibilidade](docs/specs/current/compatibility-matrix.spec.md) para essa capacidade e esse ambiente diz ✅, ❌ ou ⬜? ❌ já conhecido é limite, não regressão; ✅ que agora falha é regressão, e o PR suspeito entra na observação da linha.
3. **Roteiro e histórico:** o item do [roteiro de validação](docs/specs/current/validation-checklist.spec.md) tem resultado registrado? O que mudou nos arquivos da capacidade desde então (`git log -- <arquivos>`)?
4. **Evidência antes de afirmar:** não escreva "o iPhone sempre faz X" ou "não há como evitar" sem uma linha da matriz ou um teste que o prove; diga "hipótese" quando for suposição. Ao confirmar ou desmentir algo no aparelho, atualize a matriz no mesmo dia.
5. **Regra dos invariantes:** cada master lista invariantes (`INV-…`) e `tests/docs.test.ts` exige um teste que cite cada um. Ao criar ou mudar uma regra que não pode quebrar, dê-lhe um id no master e ponha o id no título do teste que a garante.

## Painel de administrador

Em Ajustes, a categoria "Administração" só aparece para quem está em `ADMIN_EMAILS` (variável de servidor na Vercel, e-mails separados por vírgula, sem diferenciar maiúsculas); a decisão é do servidor (`isAdminUser` em `api/_adminEndpoint.ts`, rota `api/admin`): `?me=1` diz ao app se mostra a linha e os dados (disjuntor do YouTube, buscas do dia, uso por pessoa com e-mail, tamanho do cache, verificação da configuração) saem só para o admin (403 para os demais, sem corpo útil). Nunca ponha esses dados em log nem em resposta pública (INV-ADMIN-01 e 02, em [docs/masters/accounts-and-data.md](docs/masters/accounts-and-data.md)). Ao incluir uma informação nova no painel, ela entra no corpo de `adminEndpoint` e na tela `AdminPanel`; ao criar uma ação que altera algo, ela também passa por `isAdminUser`.

## Podcasts

Episódios de podcast tocam pelo `<audio>` nativo, direto do arquivo `<enclosure>` do feed RSS do programa (nunca pelo YouTube, sem busca de vídeo nem cota). Um episódio é um `Track` com `podcast` preenchido e `sources.localUrl` (`episodeToTrack` em `src/utils/podcastTrack.ts`); o que muda no player e no contexto de áudio passa por `isPodcastTrack`: retomar da posição guardada, velocidade, 15 s para trás e 30 para a frente, próximo e anterior que seguem a lista sem repetir, e ficar fora do histórico (`PlayedCounter`). O servidor só lê o feed que o iTunes informa para o `id` numérico do programa e só se o endereço for público (`isPublicFeedUrl` em `api/_podcasts.ts`); nunca aceite um endereço de feed vindo do cliente. As rotas ficam em `api/search` (`?podcasts=` e `?podcast=`), para não criar outra função da Vercel. Seguir programas e a posição dos episódios usam as tabelas da migração `0004_podcasts.sql`, aplicada à mão no SQL Editor do Supabase como as anteriores; sem ela o app segue funcionando e só deixa de sincronizar (INV-POD-06 e 07). Detalhes e invariantes (`INV-POD-01` a `07`) em [docs/masters/music-integrations.md](docs/masters/music-integrations.md).
