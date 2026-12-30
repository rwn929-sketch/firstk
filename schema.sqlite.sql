-- ============================================================================
-- FirstK (kpop-live-hub) — SQLite-compatible mirror of schema.sql
-- ============================================================================
-- Purpose: the build sandbox has no PostgreSQL server, so this mirror lets
-- tests/check_sql.py execute and verify the relational logic (UNIQUE duplicate
-- URL guard, one translation per language, immutable Korean original,
-- physical publish gate trigger, verification_logs -> status, QA reset on edit,
-- latency view) against real sqlite3. schema.sql (PostgreSQL/Supabase) is the
-- production target and is statically checked by the same test script.
--
-- PostgreSQL -> SQLite mapping:
--   enum(...)            -> TEXT + CHECK (col IN (...))
--   timestamptz          -> TEXT (ISO-8601, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
--   uuid default         -> TEXT DEFAULT (lower(hex(randomblob(16))))
--   jsonb / text[]       -> TEXT holding JSON (CHECK json_valid(...))
--   PL/pgSQL triggers    -> SQLite triggers (BEFORE/AFTER)
--   generated stored col -> GENERATED ALWAYS AS (...) STORED (SQLite 3.31+)
--   view extract(epoch)  -> julianday() difference * 86400
-- ============================================================================

PRAGMA foreign_keys = ON;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS groups (
  id            TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  slug          TEXT NOT NULL UNIQUE CHECK (slug GLOB '[a-z0-9]*' AND length(slug) BETWEEN 2 AND 40),
  name_ko       TEXT NOT NULL CHECK (length(trim(name_ko)) > 0),
  name_en       TEXT NOT NULL CHECK (length(trim(name_en)) > 0),
  name_i18n     TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(name_i18n)),
  group_type    TEXT NOT NULL DEFAULT 'unknown'
                CHECK (group_type IN ('boy_group','girl_group','solo','mixed','unknown')),
  fandom_name   TEXT,
  agency        TEXT,
  debut_date    TEXT,
  official_urls TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(official_urls)),
  is_active     INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS groups_name_en_idx ON groups (lower(name_en));
CREATE INDEX IF NOT EXISTS groups_group_type_idx ON groups (group_type);

CREATE TABLE IF NOT EXISTS entity_glossary (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  group_id          TEXT REFERENCES groups(id) ON DELETE SET NULL,
  entity_key        TEXT NOT NULL UNIQUE CHECK (length(trim(entity_key)) > 0),
  entity_type       TEXT NOT NULL
                    CHECK (entity_type IN ('group','member','album','fandom','term','song','event')),
  canonical_ko      TEXT NOT NULL CHECK (length(trim(canonical_ko)) > 0),
  canonical_en      TEXT,
  official_by_lang  TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(official_by_lang)),
  forbidden_aliases TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(forbidden_aliases)),
  forbidden_by_lang TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(forbidden_by_lang)),
  is_required       INTEGER NOT NULL DEFAULT 0 CHECK (is_required IN (0,1)),
  required_langs    TEXT NOT NULL DEFAULT '["en-US","es","zh","ja","ar","ru"]' CHECK (json_valid(required_langs)),
  notes             TEXT,
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS entity_glossary_group_idx ON entity_glossary (group_id);
CREATE INDEX IF NOT EXISTS entity_glossary_type_idx ON entity_glossary (entity_type);

