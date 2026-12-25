# Spec: roteiro de validação em produção

## Objetivo

Registrar o que precisa ser validado, no aparelho do usuário e com o app em produção, antes de considerar o fluxo de música estável. Os testes automáticos (unitários, de contrato com serviços simulados e o smoke live) cobrem a lógica, mas não o que depende do celular, da rede e do YouTube: reprodução com a tela bloqueada, bloqueio de embed por IP, cota da API e desempenho percebido.

Este satélite pertence ao master [Integrações musicais](../../masters/music-integrations.md). Os requisitos de contrato e as decisões continuam em [Contratos, mappers e testes](music-integration-contracts.spec.md).

## Como usar

1. Os testes vão em **rodadas de dois**. Execute os dois da rodada, anote o resultado e só então siga para a próxima.
2. Marque cada teste: ✅ passou, ⚠️ passou com ressalva (descreva), ❌ falhou (descreva o que viu e, se possível, mande o texto do log) ou ⬜ pendente.
3. Uma falha vira item de trabalho antes da rodada seguinte se ela mudar o que se testa depois (ver "Se falhar" em cada teste).
4. Os resultados ficam na tabela "Registro" no fim deste documento, com data, aparelho e navegador.

## Pré-requisitos

- O deploy da `main` está verde na Vercel (um deploy com falha deixa a produção na versão anterior).
- `YOUTUBE_API_KEY` configurada em Production na Vercel, com redeploy feito depois de criá-la.
- Você está logado na Vercel no navegador (a proteção de deployment responde 302 a quem não está) ou a proteção foi desligada.
- Os valores abaixo (totais e primeiras faixas) vêm de playlists editoriais do Deezer e podem variar um pouco quando o Deezer as edita.

## Rodada 1: base do serviço e das coleções

### T01: rotas de API em produção

Abra, no navegador logado na Vercel:

| Endereço | Esperado |
| --- | --- |
| `/api/health` | `{"status":"ok", ...}` |
| `/api/feed` | `categories` com 17 coleções (as de `api/_categories.ts`), cada uma com 15 faixas, `total` maior que 15 e `nextIndex` 15; `featured` preenchido (a home não o mostra mais; fica por compatibilidade) |
| `/api/category?id=classic-rock&index=15` | 20 faixas, `nextIndex` 35, nenhuma repetida da página anterior |
| `/api/category?id=nao-existe` | 400 `Categoria desconhecida` |
| `/api/search?q=queen&index=20` | 20 faixas, `source` `deezer`, `total` maior que 100 |
| `/api/resolve?artist=Creed&title=One%20Last%20Breath&duration=238` | `videoIds` com até 3 ids de 11 caracteres |

Depois olhe o log de execução da Vercel: cada chamada deve ter deixado uma linha (`[Feed]`, `[Category]`, `[Search]`, `[Resolve]`), e o `[Resolve]` deve dizer `via official`.

Se falhar: `via web` com a chave configurada indica que a chave não chega à função (conferir Production e redeploy); 502 em `/api/feed` ou `/api/category` indica o Deezer fora do ar ou uma playlist removida.

### T02: fidelidade das coleções, "Ver tudo" e paginação

1. Na home, confira os carrosséis (17, mais "Tocadas recentemente" quando há histórico) e o conteúdo de cada um contra a descrição; os cinco primeiros editoriais: Top Hits (músicas mais tocadas no Brasil), Classic Rock (AC/DC, Pink Floyd, Bowie, Beatles), Alternative & Indie (indie e alternativo de hoje), Lofi Chill (lo-fi para estudar), Synthwave & Retrowave (sintetizadores dos anos 80).
2. Toque em "Ver tudo" em cada carrossel e também em cada bloco da grade "Explorar tudo" da aba Buscar; confira que a lista mostra só aquela coleção (Synthwave não pode mostrar faixas de outras) e que "‹" no topo volta à tela de onde você veio.
3. Em uma coleção, role até o fim. As faixas devem aparecer em blocos e o botão "Carregar mais" deve sumir no fim; a linha sob o título diz o total da coleção (por exemplo "100 faixas").
4. Procure faixas repetidas na mesma lista.

Esperado: nenhuma coleção com faixa fora do tema, nenhuma repetida, contagens iguais ao `total` de T01, rolagem sem travar.

Se falhar: uma coleção fora do tema pede troca da playlist em `api/_categories.ts`; repetição ou páginas faltando indica defeito na paginação.

## Rodada 2: reprodução

### T03: faixa completa em várias coleções

Toque 5 ou 6 faixas de coleções diferentes, esperando 3 segundos em cada:

- a duração mostrada é a da música (não 0:30) e o tempo avança;
- o aviso amarelo "Faixa completa indisponível, tocando a prévia de 30s" não aparece;
- anote quais faixas tocaram só a prévia ou não tocaram, e quanto tempo levou até o som sair.

Depois confira no log de execução as linhas `[Resolve]` dessas faixas: `N vídeo(s)` com N maior que zero, e `via official`.

Se a faixa tocada for a versão errada (ao vivo, cover, clipe com introdução), toque no botão "Outra versão" do player completo (ao lado do coração, só aparece quando há mais de um vídeo para a faixa): a escolha fica lembrada nesta faixa. Anote título e artista de cada erro e procure a linha `[Resolve]` nos logs da Vercel, que diz qual vídeo foi escolhido, o canal, a diferença de duração e se era um canal Topic. Muitas faixas só com prévia indicam embeds bloqueados. Anote título e artista de cada caso para investigar o ranqueamento em `api/_youtubeSearch.ts`.

