# Especificação: playlists colaborativas (esboço revisado)

Status: **decidida em 2026-12-23, implementação em etapas**: feitos a caixa de avisos (fase 0), o banco (COLAB-1) e o perfil (COLAB-2), os dois em 2026-12-24 com as migrações `0008` e `0009` aplicadas no Supabase; convidar, aceitar e recusar (COLAB-3), editar a duas (COLAB-4) e remover, sair, excluir e liberar (COLAB-5) implementados no branch; a migração `0010` (aviso de liberação) é aplicada depois de o app estar em produção. Primeira versão em 2026-11-02; **revisada no mesmo dia com as decisões do usuário** (seção abaixo). Pertence ao master [Contas e dados](../../masters/accounts-and-data.md). Rótulos de evidência: 🔎 lido no código deste repositório; 📖 fonte externa; 💭 hipótese ou estimativa minha, não medida.

## Objetivo

Uma pessoa registrada no app transforma uma playlist sua em **colaborativa com mais uma pessoa**, também registrada. Depois que a convidada aceita, as duas adicionam, removem e reordenam faixas na mesma lista e veem quem adicionou cada faixa.

## Decisões do usuário (2026-11-02)

| # | Decisão |
| --- | --- |
| 1 | O convite é por **busca e lista de pessoas dentro do app** (não por código). |
| 2 | A pessoa convidada **precisa aceitar** o convite. |
| 3 | A funcionalidade fica **bloqueada até haver notificações** dentro do app (push talvez depois). Ver a seção "Notificações" abaixo: a proposta é que a caixa de avisos dentro do app seja o desbloqueio, e o push venha depois. |
| 4 | Quem cria a playlist **não pode sair dela**. Pode **excluí-la**, o que desfaz o vínculo para as duas pessoas, e pode **remover a convidada**. |
| 5 | É **uma pessoa a mais**, nunca um grupo: no máximo duas participantes por playlist. |
| 6 | O limite é de **10 playlists colaborativas**. A pessoa vê o limite ao tentar convidar alguém, no momento de tornar uma playlist colaborativa. |
| 7 | Nada será implementado agora: só a spec, com uma proposta de interface e as lacunas a decidir. |

## Decisões de 2026-12-23

O usuário definiu o app como **hobby** (não negócio), tirou **compartilhar música** do escopo e escolheu a playlist colaborativa como a única frente desta rodada. Fecham as lacunas que estavam abertas (onde divergirem do texto mais abaixo, valem estas):

| Lacuna | Decisão |
| --- | --- |
| L2 | Ao recusar, cancelar, expirar, remover ou a convidada sair, a playlist **volta a ser só da dona**, com todas as faixas, e deixa de contar no limite. |
| L4 | Convite **expira em 30 dias**; depois de recusado pode convidar de novo; máximo de **10 convites por pessoa por dia**. |
| L6 | As **duas** adicionam, movem e removem qualquer faixa, com "desfazer"; só a dona renomeia e exclui. |
| L7 | Aviso em **tudo que muda o vínculo**: convite recebido, aceito, recusado, cancelado, expirado; convidada removida ou que saiu; playlist excluída. Mudança de faixas não avisa. Guarda por 90 dias (já implementado). |
| L8 | Push **fora desta rodada**. |
| Foto | JPEG, PNG ou WebP; corte quadrado; gravada em 512x512 comprimida; mínimo de 200 pixels de lado. |

Sem "Salvar uma cópia só minha": a L5 já decidiu que a convidada sai sem levar nada. L10 a L13 são escolhas técnicas e seguem a recomendação da tabela de lacunas.

## Cartões e critérios de aceite

A fila da esteira é local; esta seção é a cópia durável dos cartões. Todos têm risco alto (persistência e permissões). Nenhum cria função nova na Vercel: o cliente fala com o Supabase por RLS e funções do banco.

### COLAB-1: banco das playlists compartilhadas (migração `0008`)

- **AC1** O sistema SHALL permitir que só a dona e a convidada **ativa** leiam a lista e as faixas; um terceiro e a convidada pendente não leem faixas.
- **AC2** O sistema SHALL mudar o estado do convite somente por funções do banco (convidar, responder, cancelar, remover, sair, excluir); nenhum cliente grava convite ou aviso direto.
- **AC3** IF um convite ou um aceite levaria alguém a mais de 10 (participações ativas como dona ou convidada, mais convites pendentes da dona) THEN o sistema SHALL recusar com um código de erro próprio.
- **AC4** IF a pessoa já fez 10 convites no dia THEN o sistema SHALL recusar o seguinte.
- **AC5** WHEN um convite com mais de 30 dias for consultado ou respondido por qualquer das duas THEN o sistema SHALL desfazê-lo e avisar a dona uma única vez.
- **AC6** WHEN o vínculo mudar (os eventos da L7) THEN o sistema SHALL gravar o aviso à outra pessoa por `notify_user`, com título e texto em português e sem e-mail.
- **AC7** O sistema SHALL limitar a 500 faixas por playlist e forçar `added_by` à pessoa que grava; as duas inserem, movem e apagam quando ativa; só a dona renomeia e exclui.
- **AC8** IF a migração não estiver aplicada THEN o sistema SHALL seguir funcionando e `/api/health?deep=1` SHALL avisar com o id `migrations-shared-playlists`.

