-- Liberação das playlists colaborativas (COLAB-5, INV-COLAB-11): cada conta recebe, uma única vez, um aviso pedindo
-- para completar nome e foto.
--
-- QUANDO aplicar: só DEPOIS de o app com as playlists colaborativas completas (COLAB-3 a 5) estar publicado em
-- produção. Aplicada antes, as pessoas leem sobre algo que o app delas ainda não tem.
-- Como aplicar: Supabase > SQL Editor > cole este arquivo inteiro e execute (depois das migrações 0001 a 0009).
-- O app não depende desta migração: sem ela só não há o aviso.
--
-- Pode ser executada de novo: quem já recebeu não recebe outra vez, mesmo que o aviso já tenha sido apagado da caixa
-- (os avisos duram 90 dias), porque o registro de quem recebeu fica na tabela abaixo. Só uma conta que nunca o
-- recebeu (criada depois da execução anterior) o recebe ao reexecutar.

create table if not exists public.colab_release_notices (
  user_id uuid primary key references auth.users (id) on delete cascade,
  sent_at timestamptz not null default now()
);

-- Só o banco mexe: RLS sem política, e sem o que o padrão do Supabase concede a tabelas novas
alter table public.colab_release_notices enable row level security;
revoke all on public.colab_release_notices from anon, authenticated;
grant all on public.colab_release_notices to service_role;

-- Um comando só: o registro e o aviso entram juntos, ou nenhum dos dois
with due as (
  insert into public.colab_release_notices (user_id)
  select id from auth.users
  on conflict (user_id) do nothing
  returning user_id
)
select public.notify_user(user_id, 'colab_release', jsonb_build_object(
  'title', 'Playlists colaborativas',
  'body', 'Agora você pode dividir uma playlist com mais uma pessoa. Para convidar ou aceitar um convite, complete seu nome e foto em Ajustes > Editar perfil.'
))
from due;