### T04: reprodução com a tela bloqueada e em segundo plano

Este é o maior risco do produto: o áudio completo vem de um player do YouTube oculto, e navegadores de celular costumam pausar esse tipo de conteúdo fora de primeiro plano.

1. Toque uma faixa completa e bloqueie a tela. A música continua? Aparecem os controles (título, capa, play/pausa, próxima) na tela de bloqueio ou na notificação?
2. Volte ao app. O tempo e o estado estão corretos?
3. Troque para outro aplicativo por 1 minuto e volte.
4. Repita com uma faixa que toque só a prévia (a prévia usa um `<audio>` comum, que se comporta diferente).
5. Se você usa o app instalado na tela inicial (PWA), repita nele e também no navegador.

Anote o aparelho, o sistema e o navegador. Esperado: o áudio continua com a tela bloqueada e os controles do sistema funcionam.

Resultado de 2026-10-25: no navegador funcionou; só o app instalado (PWA) pausa. A causa provável é a restrição do iOS a mídia de apps instalados, e não o player do YouTube (relatos externos citados na conversa; sem correção confirmada). Se falhar em outro aparelho: pausa em segundo plano é limitação do player do YouTube no celular. A alternativa é discutir a solução definitiva para o áudio completo (decisão em aberto do usuário) antes de investir em desempenho ou em playlists.

## Rodada 3: dados do usuário e busca

### T05: favoritos e Biblioteca

1. Curta uma faixa de uma coleção, uma da busca e uma do player expandido.
2. Recarregue a página e abra a Biblioteca (menu de seções) e depois "Músicas favoritas": as três devem estar lá, com capa, título e artista. Confira também "Artistas" e "Álbuns" (agrupam os favoritos; tocar numa linha abre as faixas, e "‹" volta) e que tocar na aba Biblioteca de novo volta ao menu.
3. Mude de coleção ou espere o feed mudar e confira que os favoritos continuam na Biblioteca.
4. Descurta uma e recarregue de novo.
5. Se você tinha favoritos de antes das últimas versões, confira se eles aparecem quando a faixa reaparece em uma lista.

Esperado: favoritos persistem entre recargas e não dependem do que o feed trouxe.

Se falhar: favorito que some indica problema em `src/utils/likedTracks.ts` ou limpeza do armazenamento do navegador (conferir se o modo anônimo ou a limpeza de cache não está ativo).

### T06: busca paginada

1. Busque `queen` e role: devem vir 20 faixas por bloco (conferir "N de TOTAL faixas").
2. Busque com acento (`Beyoncé`), com erro de digitação (`metalica`), com um termo sem resultado (`xzqwvk`) e deixe o campo vazio.
3. Busque a mesma coisa duas vezes seguidas: a segunda deve recarregar do início.
4. Observe faixas com o mesmo título e artista em linhas diferentes (remasters e coletâneas); anote se isso confunde.

Esperado: resultados coerentes, mensagem clara quando não há nada, sem erro de console.

Se falhar: linhas parecidas que confundem justificam mostrar o álbum na linha da faixa.

## Rodada 4: offline e erros

### T07: download offline de prévia (retirado em 2026-10-28)

A função foi retirada: o botão guardava só a prévia de 30 s, o que enganava. Não há o que validar. Para conferir a limpeza: abra o app, vá em Biblioteca (não há "Downloads") e numa lista de faixas (não há botão de baixar).

### T08: estados de erro e recuperação

1. Com o modo avião ligado, abra o app já aberto antes e tente abrir uma coleção que você ainda não abriu: deve aparecer a mensagem de erro com "Tentar de novo".
2. Desligue o modo avião e toque em "Tentar de novo": a lista deve carregar.
3. Abra o app do zero em modo avião: o feed deve mostrar o erro com "Tentar de novo" (e o indicador de offline).
4. Durante uma busca paginada, ligue o modo avião antes de rolar até o fim: o fim da lista deve mostrar o erro, sem perder as faixas já carregadas.

Esperado: nenhuma tela em branco, nenhum erro sem saída, e a recuperação funciona sem recarregar a página.

Se falhar: anote o que apareceu; telas travadas indicam defeito em `usePagedTracks` ou `LoadMoreSentinel`.

## Rodada 5: uso real

### T09: logs de uso e cota

Use o app normalmente por uns 30 minutos (buscar, tocar, trocar de coleção) e então exporte os logs de execução da Vercel (Logs, filtro pelo deploy de produção). Conte:

- linhas `[Resolve]` com `via official`, `via web` e `via web-after-official-failure`;
- linhas `[Resolve] ⚠️` com `0 vídeo(s)` (faixas que só tocam a prévia);
- linhas `[Feed] ⚠️`, `[Category] ⚠️`, `[Search] ⚠️` e `[YouTube] API oficial indisponível`;
- respostas 4xx e 5xx na aba de requisições.

Conte também respostas 403 e 429 (proteção das rotas): com uso normal não deve haver nenhuma; algumas indicam um script ou outro site chamando a API. Esperado: quase todas `via official`, poucas faixas sem vídeo, nenhum 5xx. A cota gratuita da API do YouTube é de cerca de 100 buscas por dia (`search.list` custa 100 unidades de 10.000): uma sessão longa pode esgotá-la, e o app cai na busca web não oficial.

Se falhar: `web-after-official-failure` em série indica cota esgotada. Se isso acontecer com uso normal, a frente "abuso e cota" sobe de prioridade.

### T10: desempenho percebido