**Como ficou (2026-12-24; onde o esboço em "Banco" divergir, vale o arquivo `supabase/migrations/0008_shared_playlists.sql`):**

- Estado `solo` (sem convidada) além de `pending` e `active`: é o "só da dona" da L2. A lista continua nas tabelas compartilhadas; o app a cria (`id`, `owner_id`, `name`), renomeia e mexe nas faixas sob RLS, e até 100 por pessoa (o teto das pessoais).
- Funções: `invite_to_playlist(p_playlist, p_to)`, `respond_to_invite(p_playlist, p_accept)` (devolve `accepted`, `declined` ou `expired`), `cancel_invite(p_playlist)` (`cancelled` ou `expired`), `remove_guest`, `leave_playlist`, `delete_shared_playlist` e `pending_invites()`, que é a consulta do convite (desfaz os vencidos antes de responder; a convidada pendente vê por ela o nome e o número de faixas). Ler as tabelas direto não desfaz convite vencido.
- Erros (SQLSTATE): `CL001` limite de 10, `CL002` 10 convites no dia (dia de São Paulo; cancelar não devolve), `CL003` já há convite ou convidada, `CL004` não encontrada para quem chama, `CL005` pessoa inválida, `P0001` 500 faixas ou 100 listas.
- Avisos (`colab_invite`, `colab_accepted`, `colab_declined`, `colab_cancelled`, `colab_expired`, `colab_removed`, `colab_left`, `colab_deleted`): `payload` com `title`, `body`, `playlistId`, `playlistName`, `trackCount`, `actorId`, `actorName`. No `colab_expired`, `actorId` é a convidada que não respondeu. O aviso de convite não é apagado quando respondido: a tela confere em `pending_invites()` antes de oferecer "Aceitar".
- `colab_actor_name(p_user)` devolve "Alguém"; a `0009` o substitui com `create or replace`. A exigência de nome e foto (L3) não é conferida pelo banco na `0008`.
- Limites que protegem o aviso (teto de 2 KB): o nome tem no máximo 60 caracteres contando os espaços, e `colab_notify` corta o nome da playlist (60) e o de quem agiu (40). A faixa é um objeto com `id` não nulo igual a `track_id`.
- Nos avisos (`user_notifications`), a `0008` deixa `authenticated` só com `select` e `update (read_at)`: a `0007` só revogou de `anon`, e o padrão do Supabase concede tudo (AC2, INV-NOT-02).
- **Pendência anterior a este cartão, que bloqueia COLAB-3:** desde o commit `e17c32b` o cliente dos avisos lê `/rest/v1/notifications` (a tabela é `user_notifications`) e ignora `payload`; `npm run lint` e `tests/notifications.test.ts` falham por isso.

### COLAB-2: perfil com nome e foto (migração `0009`)

- **AC1** O sistema SHALL oferecer em Ajustes a edição do nome de exibição (1 a 40 caracteres) e da foto ou avatar.
- **AC2** O sistema SHALL gerar uma vez por conta um código de 4 dígitos, mostrado junto do nome ("Bruno #4821").
- **AC3** WHEN a pessoa enviar uma imagem JPEG, PNG ou WebP com ao menos 200 px de lado THEN o sistema SHALL oferecer o corte quadrado e gravar 512x512 comprimida.
- **AC4** IF o formato for outro ou a imagem for menor que 200 px THEN o sistema SHALL recusar com o motivo na tela.
- **AC5** O sistema SHALL oferecer a biblioteca Open Peeps com os arquivos no repositório; IF a licença CC0 não for confirmada no arquivo de licença da fonte THEN o trabalho SHALL parar e perguntar.
- **AC6** O sistema SHALL mostrar a imagem genérica a quem não escolheu foto, e ela não conta como perfil completo.
- **AC7** O sistema SHALL expor aos demais logados só nome, código e foto, nunca e-mail; só a própria pessoa altera o seu perfil.

**Como ficou (2026-12-24, migração `supabase/migrations/0009_profiles.sql`):**

- `profiles` (`user_id`, `display_name`, `code`, `photo`): logados leem essas quatro colunas de todos; cada um cria e altera o próprio; sem exclusão pelo app. Invariantes INV-PROF-01 a 03 no master.
- A foto é gravada na própria linha, como JPEG em data URL (sem Supabase Storage), ou é o caminho de um avatar do app. O app só grava JPEG, mesmo quando a origem é PNG ou WebP (a transparência vira branco).
- O nome não aceita caracteres invisíveis ou de direção (o U+200D só entre emojis ou letras de escritas que o usam) e precisa de ao menos um caractere que apareça; app e banco aplicam a mesma regra (INV-PROF-01).
- `colab_actor_name` passa a devolver o nome do perfil, sem o código.
- Avatares: 24 desenhos Open Peeps em `public/avatars/open-peeps/`. A licença CC0 1.0 foi lida no arquivo `LICENSE` do pacote `@dicebear/open-peeps` 9.4.3 (o openpeeps.com não abriu); detalhes em `public/avatars/README.md`.
- A foto do serviço de login (L3) não se aplica: o login é por código no e-mail e não traz foto.

