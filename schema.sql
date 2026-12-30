-- ============================================================================
-- FirstK (kpop-live-hub) — core PostgreSQL / Supabase schema
-- ============================================================================
-- Target : PostgreSQL 13+ / Supabase (SQL Editor, or psql -f schema.sql)
-- Dialect: PostgreSQL-specific features are used on purpose:
--          CREATE TYPE ... AS ENUM, TIMESTAMPTZ, JSONB, TEXT[] / enum[] arrays,
--          GENERATED ALWAYS AS ... STORED, PL/pgSQL trigger functions,
--          partial/expression/GIN indexes, views with extract(epoch ...).
--          (A SQLite-compatible mirror lives in schema.sqlite.sql and is executed
--           in tests/check_sql.py; this file is statically checked there too
--           because the build sandbox has no running PostgreSQL server.)
--
-- Invariants enforced physically at the DB level (defense in depth around the
-- deterministic publish gate in gate/verify_gate.py):
--   1. source_items.raw_kr (ko-KR original) is IMMUTABLE:
--      raw_kr_sha256 is filled on insert and an UPDATE trigger rejects changes.
--   2. source_items.source_url_hash UNIQUE -> duplicate source ingestion blocked.
--   3. translations UNIQUE (source_item_id, lang) -> exactly one row per language,
--      lang enum = 'en-US','es','zh','ja','ar','ru' (ko-KR is never a translation).
--   4. verification_logs INSERT -> source_items.status auto-updated:
--      pass -> verified, quarantine -> unconfirmed (is_rumor=true), block -> blocked.
--   5. source_items.status = 'published' is REJECTED unless a passing
--      verification_log exists AND all 6 languages have qa_status = 'passed'.
--   6. Editing translations.title/summary resets a passed qa_status to 'pending'.
--   7. groups.group_type classifies the feed: boy_group | girl_group | solo | mixed | unknown.
-- ============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. Enum types (idempotent creation)
-- ---------------------------------------------------------------------------
do $$
begin
  create type public.source_platform as enum ('x','instagram','ig_live','rss','youtube','weverse','press');
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.item_category as enum ('comeback','ig_live','kr_first','social');
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.item_status as enum ('draft','verified','unconfirmed','blocked','published','retracted');
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.content_lang as enum ('en-US','es','zh','ja','ar','ru');
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.qa_status as enum ('pending','passed','quarantined','blocked');
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.gate_action as enum ('pass','quarantine','block');
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.glossary_entity_type as enum ('group','member','album','fandom','term','song','event');
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.group_type as enum ('boy_group','girl_group','solo','mixed','unknown');
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.correction_report_type as enum ('time','entity','translation','rumor','number','source','other');
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.correction_report_status as enum ('open','in_review','resolved','dismissed');
exception when duplicate_object then null;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Tables
-- ---------------------------------------------------------------------------

-- 2.1 groups — group master (official EN/KO + per-language official names + feed group_type)
create table if not exists public.groups (
  id            uuid primary key default gen_random_uuid(),
  slug          text not null,
  name_ko       text not null,
  name_en       text not null,
  name_i18n     jsonb not null default '{}'::jsonb,   -- {"en-US":"...","es":"...","zh":"...","ja":"...","ar":"...","ru":"..."}
  group_type    public.group_type not null default 'unknown',
  fandom_name   text,
  agency        text,
  debut_date    date,
  official_urls jsonb not null default '{}'::jsonb,   -- {"x":"https://x.com/...","instagram":"...","youtube":"..."}
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint groups_slug_key unique (slug),
  constraint groups_slug_format check (slug ~ '^[a-z0-9][a-z0-9-]{1,39}$'),
  constraint groups_name_ko_nonempty check (btrim(name_ko) <> ''),
  constraint groups_name_en_nonempty check (btrim(name_en) <> ''),
  constraint groups_name_i18n_object check (jsonb_typeof(name_i18n) = 'object'),
  constraint groups_official_urls_object check (jsonb_typeof(official_urls) = 'object')
);
comment on table public.groups is 'K-pop group/artist master: official Korean/English/i18n names and feed classification (group_type)';
comment on column public.groups.group_type is 'Feed classification: boy_group (남돌) | girl_group (여돌) | solo | mixed (혼성) | unknown (미분류, default)';
comment on column public.groups.name_i18n is 'Official per-language names keyed by en-US/es/zh/ja/ar/ru';