1. Tempo até o primeiro som depois de tocar uma faixa (anote em segundos, em Wi-Fi e em dados móveis).
2. Rolagem de uma lista com 100 faixas: fluida ou com engasgos?
3. Aquecimento do aparelho e consumo de bateria durante 15 minutos de reprodução com o app aberto.
4. Abra o app com a rede lenta (limite de velocidade do navegador, se houver) e observe quando a home aparece.

Esperado: som em até 2 a 3 segundos, rolagem fluida, sem aquecimento anormal. (Desde 2026-10-25 a lista não renderiza de novo a cada tick do relógio e as linhas fora da tela não são desenhadas; confira o efeito numa coleção carregada até o fim, com música tocando.)

Se falhar: rolagem com engasgos indica a frente "desempenho da interface" (dividir o contexto de áudio e renderizar só as linhas visíveis).

## Rodada 6: uso cotidiano

### T11: controles de reprodução e fila

1. Próxima e anterior: tocam as faixas esperadas da lista de onde você partiu?
2. Toque uma faixa perto do fim da primeira página de uma coleção (a 13ª de 15 num carrossel, por exemplo) e deixe tocar: o app deve buscar a página seguinte sozinho e continuar, sem parar nem voltar ao início da lista. (Implementado em 2026-10-25; antes parava no fim do que estava carregado.)
3. Aleatório e repetir (uma, todas) funcionam?
4. Buscar no tempo (arrastar a barra de progresso) funciona nas faixas completas e nas prévias?
5. Volume e mudo.

Esperado: tudo funciona e a fila continua além da primeira página. Só não continua em listas sem origem paginada (Biblioteca, Mix das coleções e a busca no catálogo local), que acabam no fim do que mostram.

### T12: instalação como app (PWA) e atualização

1. Instale o app na tela inicial e abra por lá.
2. Abra sem rede: a casca do app deve abrir (a música depende de rede, exceto as prévias baixadas).
3. Depois de um novo deploy, abra o app instalado: ele carrega a versão nova? Ou fica preso na antiga?
4. Limpe o cache pelo gerenciador do app: os favoritos devem ser tratados como descrito na tela.

Esperado: instalação funciona e a atualização chega sem precisar reinstalar.

Se falhar: versão antiga persistente indica a política de cache do service worker (`public/sw.js`).

### T13: rádio ao vivo, mix por gênero e menu

1. Na aba Rádio, toque uma rádio da seção "Ao vivo": começa a tocar, o player não mostra linha do tempo, aleatório, repetir nem anterior, e o mini player indica transmissão ao vivo.
2. Toque um "Mix por gênero": a fila segue sozinha, sem parar ao fim do primeiro lote de faixas.
3. Se alguma faixa do mix não tocar, o app pula para a próxima em vez de travar.
4. Na Rádio, as estações são quadrados em grade de 3 colunas (as de mix com a imagem do Deezer, as ao vivo com iniciais sobre uma cor); a que está tocando ganha um anel vermelho e a etiqueta TOCANDO. Menu inferior: Início, Rádio, Biblioteca e Buscar. O item destacado acompanha a tela em que você está, inclusive depois de abrir uma coleção ou uma busca.
5. Em iPhone com recorte (PWA instalado): o título grande e o menu não ficam colados na borda e o texto da barra de status continua legível ao rolar.
6. Botão de ajustes (engrenagem no canto do título): abre "Gerenciar cache local" e o botão de instalar o app.

Esperado: rádio ao vivo toca sem controles de playlist, mix é contínuo, menu coerente.

Se falhar: anote o nome da rádio. Uma transmissão fora do ar pede troca da URL em `src/data/liveRadios.ts`.

### T14: playlists

1. Biblioteca > Playlists > "Nova playlist": digite um nome e toque em Criar; a playlist abre vazia.
2. Em uma lista de faixas ("Ver tudo", Mix, busca ou Biblioteca) toque no botão de lista ao lado do coração e escolha a playlist; toque de novo na mesma playlist para tirar a faixa; use "Nova playlist" na própria folha. No player completo há o mesmo botão ao lado do coração.
3. Abra a playlist: "Tocar" toca do começo e a fila segue pelas faixas da playlist; o botão de menos remove uma faixa; o lápis renomeia; a lixeira apaga (com confirmação).
4. Recarregue a página e feche e abra o app: as playlists e as faixas continuam.
5. Confira uma faixa de playlist que já não aparece em nenhum feed: ela ainda toca.

Esperado: tudo funciona sem internet, exceto tocar a faixa completa. Os dados ficam só neste aparelho: limpar os dados do site apaga as playlists.

### T15: home sem conexão ou com o catálogo fora do ar

1. Abra o app com internet e deixe a home carregar (isso salva uma cópia no aparelho).
2. Ative o modo avião e abra o app de novo: a home deve aparecer na hora, com os mesmos carrosséis, e um aviso "Não foi possível atualizar agora: mostrando a lista salva há N min".
3. Desative o modo avião e toque em "Tentar de novo" no aviso: ele some e a lista é atualizada.
4. Toque em "Ver tudo" de uma coleção ainda sem internet: aparecem as faixas da primeira página; ao rolar, o carregamento das próximas mostra um erro com "Tentar de novo".
5. Num aparelho em que o app nunca abriu com internet, sem rede: deve aparecer o erro com "Tentar de novo", sem tela vazia.

Esperado: a home nunca fica vazia depois de ter carregado uma vez. Observação: abrir o app offline depende também do service worker guardar a página e os arquivos do app; no iPhone, só vale depois de a página ter carregado uma vez com internet.

## Rodada 7: aparência, home, artistas e rastreabilidade (implementadas em 2026-10-28, ainda sem teste no aparelho)