### COLAB-3: convidar, aceitar e recusar (depende de COLAB-1 e COLAB-2)

- **AC1** WHEN a dona tocar em "Colaborar" THEN o sistema SHALL mostrar "N de 10 playlists colaborativas", a busca e a lista de pessoas com perfil completo, sem ela própria.
- **AC2** IF quem convida ou aceita não tiver nome e foto THEN o sistema SHALL explicar e levar à edição do perfil.
- **AC3** IF o limite de 10 foi atingido THEN o sistema SHALL mostrar o motivo no lugar da busca.
- **AC4** WHEN o convite for enviado THEN o sistema SHALL mostrar "Convite enviado a <nome> · aguardando", com a opção de cancelar.
- **AC5** WHEN a convidada abrir os Avisos THEN o sistema SHALL mostrar quem convidou, o nome e o número de faixas, com "Aceitar" e "Recusar".
- **AC6** WHEN aceitar THEN a playlist SHALL aparecer na lista das duas, com "com <nome>"; WHEN recusar, cancelar ou expirar THEN SHALL voltar a ser só da dona, com as faixas.
- **AC7** IF não houver rede THEN o sistema SHALL avisar e não enfileirar a ação de convite.
- **AC8** A mudança da playlist pessoal para a compartilhada SHALL não perder faixas nem recriar a pessoal em outro aparelho da mesma conta.

**Como ficou (2026-12-24):**

- Mudança da pessoal (L10): a lista compartilhada leva o mesmo id; grava as faixas, convida e só então a pessoal é apagada, quando a lista é lida com o convite. Recusa do banco desfaz a lista recém-criada. Outro aparelho da mesma conta acrescenta só as faixas que nunca enviou (as já enviadas que faltam na compartilhada foram tiradas de propósito) e não recria a pessoal; se o envio dele é recusado porque a playlist saiu da conta, as outras mudanças do mesmo envio seguem (INV-COLAB-08). Uma lista só da dona que nunca chegou ao convite (envio cortado pela rede) não é mostrada, e a tentativa seguinte a exclui e cria de novo (INV-COLAB-08).
- Até o COLAB-4 (abaixo), a lista compartilhada (inclusive a que voltou a ser só da dona) só toca: não recebe, remove nem reordena faixas, não aparece em "Adicionar à playlist", e não se renomeia nem se apaga (isso é do COLAB-5). É o que impede liberar este cartão sozinho: a L10 diz que a dona edita normalmente enquanto espera.
- "Aceitar" sem nome e foto explica, abre a edição do perfil e, completo o perfil, conclui o aceite. "Recusar" não exige perfil.
- As últimas listas lidas ficam no armazenamento da conta no aparelho, para aparecerem sem rede.

### COLAB-4: editar a duas (depende de COLAB-3)

- **AC1** WHEN qualquer das duas adicionar, remover ou mover uma faixa THEN a outra SHALL ver a mudança ao abrir a playlist ou voltar ao app.
- **AC2** O sistema SHALL mostrar quem adicionou cada faixa e oferecer "desfazer" ao remover.
- **AC3** IF faltar rede THEN a operação de faixa SHALL ficar numa fila local e ser reenviada sem duplicar; a recusada pelo banco SHALL ser descartada com aviso.
- **AC4** WHEN as duas mexerem ao mesmo tempo THEN a ordem SHALL convergir na leitura seguinte.
- **AC5** As playlists pessoais SHALL continuar no instantâneo da conta, sem mudança.
- **AC6** WHEN a lista estiver compartilhada mas sem convidada ativa (convite pendente, ou voltou a ser só da dona) THEN a dona SHALL poder adicionar, remover e mover faixas como antes.
- **AC7** O sistema SHALL não perder faixa enviada por outro aparelho durante o convite, nem trazer de volta faixa removida (app fechado no meio do convite, ou remoção sem rede numa playlist já movida). Riscos residuais do COLAB-3. A sincronização da conta (`userDataSync.ts`, `userDataRemote.ts`) faz parte dos arquivos deste cartão.

**Como ficou (2026-12-24, sem SQL novo):**

- Quem vê a lista compartilhada edita: adiciona pela folha "Adicionar à playlist", remove pela linha e move em "Reordenar" (sem "A–Z" nem "Músicas Sugeridas", que continuam só nas pessoais). A lista aparece em trechos "Adicionada(s) por você / <nome>".
- "Desfazer": a remoção fica 6 s na fila antes de sair (ou sai quando o app vai para o fundo); desfazer a descarta, e a faixa volta ao lugar com quem a adicionou (o banco força `added_by`, então regravar trocaria o nome).
- Fila e ordem: INV-COLAB-02 a 04 no master. A leitura e o envio correm em sequência, para uma leitura não desfazer na tela o que acabou de sair.
- AC7: ver INV-COLAB-08 no master, com as duas janelas de uma chamada que sobram.