create index if not exists groups_name_en_idx on public.groups (lower(name_en));
create index if not exists groups_is_active_idx on public.groups (is_active);
create index if not exists groups_group_type_idx on public.groups (group_type);

-- 2.2 entity_glossary — canonical spellings + forbidden aliases (ENTITY_LOCK_VIOLATION source of truth)
create table if not exists public.entity_glossary (
  id                uuid primary key default gen_random_uuid(),
  group_id          uuid references public.groups(id) on delete set null,
  entity_key        text not null,
  entity_type       public.glossary_entity_type not null,
  canonical_ko      text not null,
  canonical_en      text,
  official_by_lang  jsonb not null default '{}'::jsonb,   -- {"en-US":"pre-release", ...}
  forbidden_aliases text[] not null default '{}'::text[],
  forbidden_by_lang jsonb not null default '{}'::jsonb,   -- {"en-US":["official comeback","full comeback"]}
  is_required       boolean not null default false,       -- official_by_lang[lang] must appear in translation
  required_langs    public.content_lang[] not null default array['en-US','es','zh','ja','ar','ru']::public.content_lang[],
  notes             text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint entity_glossary_key_key unique (entity_key),
  constraint entity_glossary_key_nonempty check (btrim(entity_key) <> ''),
  constraint entity_glossary_ko_nonempty check (btrim(canonical_ko) <> ''),
  constraint entity_glossary_json_objects check (jsonb_typeof(official_by_lang) = 'object' and jsonb_typeof(forbidden_by_lang) = 'object')
);
comment on table public.entity_glossary is 'Canonical entity/term spelling + forbidden aliases; kept in sync with bundle.glossary used by verify_gate.py';
comment on column public.entity_glossary.forbidden_aliases is 'Global forbidden wrong spellings (any language)';
comment on column public.entity_glossary.forbidden_by_lang is 'Language-scoped forbidden wrong spellings, e.g. {"en-US":["fan meeting"]}';

create index if not exists entity_glossary_group_idx on public.entity_glossary (group_id);
create index if not exists entity_glossary_type_idx on public.entity_glossary (entity_type);
create index if not exists entity_glossary_forbidden_gin on public.entity_glossary using gin (forbidden_aliases);

-- 2.3 source_items — immutable Korean original (ko-KR) source posts
create table if not exists public.source_items (
  id               uuid primary key default gen_random_uuid(),
  group_id         uuid references public.groups(id) on delete set null,
  source_platform  public.source_platform not null,
  source_account   text,
  source_url       text not null,
  source_url_hash  text not null,
  raw_kr           text not null,
  raw_kr_sha256    text not null,
  raw_lang         text not null default 'ko-KR',
  source_posted_at timestamptz not null,
  ingested_at      timestamptz not null default now(),
  category         public.item_category not null default 'social',
  status           public.item_status not null default 'draft',
  is_rumor         boolean not null default false,
  published_at     timestamptz,
  retracted_at     timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint source_items_url_http check (source_url ~* '^https?://[^[:space:]]+$'),
  constraint source_items_url_hash_key unique (source_url_hash),
  constraint source_items_url_hash_hex check (source_url_hash ~ '^[0-9a-f]{64}$'),
  constraint source_items_raw_hash_hex check (raw_kr_sha256 ~ '^[0-9a-f]{64}$'),
  constraint source_items_raw_kr_nonempty check (btrim(raw_kr) <> ''),
  constraint source_items_raw_lang_kr check (raw_lang = 'ko-KR'),
  constraint source_items_published_ts check (status <> 'published' or published_at is not null),
  constraint source_items_retracted_ts check (status <> 'retracted' or retracted_at is not null)
);
comment on table public.source_items is 'Immutable Korean source posts (ko-KR). raw_kr is write-once; translations reference this row.';
comment on column public.source_items.source_url is 'Original post URL (http/https, enforced by CHECK)';
comment on column public.source_items.source_url_hash is 'sha256(normalize_source_url(source_url)) hex computed by gate hash_source_url(); UNIQUE blocks duplicates';
comment on column public.source_items.raw_kr is 'Immutable ko-KR original; protected by protect_source_immutable() trigger';
comment on column public.source_items.raw_kr_sha256 is 'sha256(raw_kr) hex; auto-filled on INSERT if omitted';
comment on column public.source_items.status is 'draft | verified | unconfirmed | blocked | published | retracted; updated by verification_logs trigger';

