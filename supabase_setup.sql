-- ============================================================================
-- Fókusz Óra PWA – Supabase Tantárgyi Időszinkronizáció (SECURITY INVOKER + RLS)
-- KIZÁRÓLAG a 4 tantárgy összesített tanulási idejét (másodpercben) tárolja.
-- ============================================================================

create table if not exists public.study_totals (
  sync_key text primary key check (pg_catalog.char_length(sync_key) between 16 and 128),
  szoftvertechnologia bigint not null default 0 check (szoftvertechnologia >= 0),
  mesterseges_intelligencia bigint not null default 0 check (mesterseges_intelligencia >= 0),
  adatbazisok bigint not null default 0 check (adatbazisok >= 0),
  szamitaselmelet bigint not null default 0 check (szamitaselmelet >= 0),
  updated_at timestamptz not null default pg_catalog.now()
);

alter table public.study_totals enable row level security;
alter table public.study_totals force row level security;

revoke all on table public.study_totals from public, anon, authenticated;
grant select, insert, update on table public.study_totals to anon, authenticated;

create policy "study_totals_select_by_sync_key"
  on public.study_totals
  for select
  to anon, authenticated
  using (
    pg_catalog.char_length(coalesce((select pg_catalog.current_setting('app.sync_key', true)), '')) >= 16
    and sync_key = (select pg_catalog.current_setting('app.sync_key', true))
  );

create policy "study_totals_insert_by_sync_key"
  on public.study_totals
  for insert
  to anon, authenticated
  with check (
    pg_catalog.char_length(coalesce((select pg_catalog.current_setting('app.sync_key', true)), '')) >= 16
    and sync_key = (select pg_catalog.current_setting('app.sync_key', true))
  );

create policy "study_totals_update_by_sync_key"
  on public.study_totals
  for update
  to anon, authenticated
  using (
    pg_catalog.char_length(coalesce((select pg_catalog.current_setting('app.sync_key', true)), '')) >= 16
    and sync_key = (select pg_catalog.current_setting('app.sync_key', true))
  )
  with check (
    pg_catalog.char_length(coalesce((select pg_catalog.current_setting('app.sync_key', true)), '')) >= 16
    and sync_key = (select pg_catalog.current_setting('app.sync_key', true))
  );

