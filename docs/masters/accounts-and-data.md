# Master: contas e dados por usuário

## Propósito e autoridade

Descreve como o app separa o contexto de cada pessoa (login, favoritos, playlists, escolhas de versão, histórico) e como limita o uso das integrações por usuário. O desenho do banco e suas garantias estão no satélite abaixo; este master registra o estado e as decisões.

## Estado

- Banco (Supabase, região São Paulo): schema, RLS, limites e função de cota em `supabase/migrations/0001_init.sql`, validados por `tests/db/schema.test.ts` (PGlite). **Implementado em 2026-10-26.**
- Login por convite e proteção das rotas pelo token: implementado em 2026-10-26 (etapa 1).
- Favoritos, playlists e escolhas de versão por conta, com migração dos dados do aparelho: implementado em 2026-10-26 (etapa 2).
- Cache compartilhado de vídeos e cota diária de faixas novas por pessoa: implementado em 2026-10-26 (etapa 3); contrato em [Contratos](../specs/current/music-integration-contracts.spec.md).
- Histórico de reprodução por conta, com tela "Reproduzidas recentemente" na Biblioteca: implementado em 2026-10-26 (etapa 4). As quatro etapas planejadas estão concluídas.
- Rastreabilidade dos logs (`rid`, `sid`, `uid`) e relatório de erros do app (`POST /api/report`): implementada em 2026-10-28 (PR #75); falta validar nos logs da Vercel (T20).
- Tela de login sem WebGL no Android (`INV-AUTH-05`, PR #76): implementada em 2026-10-28; a causa da tela preta no Redmi é hipótese e falta o retorno da pessoa.
- Playlists compartilhadas, só o banco (`supabase/migrations/0008_shared_playlists.sql`, COLAB-1): implementado em 2026-12-24, validado com PGlite; as migrações 0007 a 0009 já estão aplicadas no Supabase.
- Playlists colaborativas, convidar, aceitar e recusar (COLAB-3): interface implementada no branch `feat/COLAB-3`, testada no Chromium com o Supabase de mentira; faltam editar a duas (COLAB-4) e remover, sair e excluir (COLAB-5), e por isso não vai à `main` ainda.
- Perfil com nome, código de 4 dígitos e foto (`supabase/migrations/0009_profiles.sql`, Ajustes > Editar perfil, COLAB-2): implementado em 2026-12-24, validado com PGlite e no Chromium; falta aplicar no Supabase e testar no iPhone.

## Decisões

- Acesso só por convite: cadastro aberto desligado no Supabase (Authentication > Sign In / Providers > Email > "Allow new users to sign up" desligado); o app pede o código com `shouldCreateUser: false`. O convite é criar o usuário no painel (Authentication > Users > Add user, com e-mail confirmado).
- Código digitado, não link mágico: no iPhone o link abriria o Safari, cuja sessão é separada do app instalado. O modelo de e-mail "Magic link" (Authentication > Emails > Templates) precisa mostrar `{{ .Token }}` e não ter link: o texto pronto, em português, está em `supabase/templates/magic-link.html` (assunto "Seu código de acesso ao AuraStream").
- O servidor valida o token chamando o Supabase (`api/_auth.ts`), sem usar o `JWT_SECRET`. Sem as variáveis, o login fica desligado localmente; na Vercel a API recusa (503) em vez de abrir.
- Respostas cacheadas pela borda da Vercel (`s-maxage`) podem ser servidas sem passar pela função; só trazem dados públicos do catálogo e não gastam a cota do YouTube.
- O e-mail padrão do Supabase pode só entregar a membros da equipe do projeto e ter limite baixo de envios (não verificado); para convidados externos, configurar SMTP próprio.
- Chaves públicas (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`) vão para o cliente. `SUPABASE_SERVICE_ROLE_KEY` e a senha do banco ficam só nas variáveis de ambiente da Vercel, nunca no repositório nem em conversas.
- A cota é de "faixas novas" por dia (resoluções de vídeo, que gastam a YouTube Data API), não de horas de reprodução: tocar não passa pelo servidor.

## Histórico de reprodução (etapa 4)

- Uma faixa entra no histórico depois de ouvida o bastante: 25 s de escuta real, ou metade dela se for mais curta (`src/utils/playedCounter.ts`). Pular para a frente não conta, pausar não custa nada, e repetir a faixa conta de novo. Rádios ao vivo ficam de fora.
- O histórico só cresce (a conta guarda as últimas 500, um gatilho apaga as mais antigas), por isso não usa o motor de favoritos: cada reprodução vai para uma fila de envio no armazenamento do aparelho (`aurastream_play_history_outbox`) e é enviada em lote; sem conexão, a fila espera e nada se perde. Ao abrir, ao voltar ao primeiro plano e quando a conexão volta, a fila é enviada e a lista da conta é lida (assim as reproduções de outro aparelho aparecem). Uma reprodução que a conta recusa de vez é descartada para não travar as demais (`src/utils/playHistorySync.ts`).
- A tela "Reproduzidas recentemente" mostra cada faixa uma vez, a mais recente primeiro; "Limpar histórico" apaga na hora no aparelho e deixa um pedido para a conta, que vale em todos os aparelhos.
- Não faz parte do histórico: busca, favoritos e playlists (esses são da conta por outro caminho), nem o tempo total ouvido.

## Verificação da configuração (pipeline e inicialização)

- **INV-CONFIG-01:** a chave do Gemini é verificada pela presença e pelo conteúdo, nunca pelo uso: ausente, vazia ou com o valor de exemplo (`MY_…`) dá aviso `gemini-key` (o gerador de reserva responde); uma chave qualquer dá `ok`. Não é erro, e a chave não é testada contra a API do Gemini. Origem: a funcionalidade de playlists inteligentes passou a depender da variável (2026-11-08).

Tudo que o app precisa do ambiente é verificado em quatro momentos, pelo mesmo código (`api/_config.ts`):

1. **Ao iniciar** (a primeira chamada de cada instância na Vercel, ou o `server.ts` subindo): linhas `[Config] ✅|⚠️|❌ <id>: <mensagem>` no log, só em produção (ou com `CONFIG_REPORT=1`). As mensagens dizem o que falta pelo **nome** da variável, nunca pelo valor. Depois do resumo das variáveis vem o dos serviços, quando o Supabase responde, **exceto na Vercel**: lá a partida não consulta o Supabase (a consulta em segundo plano era congelada entre pedidos e virava um aviso falso "Sem resposta do Supabase" em partidas a frio, com tudo funcionando) e o log diz que os serviços são conferidos por `/api/health?deep=1`, que o pós-deploy chama.
2. **`/api/health`**: `config` (o que se vê só pelas variáveis) e, com `?deep=1`, `services` (o que o Supabase responde: chave pública aceita, cadastro aberto desligado, login por e-mail ligado, chave de serviço aceita, tabelas e funções das migrações presentes). A resposta é pública, então traz só `id` e nível dos problemas, sem nomes de variáveis nem valores; a consulta aos serviços é lembrada por 5 minutos e não escreve nada.
3. **No CI** (`.github/workflows/ci.yml`): o build roda com segredos de mentira e `scripts/check-bundle.mjs` reprova se algum chegou ao `dist/` ou se as configurações públicas não chegaram; `tests/config.test.ts` reprova se o código ler uma variável de ambiente que ninguém declarou (sistema ou documentada em `.env.example`).
4. **Depois de cada deploy de produção** (`.github/workflows/post-deploy.yml`, evento de deploy da Vercel; também manual): `scripts/check-deploy.mjs` pede `/api/health?deep=1` ao app no ar e reprova se houver erro, anotando cada id. O deploy já está no ar quando isso roda: o X vermelho significa "corrija a configuração". Não dá para saber por aqui se o SMTP envia (só um login de verdade mostra).

| id | nível | o que significa e o que fazer |
| --- | --- | --- |
| `login-url` | erro | Falta a URL do projeto Supabase (`DATABASE_SUPABASE_URL`) ou ela tem formato estranho. |
| `login-key` | erro | Falta a chave pública (`DATABASE_VITE_SUPABASE_ANON_KEY`) ou foi colocada a de serviço no lugar. |
| `login-client` | erro | O build não leva o login ao navegador: faltam as variáveis `DATABASE_VITE_*` na hora do build; sem elas o app abre sem tela de login. Defina e faça um novo deploy. |
| `login-project-match` | erro | A URL do navegador e a do servidor são de projetos diferentes. |
| `service-key` | aviso/erro | Falta a chave de serviço (`DATABASE_SUPABASE_SERVICE_ROLE_KEY`): cache e cota desligados; ou é a chave pública. |
| `service-key-differs` | erro | A chave pública e a de serviço são a mesma. |
| `service-key-public` | erro | A chave de serviço também está numa variável que vai ao navegador (`VITE_*`/`DATABASE_VITE_*`): remova e gere uma nova no Supabase. |
| `youtube-key` | aviso | Falta `YOUTUBE_API_KEY`: a busca de vídeo usa a busca web não oficial. |
| `daily-limit` | aviso | `DAILY_NEW_TRACKS` não é um inteiro maior que 0; vale o padrão (30). |
| `gemini-key` | aviso | Falta `GEMINI_API_KEY` (ou está vazia, ou com o valor de exemplo `MY_…` do `.env.example`): as playlists inteligentes usam o gerador de reserva, menos preciso. Não é erro: a funcionalidade continua. A chave não é testada contra o Gemini (isso gastaria uso a cada verificação). |
| `auth-settings` | erro/aviso | O Supabase recusou a chave pública (de outro projeto?) ou não respondeu. |
| `signup-open` | erro | O cadastro aberto está ligado: desligue em Authentication > Sign In / Providers. |
| `email-login` | erro | O login por e-mail está desligado no Supabase. |
| `service-key-valid` | erro/aviso | O Supabase recusou a chave de serviço ou o banco não respondeu. |
| `migrations-podcasts` | aviso | Faltam `podcast_follows` ou `podcast_progress`: rode `supabase/migrations/0004_podcasts.sql` no SQL Editor; sem ela seguir podcasts e a posição dos episódios não sincronizam (o resto do app não é afetado). |
| `migrations-app-days` | aviso | Falta `app_days`: rode `supabase/migrations/0005_app_days.sql` no SQL Editor; sem ela o painel de administrador não mostra o uso diário (INV-ADMIN-03); o resto do app segue igual. |
| `migrations-app-feedback` | aviso | Falta `app_feedback`: rode `supabase/migrations/0006_app_feedback.sql` no SQL Editor; sem ela o feedback dos usuários não é gravado (INV-FB-01); o resto do app segue igual. |
| `migrations-shared-playlists` | aviso | Falta `shared_playlists` ou `shared_playlist_tracks`: rode `supabase/migrations/0008_shared_playlists.sql` no SQL Editor; sem ela não há playlists colaborativas (INV-COLAB-01); o resto do app segue igual. |
| `migrations-profiles` | aviso | Falta `profiles`: rode `supabase/migrations/0009_profiles.sql` no SQL Editor; sem ela o perfil (nome e foto) aparece indisponível (INV-PROF-01); o resto do app segue igual. |
| `migrations` | erro | Faltam tabelas ou funções: rode as migrações de `supabase/migrations/` no SQL Editor (a mensagem do log diz quais). |

Variável nova no código: declare-a em `.env.example` e em `DOCUMENTED_VARS` de `tests/config.test.ts`; se ela for exigida para algo funcionar, acrescente a verificação em `api/_config.ts` com um id novo e uma linha nesta tabela.

## Diagnóstico do login (logs e erros)

- O servidor registra o motivo de cada recusa de login, sem token nem chave: `[Auth] 401 no_token GET /api/feed`, `[Auth] 401 invalid_session (HTTP 403 session_not_found...)`, `[Auth] 503 server_key_rejected (...)`, `[Auth] 503 login_not_configured (falta: ...)`, `[Auth] 503 auth_unavailable (...)`. Na primeira chamada de cada instância ele descreve a configuração: o projeto (host) e os **nomes** das variáveis em uso, nunca os valores. As respostas levam `code` com o mesmo motivo (campo a mais, compatível com clientes antigos).
- 401 quer dizer "entre de novo"; 503 quer dizer "o servidor não sabe": uma chave pública errada no servidor, ou o Supabase fora do ar, vira 503 e **não** desloga ninguém (antes, a chave errada derrubava todos os usuários em laço). Quando o app encerra a sessão, a tela de login diz o motivo ("Sua sessão terminou ou o acesso foi retirado").
- `/api/health` informa `login` (o servidor tem as variáveis do Supabase) e `cache` (tem a chave de serviço do cache e da cota); é o primeiro lugar a olhar depois de mudar variáveis na Vercel.
- No pedido de código, o console do navegador (inspetor do Safari) registra `[Login] pedido de código recusado: status=… code=…`, sem e-mail nem código, e a tela distingue: sem conexão, e-mail inválido, o servidor não conseguiu enviar o e-mail (SMTP errado ou recusado pelo provedor), os três limites de envio e código incorreto ou expirado.

## Rastreabilidade dos logs (2026-10-28)

Objetivo: ligar um problema relatado a uma pessoa e a um fluxo, nos logs da Vercel, sem pedir que a pessoa cole nada (ela pode nem conseguir abrir o app, como a tela preta no Android Redmi).

- **Etiqueta em toda linha do pedido:** `rid=<pedido> sid=<sessão do app> uid=<id da conta> route=<endpoint>`. Quem faz: `api/_trace.ts` (contexto por pedido com `AsyncLocalStorage` e `console` embrulhado por `installTraceLogging`), iniciado no `guard`/`authorizeRequest` (as rotas e o `server.ts`). Para seguir um fluxo (tocar uma faixa: `/api/resolve`, cota, cache), filtre por `sid=` ou `uid=`; para um pedido só, por `rid=`.
- **Do lado do app:** `src/utils/trace.ts` cria `sessionId` (uma abertura) e `newRequestId()` (um pedido); o `apiFetch` os manda em `X-Session-Id` e `X-Request-Id` e registra `[Net] <status> rid=… sid=…` quando falha. O servidor devolve `X-Request-Id`.
- **Erros do aparelho:** `window.onerror`, `unhandledrejection` e a `ErrorBoundary` (que também mostra "Algo deu errado", o código da sessão e "Recarregar", no lugar da tela preta) chamam `reportClientError` (`src/utils/errorReporter.ts`): até 5 por abertura, sem repetir, ignorando ruído (`Script error.`, `ResizeObserver`, abortos). Vão para `POST /api/report` (`api/report.ts`, 8ª função da Vercel; exige mesma origem e limite de 20 por minuto, mas **não** exige login) e viram uma linha `[Client] kind=… v=… mode=pwa|browser ua=… path=… msg=… stack=… recent=…`, com `recent` = as últimas 8 linhas do log de reprodução. Com o login enviado, a linha leva o `uid`.
- **Código da sessão:** aparece na tela de erro e na primeira linha do relatório de Ajustes > Diagnóstico (`sessão <código>`); com ele se acha o resto no log (`sid=<código>`).
- **Privacidade (decisão do usuário, 2026-10-28):** o id da conta inteiro vai para o log (não o e-mail). Retenção de logs da Vercel no plano gratuito é curta; este registro serve para investigar, não para auditar. Nada de e-mail, token ou chave: `scrub` troca por `[e-mail]`, `[token]` e `[segredo]` e deixa tudo em uma linha.

## Código por e-mail: validade, reenvio e abuso

- O código vale 90 s e um novo só pode ser pedido 60 s depois (`CODE_TTL_MS` e `RESEND_COOLDOWN_MS` em `src/utils/loginCode.ts`). Quem de fato expira o código e recusa pedidos cedo demais é o Supabase, por endereço e por rede, então um script que ignore a tela não passa; a tela só mostra a contagem (e a lembra ao recarregar a página).
- Quando o servidor recusa o pedido, a tela diz qual dos três limites foi (`describeRateLimit`): o mesmo e-mail pediu cedo demais (com os segundos a esperar), os e-mails por hora do projeto acabaram (não é culpa de quem pediu e pode durar até uma hora; a saída é SMTP próprio) ou a rede fez pedidos demais.
- Ajustes no painel do Supabase que sustentam isso (os nomes podem variar; confira no painel): Authentication > Sign In / Providers > Email: "Email OTP Expiration" = 90 (segundos) e "Email OTP Length" = 6; intervalo mínimo entre e-mails para o mesmo usuário = 60 s; Authentication > Rate Limits: limites de envio de e-mails por hora, de pedidos de código e de verificações por rede a cada 5 minutos, em valores baixos para um grupo pequeno.
- Sem bloqueio universal: o intervalo mínimo é por usuário e os limites de pedido e de verificação são por rede; errar o código ou pedir demais trava só quem errou. O único teto compartilhado é o de e-mails por hora do projeto (e do provedor de SMTP): quem soubesse o e-mail de um convidado poderia gastá-lo e atrasar o código dos demais. Por isso, mantenha o teto por hora baixo mas folgado para o grupo e use SMTP próprio com limite próprio; endereço sem convite não envia nada (o Supabase recusa), e a tela responde igual para ele, para não revelar quem tem convite.
- Não implementado de propósito: um controle próprio no servidor. Se o grupo crescer ou houver abuso, o passo seguinte é uma rota que cobre pedido de código com limite por e-mail no banco, sem passar pela rede compartilhada do Supabase.

## Cota e cache (etapa 3)

- Cada pessoa traz até 30 faixas novas por dia (`DAILY_NEW_TRACKS` na Vercel muda o número): uma "faixa nova" é uma que ninguém tocou antes no app, porque só ela gasta uma busca da YouTube Data API (≈100 por dia no app inteiro). Faixa já resolvida por qualquer pessoa vem do cache compartilhado e não conta. Tocar não passa pelo servidor e não tem limite de horas.
- Com a cota acabada o servidor procura a faixa pela busca web, que não gasta cota (INV-PLAY-19), e o app só toca a prévia de 30 s e avisa quando essa busca também não acha; o contador aparece em Ajustes. O dia vira à meia-noite de São Paulo.
- O servidor usa `DATABASE_SUPABASE_SERVICE_ROLE_KEY` (segredo, só na Vercel) para o cache e a cota; o navegador nunca a recebe.
- Ajuste fino: com 3 pessoas, 3 x 30 = 90 cabe nas ≈100 buscas diárias; ao convidar mais gente, baixe `DAILY_NEW_TRACKS` ou peça aumento de cota ao Google.

## Dados por conta (etapa 2)

- O aparelho trabalha sempre na própria cópia, no `localStorage` com as chaves sufixadas pelo id do usuário (`src/utils/scopedStorage.ts`): instantâneo, funciona offline, e duas pessoas no mesmo aparelho nunca se misturam. A conta (Supabase, tabelas com RLS) é a cópia durável e a ponte entre aparelhos.
- `src/utils/userDataSync.ts` sincroniza, sem função serverless: o cliente fala com a API REST do Supabase com o token do usuário (`userDataRemote.ts`) e as políticas de RLS garantem o isolamento. Envia só a diferença (`diffSnapshots`), com espera de 0,8 s para agrupar mudanças.
- Quem vence quando divergem: a conta, exceto se o aparelho tem alterações ainda não enviadas. Essas ficam marcadas no armazenamento (`aurastream_sync_pending`) no instante da mudança, para sobreviver a fechar o app, e vencem na próxima sincronização. Alterações feitas enquanto a conta é lida também não são sobrescritas.
- Primeiro login num aparelho com dados de antes das contas: quem entra primeiro leva os dados (as chaves antigas são apagadas, ninguém mais herda) e eles são mesclados com a conta; ids de playlist antigos que não eram uuid ganham um uuid.
- A sincronização roda ao abrir, ao voltar ao primeiro plano (no máximo a cada 30 s) e ao voltar a conexão. Uma recusa definitiva da conta (por exemplo, um limite) devolve ao aparelho o estado da conta.
- Os contextos não conhecem a sincronização: avisam `emitUserDataChanged()` depois de salvar e releem o armazenamento em `onUserDataApplied` (`src/utils/userDataEvents.ts`). "Limpar cache" não apaga mais favoritos: eles são da conta.
- Downloads offline: **retirados em 2026-10-28** (o botão guardava só a prévia de 30 s). `purgeLegacyDownloads` remove, uma vez por aparelho, o áudio guardado e as listas de todas as pessoas (INV-UI-03 no master de design).
- Não sincronizado, de propósito: a lista de início salva e o limite de cache (do aparelho).

## Invariantes de contas e dados (não quebre)

Cada invariante tem um id e pelo menos um teste que o cita pelo id (`tests/docs.test.ts` confere). O que vale em cada ambiente está na [matriz de compatibilidade](../specs/current/compatibility-matrix.spec.md).

- **INV-AUTH-01:** 401 é só do usuário (sem token, sessão inválida); erro do servidor (login não configurado, chave pública recusada, Supabase fora do ar) é 503 e nunca desloga ninguém.
- **INV-AUTH-02:** nenhum segredo (chave de serviço, segredo do JWT, senha do banco) chega ao pacote do navegador.
- **INV-AUTH-03:** a resposta pública de `/api/health` traz só ids e níveis, nunca nomes de variáveis nem valores.
- **INV-AUTH-04:** a tela de login responde igual para um e-mail com e sem convite.
- **INV-AUTH-05:** no Android a tela de login não usa WebGL (só o brilho em CSS, sem `<canvas>`); no iPhone e no computador o fundo animado continua, e a perda do contexto WebGL (ou a falta dele) derruba o canvas e deixa o brilho em CSS, nunca uma camada preta. Origem: uma pessoa com Redmi (Chrome) viu a tela toda preta ao pedir o código; **hipótese** (não reproduzida) de que a mistura de camadas (`mix-blend-screen` sobre WebGL, sob um cartão com `backdrop-filter`) quebra a GPU de aparelhos de entrada.
- **INV-CFG-01:** na Vercel a partida da função não consulta o Supabase (os serviços são conferidos por `/api/health?deep=1`); onde o processo é de longa duração (`server.ts`), a consulta ao subir continua.
- **INV-OBS-01:** toda linha de log escrita durante um pedido de `api/` começa com `rid=`, `sid=` (quando o app mandou), `uid=` (depois do login) e `route=`, e a resposta devolve `X-Request-Id`; ids de formato estranho vindos do cliente são trocados.
- **INV-OBS-02:** o relatório de erro do app (`POST /api/report`) aceita só tipos conhecidos, vira uma única linha cortada e nunca leva e-mail, token ou chave; não exige login, mas respeita a origem e o limite por endereço.
- **INV-OBS-03:** o app reporta no máximo 5 erros por abertura, sem repetir o mesmo, e ignora ruído que não dá para agir.
- **INV-OBS-04:** um aviso do Node (`process.emitWarning`, como o `DEP0169` de `url.parse`) vira uma linha `[Node]` de nível `warn`, com o lugar da chamada; não sai como linha crua no stderr, que a plataforma registra como erro. Nada é escondido: quem procura a origem lê a linha (`api/_trace.ts`).
- **INV-ADMIN-01:** o painel de administrador é do servidor, não da tela: é admin quem tem o e-mail em `ADMIN_EMAILS` (separados por vírgula, sem diferenciar maiúsculas); sem a variável, ou sem e-mail na conta, ninguém é. `GET /api/admin?me=1` responde `{ admin }` a qualquer pessoa logada (o app mostra ou esconde a linha "Administração" em Ajustes); `GET /api/admin` responde os dados só ao admin e `403` com `{ error }` sem mais nada aos demais.
- **INV-ADMIN-02:** os dados do painel são: estado da busca do YouTube (`normal` ou `suspended`, com motivo e prazo), buscas feitas hoje e o teto em unidades de cota (cada busca oficial custa 100; parte pode ter ido à busca web, por isso é um máximo), faixas novas de hoje por pessoa (com e-mail, da API admin do Supabase), quantas contas existem, tamanho do cache compartilhado e a verificação da configuração (estática e profunda). Cada parte que falha vira `null`/ausente sem derrubar o resto, e a resposta é `private, no-store`. E-mails de contas nunca vão para log.
- **INV-ADMIN-03:** o uso diário é uma linha por pessoa e por dia (dia de São Paulo) em `app_days` (`supabase/migrations/0005_app_days.sql`), gravada pelo próprio app ao abrir logado (`recordAppOpen`, com o token da pessoa; a política só permite inserir a própria linha; repetir no mesmo dia não muda nada) e lida só pelo servidor com a chave de serviço. O painel mostra, por pessoa, os dias ativos em 7 e 30 dias, a sequência até hoje e a última abertura (`summarizeDays` em `api/_appDays.ts`); quem não é administrador não recebe nada disso. Sem a migração o painel diz que os dados ainda não foram gravados e o aviso `migrations-app-days` aparece no `/api/health?deep=1`. O que conta como uso é abrir o app logado (presença), não tocar música. Origem: pedido do usuário em 2026-11-08 (ver se o grupo de 3 a 5 pessoas abre o app todo dia). Gravado ao iniciar o app logado e de novo ao voltar ao primeiro plano (um iPhone que acorda do segundo plano não reinicia o app): uma vez por dia, e uma falha é tentada de novo na volta seguinte (`SyncAgent`, `recordAppOpen` devolve se gravou).
- **INV-ADMIN-04:** o painel lista os feedbacks mais recentes (até 50, `FEEDBACK_PANEL_LIMIT`), com a versão, a data, o tipo, a mensagem e o e-mail de quem enviou. Só o administrador recebe isso: a leitura usa a chave de serviço no servidor (`recentFeedback`, `api/_supabaseAdmin.ts`) e a resposta sem permissão não traz nenhuma mensagem. Sem a tabela `app_feedback`, `feedback` vem `null` e o painel avisa para rodar a migração 0006, sem falhar.
- **INV-FB-01:** o feedback (Ajustes > Ajuda > "Enviar feedback") é uma linha por envio em `app_feedback` (`supabase/migrations/0006_app_feedback.sql`), tipo (algo não funciona, sugestão, outro), até 1000 caracteres, versão do app e conta de quem enviou. A pessoa grava só a própria linha, com o próprio token (REST, sem função da Vercel), e não lê as linhas pelo app; quem lê é o administrador, pelo painel de administrador (INV-ADMIN-04), pelo SQL Editor ou pelo service_role. Se a gravação falha, a folha diz que não foi enviado e mantém o texto.
- **INV-NOT-01:** a caixa de avisos (Biblioteca > Avisos, e o aviso no Início quando há novos) lê em `user_notifications` (`supabase/migrations/0007_user_notifications.sql`) só as linhas da própria pessoa, com o token dela; anônimo não lê e nenhum cliente grava. Sem a tabela, a caixa diz que está indisponível, o aviso `migrations-user-notifications` aparece no `/api/health?deep=1` e o resto do app segue.
- **INV-NOT-02:** marcar como lido altera só `read_at`, só das linhas da própria pessoa (a política e a permissão de coluna recusam o resto). A migração 0008 tira de `authenticated` o que o padrão do Supabase concede a mais nessa tabela. Abrir a caixa marca como lidos os avisos que estavam pendentes; os que chegaram desde a última visita ficam marcados como "Novo" enquanto a caixa está aberta.
- **INV-NOT-03:** só o servidor grava um aviso, pela função `notify_user` (`security definer`, sem permissão para `authenticated` nem `anon`). O tipo tem o formato `[a-z_]{1,40}`, o conteúdo é um objeto de até 2 KB, e cada aviso novo apaga da pessoa o que passou de 90 dias.
- **INV-COLAB-01:** uma playlist compartilhada (`shared_playlists` e `shared_playlist_tracks`, migração 0008) e as faixas dela são lidas só pela dona e pela convidada ativa; a pendente e terceiros não leem. Convidada e estado do convite mudam só pelas funções do banco (`invite_to_playlist`, `respond_to_invite`, `cancel_invite`, `remove_guest`, `leave_playlist`, `delete_shared_playlist`, `pending_invites`): nenhum cliente grava `owner_id`, `guest_id`, `status`, apaga a lista direto ou grava aviso. Ninguém passa de 10 colaborativas (ativas como dona ou convidada, mais os convites pendentes que fez), conferidas sob trava.
- **INV-COLAB-05:** o limite aparece na folha "Convidar para colaborar" ("N de 10 playlists colaborativas") e, no limite, o motivo toma o lugar da busca; contam as ativas (dona ou convidada) e os convites pendentes feitos.
- **INV-COLAB-06:** os avisos e as respostas das funções da colaboração levam nome de exibição (`colab_actor_name`, "Alguém" até a migração dos perfis) e ids, nunca e-mail. O nome da playlist tem no máximo 60 caracteres contando os espaços, e o aviso corta o nome de quem agiu (40) e o da playlist (60), para um texto grande nunca estourar os 2 KB do aviso e travar aceitar, recusar, sair ou expirar.
- **INV-COLAB-07:** nas faixas compartilhadas, `added_by` é sempre quem grava, o teto é de 500 por playlist (com a lista travada na contagem), as duas inserem, movem e apagam quando ativa, e só a dona renomeia e exclui a lista.
- **INV-COLAB-08:** mover uma playlist pessoal para a compartilhada (mesmo id) não perde faixas nem a recria. A pessoal só é apagada depois que a lista compartilhada é lida com o convite feito; recusa ou falta de rede antes disso a deixam como estava. Um aparelho da mesma conta que a recria (mudança pendente) acrescenta à compartilhada o que só ele tinha e apaga a cópia. Ações de convite exigem rede e não entram em fila.
- **INV-COLAB-09:** o que vem de outra pessoa é mostrado só como texto e conferido antes: nome e foto pelas regras do perfil (INV-PROF-01 e 03); cada faixa é refeita campo a campo, só com endereços https (ou imagem e áudio embutidos) e sem `localUrl`.
- **INV-PROF-01:** o perfil (`profiles`, migração 0009) mostra aos demais logados só id, nome de exibição, código e foto (a tabela não tem e-mail e a permissão é por coluna); anônimo não lê; só a própria pessoa cria e altera o seu, e nenhum cliente apaga. O nome tem de 1 a 40 caracteres contando os espaços, sem caracteres de controle, invisíveis ou de direção (o U+200D só entre emojis ou letras de escritas que o usam) e com ao menos um caractere que apareça; o app e o banco aplicam a mesma regra.
- **INV-PROF-02:** o código de 4 dígitos é sorteado pelo banco quando o perfil é criado e o cliente não o escolhe nem muda. Ele distingue nomes iguais ("Bruno #4821") e não é único por si.
- **INV-PROF-03:** a foto é um avatar do app (`/avatars/open-peeps/…`) ou um JPEG embutido de até 200 000 caracteres; o banco recusa endereço de fora e SVG enviado, porque outras pessoas veem a foto. No app, só JPEG, PNG ou WebP (conferidos pelos primeiros bytes) de pelo menos 200 px de lado, com corte quadrado, gravados em 512x512. O banco não confere as dimensões. Sem foto, a imagem genérica é mostrada e o perfil não conta como completo.
- **INV-DATA-01:** favoritos, playlists e histórico de uma pessoa nunca aparecem para outra no mesmo aparelho.
- **INV-DATA-02:** uma alteração feita sem conexão nunca é perdida pela cópia mais antiga da conta.

## Código proprietário

`api/_trace.ts`, `api/_reportEndpoint.ts`, `api/report.ts`, `src/utils/trace.ts`, `src/utils/errorReporter.ts` e `src/components/ErrorBoundary.tsx` (rastreabilidade), `api/_auth.ts` (verificação e cache do token), `api/_config.ts` e `api/_healthEndpoint.ts` (verificação da configuração), `scripts/check-bundle.mjs` e `scripts/check-deploy.mjs`, `api/_resolveEndpoint.ts` e `api/_supabaseAdmin.ts` (cache e cota), `api/_guard.ts` (`authorizeRequest`), `src/utils/{supabaseConfig,authClient,apiFetch}.ts`, `src/context/AuthContext.tsx`, `src/components/{LoginScreen,SyncAgent}.tsx`, `src/utils/loginCode.ts`, `src/utils/{scopedStorage,userData,userDataRemote,userDataSync,userDataEvents,supabaseRest}.ts`, `src/utils/{playedCounter,playHistory,playHistoryRemote,playHistorySync}.ts`, `src/hooks/usePlayHistory.ts`, `supabase/migrations/`, `src/utils/{notifications,notificationsRemote}.ts`, `src/context/NotificationsContext.tsx`, `src/components/NotificationsScreen.tsx` (caixa de avisos), `supabase/migrations/0008_shared_playlists.sql`, `src/utils/{sharedPlaylists,sharedPlaylistsRemote}.ts`, `src/context/PlaylistsContext.tsx` e `src/components/InviteSheet.tsx` (playlists compartilhadas), `src/utils/{profile,profileRemote}.ts`, `src/components/ProfileSheet.tsx`, `public/avatars/` (Open Peeps, CC0: ver o `README.md` da pasta) e `supabase/migrations/0009_profiles.sql` (perfil). Testes: `tests/profile.test.ts`, `tests/e2e/profile.spec.ts`, `tests/notifications.test.ts`, `tests/e2e/notifications.spec.ts`, `tests/api/auth.test.ts`, `tests/e2e/login.spec.ts`, `tests/e2e/sync.spec.ts`, `tests/userData.test.ts`, `tests/userDataSync.test.ts`, `tests/playHistory.test.ts`, `tests/e2e/history.spec.ts`, `tests/db/schema.test.ts`, `tests/sharedPlaylists.test.ts`, `tests/e2e/shared-playlists.spec.ts`.

## Navegação para a especificação

- [Esquema, RLS e cota por usuário](../specs/current/user-data-schema.spec.md)
- [Playlists colaborativas (decidida, em implementação)](../specs/current/collaborative-playlists.spec.md): duas pessoas por playlist, convite por busca e lista de pessoas com aceite, bloqueada até haver avisos dentro do app, dona não sai (exclui ou remove a convidada), limite de 10, tabelas separadas das playlists pessoais, interface proposta, decisões das lacunas e critérios de aceite dos cartões COLAB-1 a COLAB-5.
- [Conserto da caixa de avisos](../specs/current/notifications-fix.spec.md) (AVISOS-1, consertado em 2026-12-24): o cliente lia a tabela errada desde `e17c32b`.
- [Matriz de compatibilidade](../specs/current/compatibility-matrix.spec.md) (login e sincronização por ambiente)