create index if not exists source_items_status_cat_posted_idx on public.source_items (status, category, source_posted_at desc);
create index if not exists source_items_group_posted_idx on public.source_items (group_id, source_posted_at desc);
create index if not exists source_items_posted_idx on public.source_items (source_posted_at desc);
create index if not exists source_items_published_idx on public.source_items (published_at desc);
create index if not exists source_items_platform_idx on public.source_items (source_platform);

-- 2.4 translations — 6 fixed target languages per source item
create table if not exists public.translations (
  id             uuid primary key default gen_random_uuid(),
  source_item_id uuid not null references public.source_items(id) on delete cascade,
  lang           public.content_lang not null,
  title          text not null,
  summary        text not null,
  direction      text generated always as (case when lang = 'ar' then 'rtl' else 'ltr' end) stored,
  qa_status      public.qa_status not null default 'pending',
  qa_notes       text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint translations_source_lang_key unique (source_item_id, lang),
  constraint translations_title_nonempty check (btrim(title) <> ''),
  constraint translations_summary_nonempty check (btrim(summary) <> '')
);
comment on table public.translations is 'Translations for the 6 confirmed languages: en-US, es, zh, ja, ar (RTL), ru';
comment on column public.translations.direction is 'Generated: rtl for ar, ltr otherwise';
comment on column public.translations.qa_status is 'pending/passed/quarantined/blocked; reset to pending when title/summary are edited after pass';

create index if not exists translations_lang_qa_idx on public.translations (lang, qa_status);
create index if not exists translations_item_idx on public.translations (source_item_id);

-- 2.5 verification_logs — every gate run result (JSON) + failure reason codes + verified_at
create table if not exists public.verification_logs (
  id             uuid primary key default gen_random_uuid(),
  source_item_id uuid not null references public.source_items(id) on delete cascade,
  gate_version   text not null default '1.0.0',
  action         public.gate_action not null,
  passed         boolean not null,
  result         jsonb not null,
  error_codes    text[] not null default '{}'::text[],
  failed_langs   public.content_lang[] not null default '{}'::public.content_lang[],
  group_type     public.group_type,
  latency_sec    integer,
  verified_at    timestamptz not null default now(),
  constraint verification_logs_action_passed_chk check ((action = 'pass') = passed),
  constraint verification_logs_result_object check (jsonb_typeof(result) = 'object'),
  constraint verification_logs_codes_nonempty_on_fail check (action = 'pass' or cardinality(error_codes) > 0)
);
comment on table public.verification_logs is 'Gate execution log: full result JSON, failed reason codes, verification timestamp; INSERT auto-updates source_items.status';

create index if not exists verification_logs_item_verified_idx on public.verification_logs (source_item_id, verified_at desc);
create index if not exists verification_logs_codes_gin on public.verification_logs using gin (error_codes);
create index if not exists verification_logs_action_idx on public.verification_logs (action);

-- 2.6 correction_reports — mistranslation / factual error reports
create table if not exists public.correction_reports (
  id             uuid primary key default gen_random_uuid(),
  source_item_id uuid not null references public.source_items(id) on delete cascade,
  lang           public.content_lang,
  report_type    public.correction_report_type not null,
  note           text not null,
  reporter       text,
  status         public.correction_report_status not null default 'open',
  created_at     timestamptz not null default now(),
  resolved_at    timestamptz,
  constraint correction_reports_note_nonempty check (btrim(note) <> ''),
  constraint correction_reports_resolved_consistency check ((status in ('resolved','dismissed')) = (resolved_at is not null))
);
comment on table public.correction_reports is 'Reader/operator reports of mistranslation or factual errors; lang NULL = all languages / raw original';
comment on column public.correction_reports.report_type is 'time | entity | translation | rumor | number | source | other';