### COLAB-5: remover, sair, excluir e liberar (depende de COLAB-4)

- **AC1** A dona SHALL poder remover a convidada e excluir a playlist, e SHALL não ver "Sair".
- **AC2** A convidada SHALL poder sair, perdendo o acesso; as faixas que adicionou ficam com a dona.
- **AC3** Cada uma dessas ações SHALL pedir confirmação que diga o efeito para as duas pessoas.
- **AC4** WHEN a funcionalidade for liberada THEN cada conta SHALL receber um aviso, uma única vez, pedindo para completar nome e foto.

**Como ficou (2026-12-24; INV-COLAB-10 e 11 no master):**

- Dona: lápis (renomear) sempre; na lista ativa, "⋯" com "Remover <nome>" e "Excluir playlist"; com convite pendente ou só dela, a lixeira "Excluir playlist". Convidada: "⋯" com "Sair da playlist".
- Confirmações: excluir com convidada, `Isto apaga "Treino" para você e para Ana. Não dá para desfazer.` (sem o artigo "a" do esboço, que dependeria do gênero do nome); com convite pendente, diz que o convite deixa de valer; só da dona, que as músicas continuam no app. Remover: `Ana perde o acesso. As faixas ficam com você.` Sair: `Você perde o acesso a "Treino". As faixas que você adicionou ficam com Bruno.` Cancelar convite segue sem confirmação.
- Renomear vai pela fila de operações (seção "Sincronização"), vale sem rede e é enviado depois; remover, sair e excluir exigem rede.
- Sair envia antes o que a convidada ainda não enviou; se não conseguir, ela não sai e a tela explica. Quem é removida sem ter enviado perde essas mudanças, com o aviso de mudança recusada.
- Aviso de liberação: `supabase/migrations/0010_shared_playlists_release.sql`. **Ordem:** publicar o app em produção, conferir, e só então executar a migração no SQL Editor. Reexecutar não repete o aviso.
- Risco que sobra: outro aparelho da mesma conta da dona que ainda tenha a cópia pessoal antiga (não sincronizou desde o convite) e tenha alguma mudança pendente pode recriar a playlist como pessoal depois de a compartilhada ser excluída, porque o banco não guarda o registro da exclusão. Não há perda de faixas; é apagar de novo.

## Fora de escopo (por enquanto)

- Grupos com mais de duas pessoas, papel de leitor, links ou códigos de convite.
- Ouvir junto em tempo real (sincronizar a reprodução entre aparelhos).
- Convidar quem não tem conta (o app é fechado por convite do administrador, INV-AUTH).
- Comentários, curtidas e perfis públicos.
- Offline de faixa: descartado em definitivo ([decisões de áudio](audio-sources-decisions.spec.md)).

## O que existe hoje (e o que isso impõe)

- 🔎 Playlists são **por usuário**: `playlists` (dono `user_id`, nome de 1 a 60 caracteres) e `playlist_tracks` (chave `(playlist_id, track_id)`, `track` em jsonb de até 8 KB, `position` inteiro) em `supabase/migrations/0001_init.sql`. O RLS é "só o dono". Gatilhos: 100 playlists por usuário, 500 faixas por playlist.
- 🔎 O cliente sincroniza as playlists como **um instantâneo da conta** (`UserDataSnapshot`, `src/utils/userData.ts`): envia a diferença entre o antes e o depois e, ao abrir ou voltar ao primeiro plano (no máximo a cada 30 s, `SyncAgent`), lê tudo e junta com o local. Não há Realtime.
- 🔎 Toda chamada ao Supabase usa o token da pessoa com RLS (`createRestCaller`). Não existe perfil nem nome de exibição: o banco só tem `auth.users`, e o e-mail nunca vai ao cliente nem ao log (INV-OBS).
- 🔎 Na tela da playlist (`LibraryScreen`) há hoje três ações: Tocar, Renomear (lápis) e Apagar (lixeira). Na Biblioteca, a linha "Playlists" abre a lista, e "Adicionar à playlist" é uma folha (`AddToPlaylistSheet`).
- 🔎 Não existe nenhum mecanismo de **aviso para outra pessoa**: nada além dos dados da própria conta.

## Estados de uma playlist

```text
Pessoal --(Convidar)--> Convite pendente --(aceita)--> Colaborativa
   ^                          |                              |
   |<---(cancelar / recusar / expirar)                       |-- dona remove a convidada --> volta a "só da dona"*
   |                                                         |-- convidada sai ----------> volta a "só da dona"*
   |                                                         '-- dona exclui -------------> some para as duas
```

\* O que acontece com a playlist quando ela volta a "só da dona" é a lacuna **L2** abaixo: pessoal, ou colaborativa sem convidada.

## Fluxo

**Dona (quem cria):**
1. Abre uma playlist pessoal, toca em **Colaborar** (novo botão ao lado de Renomear e Apagar).
2. Vê a folha "Convidar para colaborar": o contador de limite no topo ("3 de 10 playlists colaborativas"), a busca de pessoas e a lista.
3. Escolhe uma pessoa e confirma. O convite fica **pendente** e a playlist mostra "Convite enviado a Ana · aguardando".
4. Pode **cancelar o convite** enquanto estiver pendente. Depois de aceito, pode **remover a convidada** ou **excluir a playlist**; não pode sair.