### T16: aparência (Ajustes > Aparência)

1. No navegador do iPhone, abra Ajustes > Aparência e alterne Automático, Claro e Escuro: as cores mudam na hora e a escolha continua depois de recarregar. Com o sistema em modo claro, Automático deve ficar claro.
2. No app instalado, Automático deve ficar escuro (a barra de status do iOS tem texto branco fixo). Escolha Claro: a faixa sobre a barra de status deve ficar preta, com o relógio legível, sem emenda feia com o título.
3. Abra o player aberto e a tela de login: continuam escuros em qualquer escolha.

Esperado: o relógio e os ícones da barra de status ficam legíveis nos três modos. Se não ficarem, a faixa preta do topo (`.status-strip`) precisa de ajuste (hipótese não verificada).

### T17: home dinâmica

1. Abra o app em produção: a home deve mostrar até 17 coleções (incluindo Rock Brasil, Reggaeton e Pop Brasil, novas em 2026-11-16; Top Hits, Sertanejo, Pagode e Samba, Funk, Forró, MPB, Gospel, Pop Internacional, Rap e Hip Hop, Eletrônica, Classic Rock, Alternative, Lofi, Synthwave). Anote o tempo até a lista aparecer.
2. Confira o conteúdo de cada coleção nova contra o nome (as playlists foram escolhidas pelo título, sem ouvir todas).
3. Toque numa faixa e volte à home depois de a música tocar mais de 30 s: a prateleira "Tocadas recentemente" deve aparecer no topo.

Esperado: nenhuma coleção vazia; a primeira carga não deve parecer lenta. Se for lenta, reduzir as coleções do feed ou carregar as de baixo sob demanda.

### T18: artistas e álbuns

1. Em Buscar, busque o nome de um artista: a linha "Artistas" aparece acima das faixas.
2. Abra um artista: foto, ouvintes, Reproduzir, Aleatório, "Músicas mais tocadas", Álbuns e Artistas semelhantes.
3. Abra um álbum e toque numa faixa; volte (o artista reaparece na hora); abra um artista semelhante e volte duas vezes (artista anterior, depois a busca).

Esperado: Reproduzir toca a primeira, Aleatório liga o aleatório e toca uma qualquer. Limites conhecidos: artistas homônimos aparecem na linha; singles e reedições aparecem como álbuns.

### T19: carregamento e início sem prévia (PRs #69 e #70)

1. No app instalado, toque numa faixa que nunca ouviu: o botão de reproduzir mostra o anel girando, sem texto, até o som começar, e então vira pausa.
2. Repita com faixas de vídeo já conhecido: o início deve ser quase imediato.
3. Se o iPhone recusar o início tardio, deve aparecer o aviso com o ▶; anote quantas vezes acontece em dez faixas e cole o relatório de Ajustes > Diagnóstico.

Esperado: a prévia só toca quando não há faixa completa. Resultado alimenta a matriz de compatibilidade.

### T20: rastreabilidade nos logs da Vercel

1. Depois do deploy, abra o app, toque numa faixa e copie o código da sessão da primeira linha do relatório de Ajustes > Diagnóstico (`sessão <código>`).
2. Nos logs da Vercel (Runtime Logs), busque `sid=<código>`: devem aparecer linhas de `/api/feed`, `/api/resolve` etc. começando por `rid=… sid=… uid=<id da conta> route=…`. Confira que o `uid` é o da sua conta no painel do Supabase e que nenhuma linha tem e-mail, token ou chave.
3. Para ver o relatório de erro: num navegador do computador, abra o console e execute `setTimeout(() => { throw new Error('teste de rastreio') })`. Deve aparecer no log uma linha `[Client] kind=error … msg="teste de rastreio"` com o mesmo `sid`.

Esperado: o fluxo de uma pessoa se acompanha por `sid=` ou `uid=`; um erro do aparelho aparece como `[Client]`. Se a retenção de logs do plano gratuito for curto demais, avaliar guardar os erros numa tabela (decisão registrada no master de contas e dados).

### T21: tocar na aba já aberta rola ao topo

1. Na home, role bem para baixo e toque em "Início" na barra de baixo: a página sobe com animação (começo suave, meio rápido, parada macia), sem recarregar as listas. Repita em Rádio, Biblioteca (primeira tela) e Buscar.
2. Durante a subida, encoste o dedo na tela: ela deve parar onde está.
3. Abra uma coleção e toque em "Início": só fecha a coleção, como antes.

Esperado: movimento fluido e sem salto, no iPhone, no app instalado e no navegador. Com "reduzir movimento" ligado no sistema, vai direto ao topo.

### T22: cartões "Escolhidos para você"

1. Na home, o primeiro cartão deve ser o do Humor (conforme a hora: manhã MPB, tarde Pop Internacional, noite Top Hits, madrugada Lofi). Com histórico de reprodução (algumas dezenas de faixas), aparecem também "Mix para você" e "Estação de descoberta"; com 5 curtidas, "Seus favoritos"; com faixas ouvidas há mais de 14 dias, "Redescubra".
2. Confira que o "Mix para você" tem de fato os seus artistas mais ouvidos (nome igual, sem homônimo) e que a "Estação de descoberta" não repete o que você já ouviu.
3. Abra um cartão e toque em Reproduzir e em Aleatório; feche o app, abra de novo no mesmo dia: a ordem deve ser a mesma, e a lista não deve pedir nada novo ao catálogo (veja `[Search]` nos logs).
4. Compare o visual com o Apple Music: cor, desenho em contorno, rótulo, título, descrição, o próximo cartão aparecendo.