create index if not exists correction_reports_item_idx on public.correction_reports (source_item_id, created_at desc);
create index if not exists correction_reports_status_idx on public.correction_reports (status, created_at);

-- ---------------------------------------------------------------------------
-- 3. Trigger functions
-- ---------------------------------------------------------------------------

-- 3.1 updated_at helper
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- 3.2 source_items BEFORE INSERT: fill raw_kr_sha256 when omitted
create or replace function public.source_items_before_insert()
returns trigger
language plpgsql
as $$
begin
  if new.raw_kr_sha256 is null or new.raw_kr_sha256 = '' then
    new.raw_kr_sha256 := encode(sha256(convert_to(new.raw_kr, 'UTF8')), 'hex');
  end if;
  return new;
end;
$$;

-- 3.3 source_items BEFORE UPDATE: immutable Korean original + source provenance
create or replace function public.protect_source_immutable()
returns trigger
language plpgsql
as $$
begin
  if new.raw_kr is distinct from old.raw_kr then
    raise exception using errcode = '23514', message = 'source_items.raw_kr (ko-KR original) is immutable';
  end if;
  if new.raw_lang is distinct from old.raw_lang then
    raise exception using errcode = '23514', message = 'source_items.raw_lang is immutable';
  end if;
  if new.source_url is distinct from old.source_url
     or new.source_url_hash is distinct from old.source_url_hash
     or new.source_platform is distinct from old.source_platform
     or new.source_posted_at is distinct from old.source_posted_at then
    raise exception using errcode = '23514', message = 'source_items provenance columns (source_url, source_url_hash, source_platform, source_posted_at) are immutable';
  end if;
  return new;
end;
$$;

-- 3.4 source_items BEFORE INSERT OR UPDATE: physical publish gate + timestamps
create or replace function public.enforce_publish_gate()
returns trigger
language plpgsql
as $$
declare
  v_publishing boolean := false;
  v_retracting boolean := false;
  v_has_pass boolean := false;
  v_passed_langs integer := 0;
begin
  if new.status = 'published' then
    if tg_op = 'INSERT' then
      v_publishing := true;
    else
      v_publishing := (old.status is distinct from 'published');
    end if;
  end if;

  if v_publishing then
    select exists (
      select 1 from public.verification_logs vl
       where vl.source_item_id = new.id and vl.action = 'pass'
    ) into v_has_pass;
    select count(distinct t.lang) into v_passed_langs
      from public.translations t
     where t.source_item_id = new.id and t.qa_status = 'passed';

    if not coalesce(v_has_pass, false) then
      raise exception using errcode = 'P0002',
        message = format('PUBLISH_BLOCKED: no passing verification_log for source_item %s', new.id);
    end if;
    if coalesce(v_passed_langs, 0) < 6 then
      raise exception using errcode = 'P0003',
        message = format('PUBLISH_BLOCKED: passed translations %s/6', coalesce(v_passed_langs, 0));
    end if;
    if new.published_at is null then
      new.published_at := now();
    end if;
  end if;

  if new.status = 'retracted' then
    if tg_op = 'INSERT' then
      v_retracting := true;
    else
      v_retracting := (old.status is distinct from 'retracted');
    end if;
    if v_retracting and new.retracted_at is null then
      new.retracted_at := now();
    end if;
  end if;

  return new;
end;
$$;

-- 3.5 verification_logs AFTER INSERT: apply gate result to source_items.status
create or replace function public.apply_verification_log()
returns trigger
language plpgsql
as $$
declare
  v_status public.item_status;