create or replace function public.get_study_totals(p_sync_key text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  rec public.study_totals%rowtype;
begin
  if p_sync_key is null or pg_catalog.char_length(p_sync_key) < 16 then
    raise exception 'Invalid sync_key';
  end if;

  perform pg_catalog.set_config('app.sync_key', p_sync_key, true);

  select * into rec
  from public.study_totals
  where sync_key = p_sync_key;

  if not found then
    return pg_catalog.jsonb_build_object(
      'exists', false,
      'szoftvertechnologia', 0,
      'mesterseges_intelligencia', 0,
      'adatbazisok', 0,
      'szamitaselmelet', 0,
      'updated_at', null
    );
  end if;

  return pg_catalog.jsonb_build_object(
    'exists', true,
    'szoftvertechnologia', rec.szoftvertechnologia,
    'mesterseges_intelligencia', rec.mesterseges_intelligencia,
    'adatbazisok', rec.adatbazisok,
    'szamitaselmelet', rec.szamitaselmelet,
    'updated_at', rec.updated_at
  );
end;
$$;

create or replace function public.sync_study_deltas(
  p_sync_key text,
  p_szoft bigint default 0,
  p_mi bigint default 0,
  p_adat bigint default 0,
  p_szam bigint default 0
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  rec public.study_totals%rowtype;
begin
  if p_sync_key is null or pg_catalog.char_length(p_sync_key) < 16 then
    raise exception 'Invalid sync_key';
  end if;

  perform pg_catalog.set_config('app.sync_key', p_sync_key, true);

  insert into public.study_totals (
    sync_key,
    szoftvertechnologia,
    mesterseges_intelligencia,
    adatbazisok,
    szamitaselmelet,
    updated_at
  )
  values (
    p_sync_key,
    greatest(0::bigint, coalesce(p_szoft, 0::bigint)),
    greatest(0::bigint, coalesce(p_mi, 0::bigint)),
    greatest(0::bigint, coalesce(p_adat, 0::bigint)),
    greatest(0::bigint, coalesce(p_szam, 0::bigint)),
    pg_catalog.now()
  )
  on conflict (sync_key) do update set
    szoftvertechnologia = greatest(0::bigint, public.study_totals.szoftvertechnologia + coalesce(p_szoft, 0::bigint)),
    mesterseges_intelligencia = greatest(0::bigint, public.study_totals.mesterseges_intelligencia + coalesce(p_mi, 0::bigint)),
    adatbazisok = greatest(0::bigint, public.study_totals.adatbazisok + coalesce(p_adat, 0::bigint)),
    szamitaselmelet = greatest(0::bigint, public.study_totals.szamitaselmelet + coalesce(p_szam, 0::bigint)),
    updated_at = pg_catalog.now()
  returning * into rec;

  return pg_catalog.jsonb_build_object(
    'exists', true,
    'szoftvertechnologia', rec.szoftvertechnologia,
    'mesterseges_intelligencia', rec.mesterseges_intelligencia,
    'adatbazisok', rec.adatbazisok,
    'szamitaselmelet', rec.szamitaselmelet,
    'updated_at', rec.updated_at
  );
end;
$$;

create or replace function public.set_study_totals(
  p_sync_key text,
  p_szoft bigint,
  p_mi bigint,
  p_adat bigint,
  p_szam bigint
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  rec public.study_totals%rowtype;
begin
  if p_sync_key is null or pg_catalog.char_length(p_sync_key) < 16 then
    raise exception 'Invalid sync_key';
  end if;

  perform pg_catalog.set_config('app.sync_key', p_sync_key, true);

  insert into public.study_totals (
    sync_key,
    szoftvertechnologia,
    mesterseges_intelligencia,
    adatbazisok,
    szamitaselmelet,
    updated_at
  )
  values (
    p_sync_key,
    greatest(0::bigint, coalesce(p_szoft, 0::bigint)),
    greatest(0::bigint, coalesce(p_mi, 0::bigint)),
    greatest(0::bigint, coalesce(p_adat, 0::bigint)),
    greatest(0::bigint, coalesce(p_szam, 0::bigint)),
    pg_catalog.now()
  )
  on conflict (sync_key) do update set
    szoftvertechnologia = greatest(0::bigint, coalesce(p_szoft, 0::bigint)),
    mesterseges_intelligencia = greatest(0::bigint, coalesce(p_mi, 0::bigint)),
    adatbazisok = greatest(0::bigint, coalesce(p_adat, 0::bigint)),
    szamitaselmelet = greatest(0::bigint, coalesce(p_szam, 0::bigint)),
    updated_at = pg_catalog.now()
  returning * into rec;

  return pg_catalog.jsonb_build_object(
    'exists', true,
    'szoftvertechnologia', rec.szoftvertechnologia,
    'mesterseges_intelligencia', rec.mesterseges_intelligencia,
    'adatbazisok', rec.adatbazisok,
    'szamitaselmelet', rec.szamitaselmelet,
    'updated_at', rec.updated_at
  );
end;
$$;

revoke all on function public.get_study_totals(text) from public;
revoke all on function public.sync_study_deltas(text, bigint, bigint, bigint, bigint) from public;
revoke all on function public.set_study_totals(text, bigint, bigint, bigint, bigint) from public;

grant execute on function public.get_study_totals(text) to anon, authenticated;
grant execute on function public.sync_study_deltas(text, bigint, bigint, bigint, bigint) to anon, authenticated;
grant execute on function public.set_study_totals(text, bigint, bigint, bigint, bigint) to anon, authenticated;

notify pgrst, 'reload schema';