Esperado: nenhum cartão com poucas faixas ou vazio; nenhuma lista que cobre cota do YouTube antes de tocar uma faixa.

### T23: pré-resolução antes do toque

1. Abra o app atualizado (versão da primeira linha de Ajustes > Diagnóstico), espere cerca de 10 s na home sem tocar em nada e abra o Diagnóstico: devem aparecer linhas `pré-resolução de "<faixa>": searched` ou `cached` (no máximo 6 buscas por sessão).
2. Toque numa das 2 primeiras faixas de um cartão "Escolhidos para você" (ou deixe uma faixa tocando e toque numa das 2 próximas da fila): ela deve começar sem o anel demorar e sem o aviso "O iPhone não deixou a música começar sozinha". Compare o tempo com uma faixa fora dessas.
3. Cole o relatório inteiro do Diagnóstico, dizendo se é o app instalado ou o Safari: ele diz se o vídeo era conhecido no toque e se o início foi sozinho.

Esperado: faixas pré-resolvidas começam como as de vídeo já conhecido (o único caso medido como bem-sucedido no PWA). Custo: cada pré-resolução é uma busca no YouTube que entra no total diário (até 20 de 30 por pessoa para isso); se a cota do YouTube apertar nos logs (`pré-resolução:` em `[Resolve]`), reduzir `WARM_RESERVE`/a cota de pré-resolução.

### T24: cota do YouTube esgotada (disjuntor)

1. Aplique a migração `supabase/migrations/0003_service_state.sql` no SQL Editor do Supabase (uma vez). Confirme com `/api/health?deep=1`: `youtubeSearch: "normal"`.
2. Para simular sem esperar a cota acabar: no SQL Editor, `insert into public.service_state (key, until, reason) values ('youtube_api', now() + interval '10 minutes', 'quota') on conflict (key) do update set until = excluded.until, reason = excluded.reason;`. Em até 30 s `/api/health?deep=1` deve dizer `youtubeSearch: "suspended"`.
3. Toque numa faixa que ninguém tocou: nos logs da Vercel deve aparecer `via web-api-suspended` (sem chamada à API oficial) e, no relatório do Diagnóstico, a faixa começa normalmente; faixas conhecidas seguem completas. A pré-resolução não deve aparecer.
4. Desfaça: `delete from public.service_state where key = 'youtube_api';`. Em até 30 s volta a `normal`.

Esperado: com a busca oficial suspensa o app continua tocando (busca web e cache) e nenhuma chamada vai à API oficial. Na cota real, o log `[YouTube] disjuntor aberto (quota)` marca o momento.

### T25: fila com o limite de faixas novas esgotado

1. Gaste o limite do dia (Ajustes mostra "Faixas novas hoje: 30 de 30"; para testar sem gastar, peça para baixar `DAILY_NEW_TRACKS` na Vercel, por exemplo para 1) e toque uma playlist de faixas que ninguém ouviu, mas com algumas já ouvidas pelo grupo.
2. Avance com o botão de próxima ou deixe a faixa acabar: a fila deve passar direto para a próxima faixa de vídeo conhecido, sem tocar prévias de 30 s, e avisar uma vez "Puladas N faixas sem vídeo: você chegou ao limite de faixas novas de hoje".
3. Toque com o dedo numa faixa sem vídeo: deve tocar a prévia de 30 s com o aviso de limite (nunca ser pulada).
4. Numa playlist inteira de faixas desconhecidas, a fila pula até 8 seguidas e depois toca a prévia da atual (não fica girando).

Esperado: sem prévias picadas no meio da lista; o diagnóstico mostra `faixa sem vídeo na fila: passei para a próxima`.

### T26: faixa nova no primeiro toque (player liberado no toque)

1. Com o app instalado e atualizado (versão no Diagnóstico), feche-o por completo e abra. Espere uns 5 s e, em Buscar, toque numa faixa que ninguém ouviu (um artista pouco conhecido, na página do artista).
2. Esperado: depois de cerca de 1,5 s (a busca do vídeo) a faixa começa **sozinha, com som**, sem o aviso "O iPhone não deixou a música começar sozinha". O Diagnóstico mostra, em ordem: `player do YouTube liberado no toque (vídeo-reserva mudo…)`, `vídeo resolvido em … ms`, `player do YouTube carregado … ms depois do toque` e `começou a tocar (player do YouTube)`.
3. Escute com atenção durante o primeiro segundo: **não deve haver som do vídeo-reserva** (um vídeo curto do YouTube). Se houver, o iOS ignorou o mudo: avise.
4. Se a faixa começar **sem som** (barra andando, sem áudio), o Diagnóstico traz `o player do YouTube começou com o som desligado: religando`: avise e cole o relatório.
5. Repita com uma segunda faixa nova logo depois: deve tocar do mesmo jeito.

Esperado: faixas novas começam sozinhas mesmo com a busca demorando. Se o aviso continuar aparecendo com a linha "liberado no toque" presente, o iOS recusa mesmo assim e a hipótese está errada (próximo passo: o app nativo).

### T27: faixas que a busca oficial rejeitava (segunda opinião)

1. No SQL Editor do Supabase, apague os "não achei" guardados (valem por 1 dia e escondem o que a correção resolve): `delete from public.video_cache where cardinality(video_ids) = 0;`.
2. Com o app atualizado, abra a página de um artista pouco conhecido (como Akashic) e toque em faixas que antes tocavam só a prévia ("Memories", "Give Me Shelter", "For Freedom").
3. Esperado: a faixa completa começa (depois da busca, cerca de 1,5 a 3 s); nos logs da Vercel a linha mostra `via web-after-official-empty`. Faixas que ninguém acha continuam na prévia.
4. Confira a versão certa do vídeo (a música que você espera, não uma coletânea nem um vídeo de outra faixa).