begin
  if new.action = 'pass' then
    v_status := 'verified';
  elsif new.action = 'quarantine' then
    v_status := 'unconfirmed';
  else
    v_status := 'blocked';
  end if;

  update public.source_items
     set status = v_status,
         is_rumor = case when new.action = 'quarantine' then true else is_rumor end
   where id = new.source_item_id
     and status in ('draft','verified','unconfirmed','blocked');
  return new;
end;
$$;

-- 3.6 translations BEFORE UPDATE: editing content invalidates a previous QA pass
create or replace function public.translations_reset_qa_on_edit()
returns trigger
language plpgsql
as $$
begin
  if (new.title is distinct from old.title or new.summary is distinct from old.summary)
     and old.qa_status = 'passed'
     and new.qa_status = old.qa_status then
    new.qa_status := 'pending';
    new.qa_notes := coalesce(new.qa_notes, 'QA reset: content edited after pass');
  end if;
  return new;
end;
$$;

-- 3.7 correction_reports BEFORE INSERT OR UPDATE: keep resolved_at consistent
create or replace function public.correction_reports_sync_resolved_at()
returns trigger
language plpgsql
as $$
begin
  if new.status in ('resolved','dismissed') then
    if new.resolved_at is null then
      new.resolved_at := now();
    end if;
  else
    new.resolved_at := null;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Triggers
-- ---------------------------------------------------------------------------
drop trigger if exists groups_set_updated_at on public.groups;
create trigger groups_set_updated_at
  before update on public.groups
  for each row execute function public.set_updated_at();

drop trigger if exists entity_glossary_set_updated_at on public.entity_glossary;
create trigger entity_glossary_set_updated_at
  before update on public.entity_glossary
  for each row execute function public.set_updated_at();

drop trigger if exists source_items_set_updated_at on public.source_items;
create trigger source_items_set_updated_at
  before update on public.source_items
  for each row execute function public.set_updated_at();

drop trigger if exists source_items_before_insert on public.source_items;
create trigger source_items_before_insert
  before insert on public.source_items
  for each row execute function public.source_items_before_insert();

drop trigger if exists source_items_protect_immutable on public.source_items;
create trigger source_items_protect_immutable
  before update on public.source_items
  for each row execute function public.protect_source_immutable();

drop trigger if exists source_items_enforce_publish_gate on public.source_items;
create trigger source_items_enforce_publish_gate
  before insert or update on public.source_items
  for each row execute function public.enforce_publish_gate();

drop trigger if exists verification_logs_apply on public.verification_logs;
create trigger verification_logs_apply
  after insert on public.verification_logs
  for each row execute function public.apply_verification_log();

drop trigger if exists translations_set_updated_at on public.translations;
create trigger translations_set_updated_at
  before update on public.translations
  for each row execute function public.set_updated_at();

drop trigger if exists translations_reset_qa_on_edit on public.translations;
create trigger translations_reset_qa_on_edit
  before update on public.translations
  for each row execute function public.translations_reset_qa_on_edit();

drop trigger if exists correction_reports_sync_resolved_at on public.correction_reports;
create trigger correction_reports_sync_resolved_at
  before insert or update on public.correction_reports
  for each row execute function public.correction_reports_sync_resolved_at();

-- ---------------------------------------------------------------------------
-- 5. latency_metrics — source_posted_at / ingested_at / published_at / end_to_end_sec
-- ---------------------------------------------------------------------------
drop view if exists public.latency_metrics;
create view public.latency_metrics as
select
  si.id as source_item_id,
  si.group_id,
  si.source_platform,
  si.category,
  si.status,
  si.source_posted_at,
  si.ingested_at,
  si.published_at,
  round(extract(epoch from (si.ingested_at - si.source_posted_at)))::bigint as source_to_ingest_sec,
  round(extract(epoch from (si.published_at - si.ingested_at)))::bigint as ingest_to_publish_sec,
  round(extract(epoch from (si.published_at - si.source_posted_at)))::bigint as end_to_end_sec
from public.source_items si
where si.published_at is not null;

comment on view public.latency_metrics is
  'Source-posted -> ingested -> published latency in seconds; end_to_end_sec = published_at - source_posted_at (same formula as verify_gate.calc_latency_sec)';

commit;
