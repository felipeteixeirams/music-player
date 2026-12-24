-- Perfil da pessoa: nome de exibição, código de 4 dígitos e foto (COLAB-2, INV-PROF-01 a 03).
--
-- Como aplicar: Supabase > SQL Editor > cole este arquivo inteiro e execute (depois das migrações 0001 a 0008).
-- Pode ser executado de novo sem efeito. Enquanto não for aplicada, o app segue como antes (o perfil aparece
-- indisponível).
--
-- Como funciona:
--   * Quem está logado lê de todos só id, nome, código e foto (a tabela não tem e-mail). Cada pessoa grava o seu.
--   * O código é sorteado pelo banco quando o perfil é criado e não muda. Não há exclusão pelo app (assim o
--     código continua o mesmo); apagar a conta apaga o perfil.
--   * A foto é um avatar que vem com o app ou um JPEG embutido (o app corta e reduz a 512x512 antes de gravar).
--     Endereço de fora e SVG enviado são recusados: a foto é mostrada a outras pessoas.
--   * Os avisos da colaboração (0008) passam a levar o nome do perfil.

create table if not exists public.profiles (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  -- O limite vale para o texto bruto (com os espaços)
  -- Recusa o que não aparece ou inverte o texto (as mesmas listas de src/utils/profile.ts): deixaria dois nomes
  -- iguais na tela ou um nome em branco. O U+200D só entra entre emojis ou letras de escritas que o usam, e os
  -- caracteres de etiqueta só depois da bandeira preta
  display_name text not null check (
    char_length(display_name) <= 40
    and display_name !~ '[[:cntrl:]]'
    and display_name !~ '[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B\u200C\u200E\u200F\u2028-\u202E\u2060-\u206F\u2800\u3164\uFEFF\uFFA0\uFFF9-\uFFFB]'
    and regexp_replace(display_name, '\U0001F3F4[\U000E0020-\U000E007E]+\U000E007F', '', 'g') !~ '[\U000E0000-\U000E007F]'
    and display_name !~ '(^|[\u0001-\u08FF[:space:]\u00A0\u1680\u2000-\u200A\u200D\u202F\u205F\u3000])\u200D'
    and display_name !~ '\u200D($|[\u0001-\u08FF[:space:]\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000])'
    -- Ao menos um caractere que aparece sozinho
    and display_name ~ '[^[:space:]\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000\u0300-\u036F\u200D\uFE00-\uFE0F\U000E0100-\U000E01EF]'
  ),
  code         text not null default lpad(floor(random() * 10000)::integer::text, 4, '0') check (code ~ '^[0-9]{4}$'),
  photo        text check (photo is null or (char_length(photo) <= 200000
                                    and (photo ~ '^/avatars/open-peeps/[a-z0-9-]{1,40}\.svg$'
                                         or photo ~ '^data:image/jpeg;base64,/9j/[A-Za-z0-9+/]*={0,2}$'))),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select to authenticated
  using (true);

drop policy if exists profiles_insert on public.profiles;
create policy profiles_insert on public.profiles
  for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- O padrão do Supabase dá tudo a anon e authenticated nas tabelas novas: revoga e concede só o necessário, por coluna
revoke all on public.profiles from anon, authenticated;
grant select (user_id, display_name, code, photo), insert (user_id, display_name, photo), update (display_name, photo)
  on public.profiles to authenticated;
grant all on public.profiles to service_role;

-- O código é sempre o do banco, mesmo que uma permissão volte por engano
create or replace function public.profile_before_write() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then
      new.code := lpad(floor(random() * 10000)::integer::text, 4, '0');
    end if;
  else
    if auth.uid() is not null then
      new.code := old.code;
    end if;
    new.updated_at := now();
  end if;
  return new;
end $$;

drop trigger if exists profiles_before_write on public.profiles;
create trigger profiles_before_write before insert or update on public.profiles
  for each row execute function public.profile_before_write();

-- O nome mostrado nos avisos (substitui o "Alguém" fixo da 0008). Nunca devolve e-mail. Só as funções do banco a
-- chamam (elas rodam como donas da tabela)
create or replace function public.colab_actor_name(p_user uuid) returns text
language sql stable set search_path = public, pg_temp
as $$ select coalesce((select btrim(display_name) from public.profiles where user_id = p_user), 'Alguém'::text) $$;

revoke all on function public.profile_before_write(), public.colab_actor_name(uuid) from public, anon, authenticated;