Esperado: menos faixas caindo na prévia de 30 s por "nenhum aceito". A segunda opinião é a busca web (frágil, sem cota); se ela falhar, o comportamento é o de antes.

### T28: podcasts (etapa 1)

1. Com o app atualizado, abra Buscar e toque no cartão **Podcasts**. Busque "Despertar Zen" (ou "Monja Coen") e abra o programa.
2. Confira os episódios (do mais novo ao mais antigo) e troque para "Mais antigos": a ordem inverte e o "Continuar" muda para o primeiro episódio da nova ordem. Saia do programa e volte: a escolha ficou.
3. Toque num episódio: ele deve tocar em poucos segundos, sem a busca de vídeo (o Diagnóstico não mostra `vídeo resolvido`). Abra o player expandido e confira os controles: episódio anterior, voltar 15, tocar/pausar, avançar 30, próximo episódio, o botão de velocidade e a fila.
4. Mude a velocidade (1,25×, 1,5×) e ouça: a voz acelera sem ficar grave ou aguda demais. Toque em voltar 15 e avançar 30.
5. Ouça 1 minuto, pause, saia do app, volte e toque **Continuar**: ele deve retomar perto do ponto (o Diagnóstico mostra `episódio retomado em N s`).
6. Deixe um episódio acabar (ou avance até o fim): o próximo da lista toca sozinho.
7. **App instalado, tela bloqueada:** com um episódio tocando, bloqueie a tela por 2 minutos. Esperado: segue tocando (áudio nativo, como as rádios); a tela de bloqueio mostra voltar 15 e avançar 30.

Esperado: tudo isso sem gastar cota (Ajustes > Faixas novas hoje não sobe) e sem entrar no histórico de músicas. Se o feed do programa estiver parado, a lista termina na data do último episódio publicado.

### T29: podcasts, etapa 2 (seguir e sincronizar)

1. **Antes de testar**, aplique `supabase/migrations/0004_podcasts.sql` no SQL Editor do Supabase. Confira em `/api/health?deep=1` (a verificação `migrations-podcasts` deve estar ok).
2. Abra um programa (Buscar > Podcasts) e toque em **Seguir**. O botão vira "Seguindo". Abra Biblioteca: a linha **Podcasts** mostra 1; toque nela e depois no programa: a página abre, e voltar leva à lista.
3. Com um episódio tocando, o botão + do player expandido também segue o programa.
4. **Dois aparelhos** (ou o app instalado e o navegador, com a mesma conta): siga num e abra a Biblioteca no outro (traga o app ao primeiro plano): o programa aparece. Deixe de seguir num: some no outro.
5. Ouça um episódio por 1 minuto e saia do app. No outro aparelho, abra o programa: o episódio aparece em andamento ("faltam N min") e "Continuar" retoma perto do ponto.
6. Sem a migração (se quiser conferir): seguir funciona só no aparelho, nada trava, e o Diagnóstico não mostra erro.

Esperado: tudo isso sem alterar favoritos, playlists nem o histórico.

### T30: trocar de aplicativo com a música tocando (app instalado e navegador)

Mede o que ainda não foi medido (o T04 não fez a troca de aplicativo por 1 minuto). Faça duas vezes: uma no **app instalado** (PWA) e outra no **navegador** (Safari ou Edge), com a mesma conta, e depois copie o Diagnóstico de cada uma.

1. Toque uma faixa completa (do YouTube) e deixe tocar uns 20 segundos.
2. Volte para a tela inicial do iPhone (ou abra outro aplicativo) e fique fora **1 minuto**, sem bloquear a tela.
3. Volte ao app. Anote se a música seguia tocando enquanto você estava fora (se você ouvia) e se ela está tocando agora.
4. Repita bloqueando a tela com o botão lateral por 1 minuto.
5. Repita com um **episódio de podcast** e com uma **rádio ao vivo** (áudio nativo), para comparar.
6. Copie o Diagnóstico: as linhas `app em segundo plano (...)` e `voltou ao app depois de N s; a faixa avançou M s enquanto estava fora` mostram o que aconteceu; se M é próximo de N, tocou o tempo todo.

7. O áudio mudo de manutenção foi removido (INV-PLAY-25 refutado). Para investigar o segundo plano use o Laboratório (T32).

Esperado (hipótese a confirmar): podcast e rádio seguem tocando nas duas situações; a faixa do YouTube segue no navegador e para no app instalado. Registre o resultado na matriz de compatibilidade no mesmo dia.

### T31: álbuns do iTunes e playlists na busca (INV-CAT-01)

1. Busque `Summer Eletrohits`: a seção "Álbuns" deve trazer "Summer Eletrohits 2016/2017/2019/2020" (de Vários Artistas) antes dos singles de DJs, e a seção "Playlists" deve listar playlists com criador e número de faixas. Abra um álbum e toque uma faixa.
2. Busque `Classic Metal Som Livre` e `Mulheres Apaixonadas`: anote o que apareceu como álbum e como playlist (na análise de 2026-11-02 só apareceram playlists de usuários, e uma da Globoplay para a novela).
3. Abra uma playlist: o título mostra "Playlist" e o criador, sem link de artista, e Reproduzir/Aleatório funcionam.
4. Anote quanto a busca demorou a mostrar as faixas (as coleções têm prazo de 2,5 s e não devem atrasá-las).

