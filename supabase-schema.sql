create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default 'My collector profile'
    check (char_length(display_name) <= 40),
  currency text not null default 'USD'
    check (currency in ('USD', 'PHP', 'EUR', 'GBP', 'JPY')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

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