**Convidada:**
1. Ao abrir o app vê o aviso de convite (ver "Notificações"): quem convidou, o nome da playlist e quantas faixas tem.
2. **Aceita** (a playlist aparece na lista dela, com o ícone de colaborativa) ou **recusa** (a dona é avisada).
3. Depois de aceita, pode editar as faixas e **sair** (lacuna **L5**: o usuário ainda não decidiu se a convidada pode sair; a recomendação é que sim).

## Notificações (a dependência que bloqueia a funcionalidade)

O convite precisa chegar à convidada, e hoje o app não tem como avisar uma pessoa de algo que outra fez.

- **Proposta: dois níveis.** (1) **Avisos dentro do app**: uma caixa de avisos que a pessoa vê quando abre o app, com contador na aba Biblioteca e uma linha "Avisos" no topo da Biblioteca. Para 3 a 5 pessoas isso já cumpre o papel de "notificação" do convite e **desbloqueia a funcionalidade** sem esperar o push. (2) **Push** (aviso no aparelho com o app fechado) vem depois, como melhoria.
- **Banco:** uma tabela genérica `user_notifications` (`id`, `user_id`, `kind`, `payload` jsonb, `created_at`, `read_at`), com RLS "só a dona lê e marca como lida" e gravação só por funções do servidor (`security definer`), nunca direto pelo cliente. Serve ao convite e a qualquer aviso futuro (episódio novo de podcast, por exemplo).
- **Eventos que geram aviso** (proposta): convite recebido, convite aceito, convite recusado, convite cancelado, convidada removida, convidada saiu, playlist excluída pela dona.
- **Push (depois):** 📖 o Web Push funciona em apps da tela inicial do iOS 16.4 ou mais novo, só depois de instalado e com um toque da pessoa autorizando, e há relatos de assinaturas que somem ([fontes na descoberta de funcionalidades](feature-discovery.spec.md), item D11). Exige chave VAPID, uma tabela de assinaturas, um service worker que recebe o push e um envio pelo servidor; 🔎 hoje são 9 das 12 funções da Vercel usadas, então cabe, de preferência dentro de uma rota existente. O plano gratuito da Vercel só permite tarefa agendada uma vez por dia (📖 conferido na descoberta), o que não atrapalha: o push sai no momento do evento, não por agendamento.
- **Sem a caixa de avisos não há como a convidada saber do convite**: por isso ela vem antes de qualquer outra fase.

## Banco (esboço da migração `0008`, aplicada à mão no SQL Editor como as anteriores; a `0007` já é a caixa de avisos)

Com duas pessoas por playlist o modelo fica menor do que na primeira versão (sem tabela de membros nem códigos de convite):

```sql
create table public.profiles (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 40)
  -- + índice único em lower(display_name) se os nomes tiverem de ser únicos (lacuna L3)
);

create table public.shared_playlists (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null references auth.users (id) on delete cascade,
  guest_id   uuid references auth.users (id) on delete set null,
  status     text not null check (status in ('pending', 'active')),  -- pending: convite enviado, ainda não aceito
  name       text not null check (char_length(btrim(name)) between 1 and 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (guest_id is distinct from owner_id)
);

create table public.shared_playlist_tracks (
  playlist_id uuid not null references public.shared_playlists (id) on delete cascade,
  track_id    text not null check (char_length(track_id) between 1 and 64),
  track       jsonb not null check (pg_column_size(track) <= 8192 and (track ->> 'id') = track_id),
  position    double precision not null,
  added_by    uuid references auth.users (id) on delete set null,
  added_at    timestamptz not null default now(),
  primary key (playlist_id, track_id)
);

create table public.user_notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  kind       text not null,
  payload    jsonb not null default '{}',
  created_at timestamptz not null default now(),
  read_at    timestamptz
);
```

**Funções `security definer` (com `search_path` fixo)**, que são o único caminho para mudar o estado do convite e para gerar avisos:

- `invite_to_playlist(playlist, to_user)`: confere que a chamadora é a dona, que não há convidada nem convite pendente, o **limite de 10 de cada lado conforme a lacuna L1**, e grava o aviso à convidada.
- `respond_to_invite(playlist, accept)`: só a convidada; confere o limite dela ao aceitar; vira `active` ou desfaz; avisa a dona.
- `cancel_invite(playlist)`, `remove_guest(playlist)`, `leave_playlist(playlist)` (convidada) e a exclusão pela dona, cada uma gerando o aviso correspondente.

**RLS:** a dona lê e altera a própria playlist compartilhada; a convidada lê **só quando `status = 'active'`** (enquanto pendente ela só vê o convite no aviso, que já traz o nome e o número de faixas, não as faixas); as faixas seguem a mesma regra e **as duas participantes** inserem, movem e apagam faixas quando ativa, com `added_by` forçado ao próprio usuário por gatilho. `profiles`: cada pessoa grava o próprio; leitura conforme a lacuna **L3**. `user_notifications`: só a dona do aviso lê e marca como lido.