Esperado: o que o catálogo tem aparece; o que não tem não aparece. Registre os títulos que você procurou e não achou: eles medem a cobertura real.

### T32: Laboratório de segundo plano (INV-PLAY-26)

Só para o administrador: Ajustes > Administração > Laboratório de segundo plano. Faça cada caso **no app instalado** e depois **no navegador** (Safari ou Edge), um de cada vez, e cole o relatório de cada um.

1. Escolha o caso, toque em **Iniciar caso X** e confirme que ouve o som (no C o vídeo aparece na tela; se não começar, toque em "O vídeo não começou").
2. Saia do app (tela inicial do iPhone) por **30 s**, sem bloquear a tela, e volte.
3. Toque em **Copiar** e cole o relatório inteiro.
4. Repita bloqueando a tela com o botão lateral por 30 s.
5. Ordem sugerida: A (controle), D (controle), C, B, G, F; depois repita C, D e F com a opção `audioSession.type = 'playback'` ligada, e uma vez com `mediaSession` ligada.

**Escolha em "Como você vai sair do app" antes de iniciar** (troca de app ou tela bloqueada) e saia desse jeito: o relatório registra a escolha na linha `saída:`, porque trocar de app e bloquear a tela podem se comportar de forma diferente (o T04 foi com a tela bloqueada). Faça cada caso nos dois jeitos.

**Casos J e K (de quem é a pausa do iframe):** o J toca um `<video>` nosso com um MP4 público (62 MB por padrão, baixado aos poucos: prefira o Wi-Fi) e o K o mesmo tipo de elemento só com áudio (a rádio). Faça com a tela bloqueada, no app instalado e no Edge, e compare com o D. Se o J **seguir tocando** e o D pausar, a pausa do YouTube não é regra do iOS para vídeo; se o J **pausar**, é.

Como ler: no relatório, `áudio avançou X s` / `vídeo avançou Y s` perto do tempo fora quer dizer que tocou o tempo todo; 0.0 s, que o sistema pausou. A ordem das linhas mostra quem pausou primeiro (`áudio: evento pause` contra `vídeo: pausado`).

## Frentes em aberto (fora dos testes)

Priorizadas, sujeitas ao resultado das rodadas acima:

1. Limite de taxa global das rotas (hoje por instância): firewall da Vercel ou armazenamento compartilhado.
2. Limpezas pequenas: `preferredEngine` e `switchEngineManually` do `AudioContext` não têm tela que os use; `public/assets/aistudio/` guarda um log colado da Vercel.
3. Áudio com a tela bloqueada no app instalado (PWA): decidido usar pelo navegador (T04); sem correção para o player do YouTube. O áudio nativo (rádios ao vivo) toca em segundo plano no app instalado. Descobertas, opções e frentes em aberto: [fontes de áudio e decisões](audio-sources-decisions.spec.md).

4. Crossfade entre faixas: **não viável** com o player do YouTube no iPhone (um só iframe, sem controle de volume por faixa fora do toque); revisitar se um dia houver arquivos de áudio próprios (ver as decisões de fontes de áudio).

Já resolvidas: feed offline (ver T15), playlists criadas pelo usuário (ver T14), qualidade da escolha do vídeo (ver T03), abuso e cota, limpeza do código Piped, desempenho de listas longas, fila além da página carregada e integração contínua.

## Testes automáticos que já passam

`npm test` (301 testes, 6 ignorados que dependem de rede) e `npm run test:e2e` (69 testes de ponta a ponta no Chromium com as rotas simuladas; contagens de 2026-10-28), `npm run lint`, `npm run build` e `npm run test:integrations:live` (smoke: prévias do Deezer, resolução de vídeos, iTunes, as 14 playlists das coleções e as rádios ao vivo). A integração contínua (`.github/workflows/ci.yml`) roda tipos, testes, build e ponta a ponta em todo PR e na `main`.

## Rodada 8: mudanças de 2026-11-15 e 16 (sem teste no aparelho)

### T31: enviar feedback (Ajustes > Ajuda)

1. Abra Ajustes > Ajuda > "Enviar feedback" com a conta logada. Escolha um tipo, escreva uma mensagem e envie: deve aparecer "Obrigado!".
2. Repita com a rede desligada (modo avião): a folha deve dizer que não foi enviado e manter o texto.
3. No Supabase (Table Editor, `app_feedback`), a linha deve ter o tipo, a mensagem e a versão do app.

Esperado: o envio funciona com a rede e falha com aviso sem a rede; nenhuma mensagem se perde.

### T32: painel de administrador (só a conta admin)

1. Em Ajustes > Painel de administrador, o bloco "Feedback dos usuários" lista os envios, do mais novo ao mais antigo, com o e-mail de quem enviou.
2. Em "Frequência e Usuários Ativos", o gráfico de 14 dias mostra hoje com quem abriu o app.
3. Com uma conta que não é admin, a linha "Administração" não aparece.

Esperado: as listas batem com o banco; nenhuma conta sem permissão vê esses dados.

### T33: contagem de uso diário (abrir e voltar)

1. Abra o app logado. No Supabase, `app_days` deve ter uma linha para hoje e a sua conta.
2. Coloque o app em segundo plano, passe um tempo, e volte a ele sem fechar: não deve haver uma segunda linha de hoje (é uma por dia).
3. Se a gravação falhar, o Diagnóstico de reprodução mostra uma linha `uso diário:` com o status; nada disso deve aparecer num dia normal.

Esperado: exatamente uma linha por pessoa e por dia, mesmo com várias voltas ao app.

### T34: rádio de artista

