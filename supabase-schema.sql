create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  username text constraint profiles_username_format_check
    check (username is null or username ~ '^[a-z0-9_]{3,24}$'),
  display_name text not null default 'My collector profile'
    check (char_length(display_name) <= 40),
  currency text not null default 'USD'
    check (currency in ('USD', 'PHP', 'EUR', 'GBP', 'JPY')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles add column if not exists username text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'profiles_username_format_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_username_format_check
      check (username is null or username ~ '^[a-z0-9_]{3,24}$');
  end if;
end;
$$;

create unique index if not exists profiles_username_ci_unique
  on public.profiles (lower(username))
  where username is not null;

create or replace function public.username_is_available(p_username text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select lower(trim(coalesce(p_username, ''))) ~ '^[a-z0-9_]{3,24}$'
    and not exists (
      select 1
      from public.profiles
      where lower(username) = lower(trim(coalesce(p_username, '')))
    );
$$;

revoke all on function public.username_is_available(text) from public, anon, authenticated;
grant execute on function public.username_is_available(text) to anon, authenticated;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (user_id, username, display_name)
  values (
    new.id,
    nullif(lower(trim(new.raw_user_meta_data ->> 'username')), ''),
    left(
      coalesce(
        nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''),
        new.email,
        'My collector profile'
      ),
      40
    )
  )
  on conflict (user_id) do nothing;
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create table public.collections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  description text not null default '' check (char_length(description) <= 140),
  cover_data text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);

create unique index collections_user_name_ci
  on public.collections (user_id, lower(name));

create table public.collection_items (
  id uuid primary key default gen_random_uuid(),
  collection_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  category text not null
    check (category in ('pokemon', 'yugioh', 'riftbound', 'hotwheels', 'matchbox', 'tomica')),
  item_condition text not null
    check (item_condition in ('Mint', 'Near mint', 'Excellent', 'Good', 'Played', 'Damaged')),
  quantity integer not null default 1 check (quantity between 1 and 9999),
  paid_each numeric(12, 2) not null default 0 check (paid_each >= 0),
  worth_each numeric(12, 2) not null default 0 check (worth_each >= 0),
  notes text not null default '' check (char_length(notes) <= 200),
  added_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (collection_id, user_id)
    references public.collections (id, user_id) on delete cascade
);

create table public.worth_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  recorded_at timestamptz not null default now(),
  total_worth numeric(14, 2) not null check (total_worth >= 0)
);

create index collections_user_id_idx on public.collections (user_id);
create index collection_items_user_collection_idx
  on public.collection_items (user_id, collection_id);
create index worth_history_user_recorded_idx
  on public.worth_history (user_id, recorded_at desc);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

revoke all on function public.set_updated_at() from public, anon, authenticated;

create trigger profiles_set_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

create trigger collections_set_updated_at
before update on public.collections
for each row execute function public.set_updated_at();

create trigger collection_items_set_updated_at
before update on public.collection_items
for each row execute function public.set_updated_at();

alter table public.profiles enable row level security;
alter table public.collections enable row level security;
alter table public.collection_items enable row level security;
alter table public.worth_history enable row level security;

create policy "Users manage their own profile"
  on public.profiles for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users manage their own collections"
  on public.collections for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users manage their own collection items"
  on public.collection_items for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users manage their own worth history"
  on public.worth_history for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

revoke all on public.profiles, public.collections, public.collection_items, public.worth_history
  from anon, authenticated;
grant select, insert, update, delete
  on public.profiles, public.collections, public.collection_items, public.worth_history
  to authenticated;
grant select on public.profiles to service_role;

create or replace function public.restore_collechive_data(p_data jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_collection jsonb;
  v_item jsonb;
  v_history jsonb;
begin
  if v_user_id is null then
    raise exception 'Sign in is required to restore a backup.';
  end if;
  if jsonb_typeof(p_data->'cols') is distinct from 'array' then
    raise exception 'Backup collections must be an array.';
  end if;

  update public.profiles
  set display_name = coalesce(p_data->>'profile', display_name),
      currency = coalesce(p_data->>'currency', currency)
  where user_id = v_user_id;

  delete from public.collections where user_id = v_user_id;
  delete from public.worth_history where user_id = v_user_id;

  for v_collection in
    select value from jsonb_array_elements(p_data->'cols')
  loop
    insert into public.collections (id, user_id, name, description, cover_data)
    values (
      (v_collection->>'id')::uuid,
      v_user_id,
      v_collection->>'name',
      coalesce(v_collection->>'desc', ''),
      coalesce(v_collection->>'cover', '')
    );

    for v_item in
      select value
      from jsonb_array_elements(coalesce(v_collection->'items', '[]'::jsonb))
    loop
      insert into public.collection_items (
        id, collection_id, user_id, name, category, item_condition,
        quantity, paid_each, worth_each, notes, added_at
      )
      values (
        (v_item->>'id')::uuid,
        (v_collection->>'id')::uuid,
        v_user_id,
        v_item->>'name',
        v_item->>'cat',
        v_item->>'cond',
        coalesce((v_item->>'qty')::integer, 1),
        coalesce((v_item->>'paid')::numeric, 0),
        coalesce((v_item->>'value')::numeric, 0),
        coalesce(v_item->>'notes', ''),
        coalesce(
          to_timestamp((v_item->>'added')::double precision / 1000),
          now()
        )
      );
    end loop;
  end loop;

  for v_history in
    select value
    from jsonb_array_elements(coalesce(p_data->'history', '[]'::jsonb))
  loop
    insert into public.worth_history (id, user_id, recorded_at, total_worth)
    values (
      (v_history->>'id')::uuid,
      v_user_id,
      to_timestamp((v_history->>'t')::double precision / 1000),
      (v_history->>'v')::numeric
    );
  end loop;
end;
$$;

revoke all on function public.restore_collechive_data(jsonb) from public, anon;
grant execute on function public.restore_collechive_data(jsonb) to authenticated;