**Gatilhos de limite:** 10 playlists colaborativas por pessoa (como decidido; contagem na lacuna **L1**), 500 faixas por playlist, 10 convites por pessoa por dia (contra abuso).

## Sincronização

- 🔎 O instantâneo da conta **não serve** para a lista compartilhada: se os dois aparelhos o usassem para a mesma playlist, a diferença de um apagaria o que o outro acabou de adicionar, e "apagar" para a convidada teria de significar "sair", não "excluir". Por isso a lista compartilhada usa **tabelas separadas** e um caminho de sincronização **por operação** (adicionar, remover, mover, renomear), no estilo do histórico e da posição de podcasts (`playHistorySync`, `podcastProgressSync`), com fila local para operações sem rede. As playlists pessoais continuam no instantâneo, sem mudança. Esta escolha é a lacuna **L9**.
- Leitura da lista inteira ao abrir a playlist e ao voltar ao primeiro plano (a mesma janela de 30 s). Com duas pessoas, a **posição fracionária** com desempate por `added_at` e `track_id` basta; vale a última gravação por faixa e a ordem converge na próxima leitura.
- 💭 Realtime fica fora: o iPhone congela a página quando nada toca (T32), e a atualização ao abrir e ao voltar atende duas pessoas.
- Ações de convite (convidar, aceitar, recusar, remover) **exigem rede**: não entram na fila local.
- Sem a migração, o app segue funcionando e a opção de colaborar some (como `podcastsMissing`); `/api/health?deep=1` avisa com um id novo (`migrations-shared-playlists`, nível aviso).

## Limite de 10 e como mostrá-lo

O usuário quer que o limite apareça **ao tentar convidar**. Proposta: aparecer em três lugares, sempre no mesmo formato "N de 10 playlists colaborativas":

1. No topo da folha "Convidar para colaborar" (o lugar pedido).
2. Como legenda do botão Colaborar (quando restam poucas) e como motivo quando está desabilitado.
3. Na tela de Avisos, quando a convidada não pode aceitar por estar no limite dela.

Ao chegar a 10: o botão Colaborar abre a mesma folha, mas no lugar da busca mostra "Você já tem 10 playlists colaborativas. Exclua uma, ou peça para a outra pessoa remover você, para criar outra." com atalho para a lista das colaborativas.

## Interface proposta

Princípios: um caminho curto (três toques para convidar), o limite sempre visível quando importa, o estado da playlist legível de relance, e nenhuma ação destrutiva sem explicar o efeito para as **duas** pessoas. Seguir o design system atual: folhas de baixo com `--safe-bottom`, ícones do `lucide-react`, o mesmo estilo de `NameDialog` e da fila reordenável. **Esboço visual antes de implementar**, como foi feito com os podcasts.

**1. Tela da playlist, pessoal (hoje: Tocar, lápis, lixeira)**

```text
 ┌──────────────────────────────────┐
 │  [ ▶ Tocar ]   ✎    👥    🗑      │   ← novo: 👥 "Colaborar"
 │                                  │
 │  Faixa 1                         │
 └──────────────────────────────────┘
```

**2. Folha "Convidar para colaborar"** (abre de 👥; o limite no topo)

```text
 ┌──────────────────────────────────┐
 │  Convidar para colaborar      ✕  │
 │  3 de 10 playlists colaborativas │   ← o limite, como pedido
 │  ┌────────────────────────────┐  │
 │  │ 🔍 Buscar pessoa           │  │
 │  └────────────────────────────┘  │
 │   (A)  Ana                       │
 │   (B)  Bruno                     │
 │   (C)  Carla                     │
 │  Uma pessoa por playlist. Ela    │
 │  precisa aceitar o convite.      │
 └──────────────────────────────────┘
```

Tocar numa pessoa abre a confirmação: **"Convidar Ana para 'Treino'? Ela precisa aceitar. A playlist continua sua; se ela recusar, nada muda."** com os botões "Enviar convite" e "Cancelar".

**3. Tela da playlist, com convite pendente**

```text
 │  Treino                                  │
 │  ⏳ Convite enviado a Ana · aguardando    │
 │  [ ▶ Tocar ]  ✎  ✕ Cancelar convite  🗑  │
```

**4. Tela da playlist, colaborativa ativa**

```text
 │  Treino                          👥 com Ana │
 │  [ ▶ Tocar ]  ✎  ⋯                          │
 │   Faixa 1                       adicionada por Ana  │
 ⋯ (dona): "Remover Ana", "Excluir playlist"
 ⋯ (convidada): "Sair da playlist"
```

A dona não vê "Sair". Em "Excluir playlist" a confirmação explica: **"Isto apaga 'Treino' para você e para a Ana. Não dá para desfazer."** Em "Remover Ana": "Ana perde o acesso. As faixas ficam com você."

**5. Avisos (caixa dentro do app)**