1. Busque um artista, abra a página e toque em "Iniciar rádio". A primeira faixa deve tocar e aparecer no mini player.
2. Deixe a rádio tocar até passar de 10 faixas: a fila deve continuar com faixas novas, sem parar.
3. Na aba Rádio, a estação de número igual ao do artista não deve aparecer marcada como "atual".

Esperado: a rádio toca e segue; falhas mostram o aviso "Não foi possível iniciar a rádio" e nada toca.

### T35: coleções novas (Rock Brasil, Reggaeton, Pop Brasil)

1. Na home, as três coleções aparecem com faixas. "Ver tudo" em cada uma abre a lista e carrega a próxima página ao rolar.
2. Tocar uma faixa de cada coleção toca a faixa e mostra o mini player com o nome dela.

Esperado: nenhuma coleção vazia; a descrição bate com as faixas (rock nacional dos anos 90, reggaeton, pop brasileiro dos anos 2000).

### T36: cartões que mudam com as curtidas

1. Com uma conta que nunca tocou nada de um artista, curta duas faixas dele. Sem tocar nada, a home deve passar a considerar esse artista (o cartão "Feito para você" ou "Estação de descoberta" muda).
2. Depois de tocar algumas faixas de outro artista, o cartão deve voltar a mostrar esse outro artista.

Esperado: o cartão reage na mesma sessão, sem recarregar o app; o nome do artista no cartão confere com o que foi curtido ou tocado.

### T37: retomar a faixa ao voltar ao app (INV-PLAY-29)

Confirma ou desmente a hipótese de que o iPhone aceita retomar sem toque a faixa completa. Faça no **app instalado** e, se quiser, repita no navegador.

1. Toque uma faixa completa e deixe tocar uns 30 segundos.
2. Vá para a tela inicial do iPhone, fique **1 minuto** fora e volte. Sem tocar em nada, anote: a música voltou sozinha? Do ponto em que parou? Apareceu ▶ ou algum aviso?
3. Repita bloqueando a tela com o botão lateral por 1 minuto.
4. Repita ficando fora **mais de 10 minutos**. Esperado: não volta sozinha; aparece o ▶ com o aviso.
5. Pause a faixa, saia e volte. Esperado: continua pausada.
6. Com a faixa tocando, saia e, se ela seguir tocando fora (ou depois de retomar o som pela tela de bloqueio), pause pelo fone ou pela tela de bloqueio e volte. Esperado: ▶, sem tocar sozinha (AC7); anote se o Diagnóstico diz `a faixa seguiu tocando`.
6. Copie o Diagnóstico: as linhas `retomada automática: …` dizem o que o app tentou e o resultado.

Esperado nos passos 2 e 3 (hipótese): volta sozinha; se o iPhone recusar, aparece `sem som em 6 s`, o ▶ e o aviso, sem a tela dizer "tocando". Registre o resultado na matriz no mesmo dia.

## Registro

| Teste | Data | Aparelho e navegador | Resultado | Observações |
| --- | --- | --- | --- | --- |
| T01 | | | ⬜ | |
| T02 | | | ⬜ | |
| T03 | | | ⬜ | |
| T04 | 2026-10-25 | iPhone 11, Microsoft Edge (navegador) e app instalado (PWA) | ⚠️ | No navegador: a faixa completa continua tocando com a tela bloqueada e com o app minimizado. No app instalado na tela inicial: o áudio para ao bloquear, e o play da tela de bloqueio não religa. Decisão: usar pelo navegador; o texto do modal de instalação avisa. Não testado: prévia de 30s no PWA, nem troca de aplicativo por 1 minuto. |
| T05 | | | ⬜ | |
| T06 | | | ⬜ | |
| T07 | | | ⬜ | |
| T08 | | | ⬜ | |
| T09 | | | ⬜ | |
| T10 | | | ⬜ | |
| T11 | | | ⬜ | |
| T12 | | | ⬜ | |
| T13 | | | ⬜ | |
| T14 | | | ⬜ | |
| T15 | | | ⬜ | |
| T16 | | | ⬜ | |
| T17 | | | ⬜ | |
| T18 | | | ⬜ | |
| T19 | | | ⬜ | |
| T20 | | | ⬜ | |
| T21 | | | ⬜ | |
| T22 | | | ⬜ | |
| T23 | | | ⬜ | |
| T24 | | | ⬜ | |
| T25 | | | ⬜ | |
| T26 | 2026-10-28 | iPhone, app instalado `f2abfa7520bc` | ⚠️ | A primeira faixa nova ("Memories") começou completa com "player liberado no toque" (carregado 5,3 s depois do toque, dentro da janela de 6 s). A segunda faixa nova ("For Freedom") não tocou de primeira ("sem som 6 s depois") porque o vídeo-reserva só rodava uma vez por sessão; o ▶ iniciou em 454 ms. Corrigido (refeito em todo toque com o player parado); falta repetir. A barra da faixa ficou com a duração do vídeo-reserva (0:19): corrigido. |
| T27 | 2026-10-28 | iPhone, app instalado `f2abfa7520bc` | ✅ | "Memories" e "For Freedom" voltaram a achar vídeo (2 versões, resolvido em 2,2 e 2,4 s). "Give Me Shelter" continua sem vídeo, e está certo: na busca só aparecem faixas dos Rolling Stones; o ranking recusa e toca a prévia. |
| T31 | | | ⬜ | |
| T32 | | | ⬜ | |
| T33 | | | ⬜ | |
| T34 | | | ⬜ | |
| T35 | | | ⬜ | |
| T36 | | | ⬜ | |
| T37 | | | ⬜ | |
