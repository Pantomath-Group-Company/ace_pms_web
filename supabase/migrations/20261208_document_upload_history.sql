-- =============================================================================
-- Migration: Document upload history (Console → Factsheets / Decks / Compliance / Forms)
-- Date:      2026-12-08
--
-- WHAT IT DOES (additive only — safe on the live database):
--   • Adds 2 columns to public.documents:
--       file_history     — list of earlier files replaced by the current one
--       file_uploaded_at — when the current file was uploaded
--
-- WHAT IT DOES NOT DO:
--   • No DROP, no change to existing rows' files, no policy changes.
--     Existing documents keep working and simply start with an empty history.
--
-- Re-running this file is harmless.
-- HOW TO RUN: Supabase Dashboard → SQL Editor → paste this file → Run.
-- =============================================================================

begin;

-- [{ path, fileName, fileType, uploadedBy, uploadedAt }], newest first
alter table public.documents add column if not exists file_history     jsonb not null default '[]'::jsonb;
alter table public.documents add column if not exists file_uploaded_at timestamptz;

commit;

-- =============================================================================
-- VERIFY (optional):
--   select column_name, data_type from information_schema.columns
--    where table_schema = 'public' and table_name = 'documents'
--    order by ordinal_position;
--
-- ROLLBACK (only if ever needed — earlier file versions stay in Storage but
-- are no longer listed):
--   alter table public.documents drop column if exists file_history;
--   alter table public.documents drop column if exists file_uploaded_at;
-- =============================================================================
