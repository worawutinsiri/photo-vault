-- =====================================================================
-- Photo Vault — Supabase schema
-- Run once in Supabase Dashboard → SQL Editor → New query → Run
-- Safe to re-run.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- tables ----------------------------------------------------

create table if not exists public.albums (
  id             uuid primary key,
  name_enc       text not null,                 -- album name, AES-256-GCM encrypted (base64)
  cover_photo_id uuid,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create table if not exists public.photos (
  id          uuid primary key,
  album_id    uuid not null references public.albums(id) on delete cascade,
  width       int  not null,
  height      int  not null,
  bytes       bigint not null default 0,        -- encrypted bytes stored (thumb + preview + original)
  info_enc    text not null,                    -- encrypted: blur placeholder + file name/type/size
  status      text not null default 'pending' check (status in ('pending', 'ready')),
  created_at  timestamptz not null default now()
);

create index if not exists photos_album_idx on public.photos (album_id, status, created_at desc);
create index if not exists photos_pending_idx on public.photos (status, created_at) where status = 'pending';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'albums_cover_fk') then
    alter table public.albums
      add constraint albums_cover_fk foreign key (cover_photo_id)
      references public.photos(id) on delete set null;
  end if;
end $$;

create table if not exists public.app_settings (
  id              int primary key default 1 check (id = 1),
  pin_hash        text,
  pin_version     int not null default 1,
  failed_attempts int not null default 0,
  locked_until    timestamptz
);

-- ---------- album list view ------------------------------------------

create or replace view public.album_summaries with (security_invoker = true) as
select
  a.id,
  a.name_enc,
  a.created_at,
  a.updated_at,
  (select count(*) from public.photos p where p.album_id = a.id and p.status = 'ready')::int as photo_count,
  coalesce(
    a.cover_photo_id,
    (select p.id from public.photos p
      where p.album_id = a.id and p.status = 'ready'
      order by p.created_at desc limit 1)
  ) as cover_id
from public.albums a;

-- ---------- lock everything down -------------------------------------
-- Only the server (service_role key) may touch the data.
-- RLS on with no policies = anon/authenticated keys get nothing.

alter table public.albums       enable row level security;
alter table public.photos       enable row level security;
alter table public.app_settings enable row level security;

revoke all on public.albums, public.photos, public.app_settings, public.album_summaries from anon, authenticated;

-- Grant the server role explicitly: newer projects may not expose new tables
-- to the Data API by default, which shows up as "permission denied".
grant usage on schema public to service_role;
grant select, insert, update, delete on public.albums, public.photos, public.app_settings to service_role;
grant select on public.album_summaries to service_role;

notify pgrst, 'reload schema';

-- ---------- private storage bucket for encrypted blobs ---------------

insert into storage.buckets (id, name, public, file_size_limit)
values ('vault', 'vault', false, 52428800)   -- 50 MB per file (Supabase free-tier max)
on conflict (id) do update set public = false;
