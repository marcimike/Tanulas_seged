-- ============================================================================
-- Fókusz Óra PWA – Supabase Tantárgyi Időszinkronizáció Beállító Szkript
-- Másold be ezt a fájlt a Supabase Dashboard -> SQL Editor felületére és nyomj Run-t!
-- KIZÁRÓLAG a 4 tantárgy összesített tanulási idejét (másodpercben) tárolja.
-- ============================================================================

create table if not exists public.study_totals (
  sync_key text primary key check (char_length(sync_key) between 16 and 128),
  szoftvertechnologia bigint not null default 0 check (szoftvertechnologia >= 0),
  mesterseges_intelligencia bigint not null default 0 check (mesterseges_intelligencia >= 0),
  adatbazisok bigint not null default 0 check (adatbazisok >= 0),
  szamitaselmelet bigint not null default 0 check (szamitaselmelet >= 0),
  updated_at timestamptz not null default now()
);

-- Row Level Security (RLS): tiltja a tábla közvetlen listázását (SELECT *),
-- így kizárólag a titkosított (SHA-256) szinkronkulcs ismeretében érhető el az adott sor.
alter table public.study_totals enable row level security;

-- 1. Aktuális tantárgyi idők lekérdezése
create or replace function public.get_study_totals(p_sync_key text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  rec public.study_totals%rowtype;
begin
  if p_sync_key is null or char_length(p_sync_key) < 16 then
    raise exception 'Invalid sync_key';
  end if;

  select * into rec
  from public.study_totals
  where sync_key = p_sync_key;

  if not found then
    return jsonb_build_object(
      'exists', false,
      'szoftvertechnologia', 0,
      'mesterseges_intelligencia', 0,
      'adatbazisok', 0,
      'szamitaselmelet', 0,
      'updated_at', null
    );
  end if;

  return jsonb_build_object(
    'exists', true,
    'szoftvertechnologia', rec.szoftvertechnologia,
    'mesterseges_intelligencia', rec.mesterseges_intelligencia,
    'adatbazisok', rec.adatbazisok,
    'szamitaselmelet', rec.szamitaselmelet,
    'updated_at', rec.updated_at
  );
end;
$$;

-- 2. Atomi növekményes (delta) hozzáadás a 4 tantárgy idejéhez
-- (offline tanulás vagy több eszköz egyidejű használata esetén sem vész el idő!)
create or replace function public.sync_study_deltas(
  p_sync_key text,
  p_szoft bigint default 0,
  p_mi bigint default 0,
  p_adat bigint default 0,
  p_szam bigint default 0
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  rec public.study_totals%rowtype;
begin
  if p_sync_key is null or char_length(p_sync_key) < 16 then
    raise exception 'Invalid sync_key';
  end if;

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
    greatest(0, coalesce(p_szoft, 0)),
    greatest(0, coalesce(p_mi, 0)),
    greatest(0, coalesce(p_adat, 0)),
    greatest(0, coalesce(p_szam, 0)),
    now()
  )
  on conflict (sync_key) do update set
    szoftvertechnologia = greatest(0, public.study_totals.szoftvertechnologia + coalesce(p_szoft, 0)),
    mesterseges_intelligencia = greatest(0, public.study_totals.mesterseges_intelligencia + coalesce(p_mi, 0)),
    adatbazisok = greatest(0, public.study_totals.adatbazisok + coalesce(p_adat, 0)),
    szamitaselmelet = greatest(0, public.study_totals.szamitaselmelet + coalesce(p_szam, 0)),
    updated_at = now()
  returning * into rec;

  return jsonb_build_object(
    'exists', true,
    'szoftvertechnologia', rec.szoftvertechnologia,
    'mesterseges_intelligencia', rec.mesterseges_intelligencia,
    'adatbazisok', rec.adatbazisok,
    'szamitaselmelet', rec.szamitaselmelet,
    'updated_at', rec.updated_at
  );
end;
$$;

-- 3. Tantárgyi idők közvetlen beállítása (nullázáskor, első feltöltéskor vagy JSON importkor)
create or replace function public.set_study_totals(
  p_sync_key text,
  p_szoft bigint,
  p_mi bigint,
  p_adat bigint,
  p_szam bigint
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  rec public.study_totals%rowtype;
begin
  if p_sync_key is null or char_length(p_sync_key) < 16 then
    raise exception 'Invalid sync_key';
  end if;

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
    greatest(0, coalesce(p_szoft, 0)),
    greatest(0, coalesce(p_mi, 0)),
    greatest(0, coalesce(p_adat, 0)),
    greatest(0, coalesce(p_szam, 0)),
    now()
  )
  on conflict (sync_key) do update set
    szoftvertechnologia = greatest(0, coalesce(p_szoft, 0)),
    mesterseges_intelligencia = greatest(0, coalesce(p_mi, 0)),
    adatbazisok = greatest(0, coalesce(p_adat, 0)),
    szamitaselmelet = greatest(0, coalesce(p_szam, 0)),
    updated_at = now()
  returning * into rec;

  return jsonb_build_object(
    'exists', true,
    'szoftvertechnologia', rec.szoftvertechnologia,
    'mesterseges_intelligencia', rec.mesterseges_intelligencia,
    'adatbazisok', rec.adatbazisok,
    'szamitaselmelet', rec.szamitaselmelet,
    'updated_at', rec.updated_at
  );
end;
$$;

grant execute on function public.get_study_totals(text) to anon, authenticated;
grant execute on function public.sync_study_deltas(text, bigint, bigint, bigint, bigint) to anon, authenticated;
grant execute on function public.set_study_totals(text, bigint, bigint, bigint, bigint) to anon, authenticated;