```text
 Biblioteca (aba com contador ①)
 ┌──────────────────────────────────┐
 │ 🔔  Avisos                    ①  >│   ← linha nova no topo da Biblioteca
 │ ♫   Playlists                  7  >│
 └──────────────────────────────────┘

 Avisos:
 ┌──────────────────────────────────┐
 │ Bruno convidou você para         │
 │ "Treino" (24 faixas)             │
 │  [ Aceitar ]   [ Recusar ]       │
 ├──────────────────────────────────┤
 │ Ana aceitou o convite para       │
 │ "Treino"                      ✓  │
 └──────────────────────────────────┘
```

Um aviso novo também aparece como faixa discreta no topo do Início, enquanto não for lido, para quem não vai à Biblioteca.

**6. Lista de playlists:** as colaborativas ficam **na mesma lista**, com o ícone 👥 e o subtítulo "com Ana" (ou "convite pendente"); sem seção separada, porque são no máximo 10.

**Textos curtos** (Português, tom do app): "Colaborar", "Convidar para colaborar", "Convite enviado a <nome> · aguardando", "<nome> convidou você para <playlist>", "Aceitar", "Recusar", "Cancelar convite", "Remover <nome>", "Excluir playlist", "Sair da playlist", "<N> de 10 playlists colaborativas".

## Lacunas e decisões

Cada linha tem a **recomendação** que eu adotaria se o usuário concordar. "Decidida" são as que o usuário já fechou; as demais estão abertas.

| # | Lacuna | Recomendação |
| --- | --- | --- |
| L1 | **O limite de 10 conta o quê?** Só as que a pessoa criou, ou também as em que é convidada? Convites pendentes contam? | **Decidida (2026-11-19): contar pendentes.** Conta toda participação ativa (como dona ou convidada) e os convites pendentes da dona: assim ninguém passa de 10 e o convite não vira um jeito de driblar o limite. A convidada confere o limite dela ao aceitar. |
| L2 | **O que acontece com a playlist ao recusar, cancelar, remover ou a convidada sair?** | Volta a ser **pessoal da dona** (sem convidada), saindo do limite. As faixas ficam com a dona. |
| L3 | **Diretório de pessoas: privacidade e nomes.** Todo registrado enxerga o nome de todos (é o que a busca por lista exige). Nomes repetidos ("Ana", "Ana")? Quem ainda não definiu o nome? | **Decidida (2026-11-19): a busca mostra só o nome de exibição (nunca e-mail).** Quem não tem nome **e foto** definidos não pode enviar convite nem aceitar um: o app mostra a mensagem pedindo para completar o perfil e leva à tela de editar perfil. Quando a funcionalidade for liberada, os usuários recebem um aviso pedindo que atualizem os dados. A regra vale **só para playlists colaborativas** (convidar e aceitar); playlists pessoais seguem livres. **Nomes repetidos:** a busca mostra um código curto de 4 dígitos (ex.: "Bruno #4821"), gerado uma vez por conta. **Foto (decidido em 2026-11-19):** a pessoa escolhe um **avatar da biblioteca do app** ou **envia uma imagem própria**. Por padrão, o app tenta a foto do serviço de login, se existir; se não existir, usa uma **imagem genérica** que indica "sem foto definida", só para não deixar espaço quebrado. A imagem genérica **não** basta para convidar ou aceitar: é preciso escolher um avatar ou enviar foto própria (decidido em 2026-11-19). A biblioteca de avatares será o conjunto **Open Peeps (licença CC0)**, com os arquivos no próprio repositório, sem chamada de rede (decidido em 2026-11-19). Antes de incluir as imagens, confirmar a licença no arquivo LICENSE da fonte escolhida. |
| L4 | **Ciclo de vida do convite.** Validade, recusa, convites repetidos. | Um pendente por playlist; **expira em 30 dias** (aviso à dona); depois de recusado, a dona pode convidar de novo, com o limite de 10 convites por dia contra abuso. |
| L5 | **A convidada pode sair?** (O usuário só disse que a criadora não pode.) E o que ela leva ao sair ou ser removida? | **Decidida (2026-11-19): pode sair, sem cópia.** Ao sair, ela perde o acesso e as faixas que adicionou continuam na playlist da dona. Ela não leva nada. A exclusão pela dona avisa as duas no diálogo. |
| L6 | **Permissões dentro da lista.** Quem renomeia e exclui? A convidada pode apagar faixas da dona? | Só a dona renomeia e exclui; as duas adicionam, movem e removem faixas, com um "desfazer" curto ao remover (como a fila). |
| L7 | **Quais eventos geram aviso** e por quanto tempo ficam. | Os sete listados em "Notificações"; mantidos por 90 dias; avisos de convite saem quando respondidos. |
| L8 | **Push.** Entra agora ou depois? Hoje o desbloqueio proposto é a caixa de avisos. | **Depois.** A caixa de avisos basta para duas pessoas; o push traz custo (chave, assinaturas, service worker, envio) e é instável no iPhone, e o usuário disse "talvez". |
| L9 | **Motor de sincronização: tabelas novas ou reaproveitar as playlists existentes.** Com só duas pessoas, reaproveitar parece mais barato, mas "apagar" na conta da convidada teria de virar "sair", e as posições inteiras colidem quando as duas adicionam ao mesmo tempo. | **Decidida (2026-11-19): tabelas separadas**, pelos dois motivos ao lado; o instantâneo pessoal fica intocado. |
| L10 | **Converter ao convidar ou ao aceitar?** Mover a playlist para as tabelas compartilhadas já no convite (a dona edita normalmente enquanto espera) ou só quando a convidada aceita. | **Ao convidar**, feito pelo aparelho da dona com operações comuns (cria a lista compartilhada, apaga a pessoal); no pendente ela já existe só para a dona. Converter no aceite exigiria o servidor ler a lista pessoal da dona, o que o RLS proíbe, e a cópia no servidor pode recriar a playlist pessoal depois no instantâneo. |
| L11 | **Conta apagada pelo administrador.** | A playlist da dona some junto (cascata); se for a convidada, a lista volta à dona (L2). Aviso só se der tempo: 💭 sem garantia, porque o aviso depende da conta apagada. |
| L12 | **A mesma pessoa em vários aparelhos** vê o convite e o estado em todos? | Sim: os avisos e o estado vêm da conta, não do aparelho; as ações de convite exigem rede. |
| L13 | **Os dois ao mesmo tempo na mesma lista.** | Posição fracionária com desempate e leitura ao abrir e ao voltar; conflito raro com duas pessoas. Cobrir em teste com simulação. |