CREATE TABLE IF NOT EXISTS source_items (
  id               TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  group_id         TEXT REFERENCES groups(id) ON DELETE SET NULL,
  source_platform  TEXT NOT NULL
                   CHECK (source_platform IN ('x','instagram','ig_live','rss','youtube','weverse','press')),
  source_account   TEXT,
  source_url       TEXT NOT NULL CHECK (source_url LIKE 'http://%' OR source_url LIKE 'https://%'),
  source_url_hash  TEXT NOT NULL UNIQUE
                   CHECK (length(source_url_hash) = 64 AND source_url_hash NOT GLOB '*[^0-9a-f]*'),
  raw_kr           TEXT NOT NULL CHECK (length(trim(raw_kr)) > 0),
  raw_kr_sha256    TEXT NOT NULL
                   CHECK (length(raw_kr_sha256) = 64 AND raw_kr_sha256 NOT GLOB '*[^0-9a-f]*'),
  raw_lang         TEXT NOT NULL DEFAULT 'ko-KR' CHECK (raw_lang = 'ko-KR'),
  source_posted_at TEXT NOT NULL,
  ingested_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  category         TEXT NOT NULL DEFAULT 'social'
                   CHECK (category IN ('comeback','ig_live','kr_first','social')),
  status           TEXT NOT NULL DEFAULT 'draft'
                   CHECK (status IN ('draft','verified','unconfirmed','blocked','published','retracted')),
  is_rumor         INTEGER NOT NULL DEFAULT 0 CHECK (is_rumor IN (0,1)),
  published_at     TEXT,
  retracted_at     TEXT,
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (status <> 'published' OR published_at IS NOT NULL),
  CHECK (status <> 'retracted' OR retracted_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS source_items_status_cat_posted_idx ON source_items (status, category, source_posted_at DESC);
CREATE INDEX IF NOT EXISTS source_items_group_posted_idx ON source_items (group_id, source_posted_at DESC);
CREATE INDEX IF NOT EXISTS source_items_posted_idx ON source_items (source_posted_at DESC);
CREATE INDEX IF NOT EXISTS source_items_published_idx ON source_items (published_at DESC);
CREATE INDEX IF NOT EXISTS source_items_platform_idx ON source_items (source_platform);

CREATE TABLE IF NOT EXISTS translations (
  id             TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  source_item_id TEXT NOT NULL REFERENCES source_items(id) ON DELETE CASCADE,
  lang           TEXT NOT NULL CHECK (lang IN ('en-US','es','zh','ja','ar','ru')),
  title          TEXT NOT NULL CHECK (length(trim(title)) > 0),
  summary        TEXT NOT NULL CHECK (length(trim(summary)) > 0),
  direction      TEXT GENERATED ALWAYS AS (CASE WHEN lang = 'ar' THEN 'rtl' ELSE 'ltr' END) STORED,
  qa_status      TEXT NOT NULL DEFAULT 'pending'
                 CHECK (qa_status IN ('pending','passed','quarantined','blocked')),
  qa_notes       TEXT,
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (source_item_id, lang)
);
CREATE INDEX IF NOT EXISTS translations_lang_qa_idx ON translations (lang, qa_status);
CREATE INDEX IF NOT EXISTS translations_item_idx ON translations (source_item_id);

CREATE TABLE IF NOT EXISTS verification_logs (
  id             TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  source_item_id TEXT NOT NULL REFERENCES source_items(id) ON DELETE CASCADE,
  gate_version   TEXT NOT NULL DEFAULT '1.0.0',
  action         TEXT NOT NULL CHECK (action IN ('pass','quarantine','block')),
  passed         INTEGER NOT NULL CHECK (passed IN (0,1)),
  result         TEXT NOT NULL CHECK (json_valid(result)),
  error_codes    TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(error_codes)),
  failed_langs   TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(failed_langs)),
  group_type     TEXT CHECK (group_type IS NULL OR group_type IN ('boy_group','girl_group','solo','mixed','unknown')),
  latency_sec    INTEGER,
  verified_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK ((action = 'pass') = passed),
  CHECK (action = 'pass' OR json_array_length(error_codes) > 0)
);
CREATE INDEX IF NOT EXISTS verification_logs_item_verified_idx ON verification_logs (source_item_id, verified_at DESC);
CREATE INDEX IF NOT EXISTS verification_logs_action_idx ON verification_logs (action);