## Testes e invariantes propostos

Ids provisórios: viram `INV-…` no master [Contas e dados](../../masters/accounts-and-data.md) quando houver implementação. Já definidos lá (COLAB-1): `INV-COLAB-01`, `INV-COLAB-06` (parte do banco) e `INV-COLAB-07` (faixas), com testes em `tests/db/schema.test.ts`.

- `INV-COLAB-01` (banco, PGlite com 3 usuários): só dona e convidada ativa leem a lista e as faixas; um terceiro não lê nada; a convidada pendente não lê as faixas; o limite de 10 vale conforme a L1; ninguém grava convite ou aviso direto.
- `INV-COLAB-02` (unitário): a posição fracionária mantém a ordem sob inserções e movimentos concorrentes e converge com o desempate.
- `INV-COLAB-03` (unitário): a fila local reenvia a operação de faixa sem duplicar e descarta a recusada pelo RLS; as ações de convite não entram na fila.
- `INV-COLAB-04` (e2e, duas contas no mesmo teste): a dona convida, a convidada vê o aviso, aceita, as duas adicionam e veem a mesma ordem e o "adicionada por"; a dona não vê "Sair"; excluir some para as duas.
- `INV-COLAB-05`: o limite aparece na folha de convite ("N de 10 playlists colaborativas") e, no limite, impede o convite com o texto de motivo.
- `INV-COLAB-06`: nenhum e-mail chega ao cliente nem aos logs por causa da funcionalidade.
- O mock de login dos e2e (`tests/e2e/supabaseMock.ts`) hoje cria uma conta por teste; precisará **compartilhar dados entre duas contas** no mesmo teste.

## Fases sugeridas

0. **Caixa de avisos dentro do app** (`user_notifications`, tela Avisos, contador, aviso no Início). Vale por si só e desbloqueia o resto. **Feita em 2026-11-19** (migração `0007_user_notifications.sql`, aplicar à mão no SQL Editor; invariantes INV-NOT-01 a 03 no master de contas e dados). Ainda sem produtor de avisos: os convites entram na fase 3.
1. **Banco e testes** da colaboração (migração `0008`, RLS, funções, gatilhos), sem interface.
2. **Nome de exibição, foto e a busca de pessoas.** Foto enviada pela pessoa (requisitos do usuário, 2026-11-19): aceitar só formatos de imagem compatíveis com a web; validar a resolução (a densidade em DPI é metadado de impressão e não entra na conta; o que pesa é a largura e a altura em pixels); comprimir antes de gravar, para não onerar o armazenamento; e, quando a imagem não for quadrada, oferecer um corte 1:1 antes de gravar. Ainda por decidir: formatos aceitos, dimensão final e a qualidade da compressão (ver a pergunta registrada em 2026-11-19).
3. **Convidar, aceitar e recusar**, com o estado pendente.
4. **Editar em conjunto** (adicionar, remover, mover, "adicionada por", fila local).
5. **Remover convidada, sair, excluir.**
6. Depois, opcional: push.

## Riscos

| Risco | Tratamento |
| --- | --- |
| A mudança de privacidade (todos veem a lista de nomes) | Decidir na L3 e documentar no master |
| O instantâneo pessoal recriar uma playlist já movida para o compartilhado | Mover pelo aparelho da dona com operações comuns (L10) e teste de dois aparelhos da mesma conta |
| Convite que nunca é visto porque a pessoa não abre o app | Expira em 30 dias (L4); o push resolve depois (L8) |
| Aplicar a migração à mão no Supabase | É o fluxo das migrações `0001` a `0004`; o app tolera a falta |
| Custo no plano gratuito do Supabase | 💭 Texto pequeno e duas pessoas por lista; conferir os limites oficiais antes de ligar (não verificados aqui) |