CREATE TABLE IF NOT EXISTS correction_reports (
  id             TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  source_item_id TEXT NOT NULL REFERENCES source_items(id) ON DELETE CASCADE,
  lang           TEXT CHECK (lang IS NULL OR lang IN ('en-US','es','zh','ja','ar','ru')),
  report_type    TEXT NOT NULL
                 CHECK (report_type IN ('time','entity','translation','rumor','number','source','other')),
  note           TEXT NOT NULL CHECK (length(trim(note)) > 0),
  reporter       TEXT,
  status         TEXT NOT NULL DEFAULT 'open'
                 CHECK (status IN ('open','in_review','resolved','dismissed')),
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  resolved_at    TEXT,
  CHECK ((status IN ('resolved','dismissed')) = (resolved_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS correction_reports_item_idx ON correction_reports (source_item_id, created_at DESC);
CREATE INDEX IF NOT EXISTS correction_reports_status_idx ON correction_reports (status, created_at);

-- ---------------------------------------------------------------------------
-- Triggers (logic mirrors the PL/pgSQL triggers in schema.sql)
-- ---------------------------------------------------------------------------

-- updated_at (AFTER UPDATE; recursive_triggers is OFF by default in SQLite)
CREATE TRIGGER IF NOT EXISTS trg_groups_updated_at
AFTER UPDATE ON groups
FOR EACH ROW
BEGIN
  UPDATE groups SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_entity_glossary_updated_at
AFTER UPDATE ON entity_glossary
FOR EACH ROW
BEGIN
  UPDATE entity_glossary SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_source_items_updated_at
AFTER UPDATE ON source_items
FOR EACH ROW
BEGIN
  UPDATE source_items SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_translations_updated_at
AFTER UPDATE ON translations
FOR EACH ROW
BEGIN
  UPDATE translations SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = NEW.id;
END;

-- source_items.raw_kr + provenance columns are immutable
CREATE TRIGGER IF NOT EXISTS trg_source_items_immutable
BEFORE UPDATE OF raw_kr, raw_lang, source_url, source_url_hash, source_platform, source_posted_at ON source_items
FOR EACH ROW
BEGIN
  SELECT CASE
    WHEN NEW.raw_kr IS NOT OLD.raw_kr
      THEN RAISE(ABORT, 'IMMUTABLE: source_items.raw_kr (ko-KR original) is immutable')
    WHEN NEW.raw_lang IS NOT OLD.raw_lang
      THEN RAISE(ABORT, 'IMMUTABLE: source_items.raw_lang is immutable')
    WHEN NEW.source_url IS NOT OLD.source_url
      OR NEW.source_url_hash IS NOT OLD.source_url_hash
      OR NEW.source_platform IS NOT OLD.source_platform
      OR NEW.source_posted_at IS NOT OLD.source_posted_at
      THEN RAISE(ABORT, 'IMMUTABLE: source_items provenance columns are immutable')
  END;
END;

-- physical publish gate: published requires a passing verification_log + 6 passed translations
CREATE TRIGGER IF NOT EXISTS trg_source_items_publish_gate
BEFORE UPDATE OF status ON source_items
FOR EACH ROW
WHEN NEW.status = 'published' AND OLD.status <> 'published'
BEGIN
  SELECT CASE
    WHEN NOT EXISTS (
      SELECT 1 FROM verification_logs vl
       WHERE vl.source_item_id = NEW.id AND vl.action = 'pass'
    )
      THEN RAISE(ABORT, 'PUBLISH_BLOCKED: no passing verification_log')
    WHEN (
      SELECT COUNT(DISTINCT lang) FROM translations t
       WHERE t.source_item_id = NEW.id AND t.qa_status = 'passed'
    ) < 6
      THEN RAISE(ABORT, 'PUBLISH_BLOCKED: passed translations < 6')
  END;
END;

-- verification_logs INSERT -> apply action to source_items.status
CREATE TRIGGER IF NOT EXISTS trg_verification_logs_apply
AFTER INSERT ON verification_logs
FOR EACH ROW
BEGIN
  UPDATE source_items
     SET status = CASE NEW.action
                    WHEN 'pass' THEN 'verified'
                    WHEN 'quarantine' THEN 'unconfirmed'
                    ELSE 'blocked'
                  END,
         is_rumor = CASE WHEN NEW.action = 'quarantine' THEN 1 ELSE is_rumor END
   WHERE id = NEW.source_item_id
     AND status IN ('draft','verified','unconfirmed','blocked');
END;

-- editing translation content after a pass resets qa_status to pending
CREATE TRIGGER IF NOT EXISTS trg_translations_reset_qa
AFTER UPDATE OF title, summary ON translations
FOR EACH ROW
WHEN OLD.qa_status = 'passed' AND NEW.qa_status = 'passed'
BEGIN
  UPDATE translations
     SET qa_status = 'pending',
         qa_notes = COALESCE(qa_notes, 'QA reset: content edited after pass')
   WHERE id = NEW.id;
END;

-- ---------------------------------------------------------------------------
-- View: latency_metrics
-- ---------------------------------------------------------------------------
DROP VIEW IF EXISTS latency_metrics;
CREATE VIEW latency_metrics AS
SELECT
  si.id AS source_item_id,
  si.group_id,
  si.source_platform,
  si.category,
  si.status,
  si.source_posted_at,
  si.ingested_at,
  si.published_at,
  CAST(ROUND((julianday(si.ingested_at) - julianday(si.source_posted_at)) * 86400) AS INTEGER) AS source_to_ingest_sec,
  CAST(ROUND((julianday(si.published_at) - julianday(si.ingested_at)) * 86400) AS INTEGER) AS ingest_to_publish_sec,
  CAST(ROUND((julianday(si.published_at) - julianday(si.source_posted_at)) * 86400) AS INTEGER) AS end_to_end_sec
FROM source_items si
WHERE si.published_at IS NOT NULL;
