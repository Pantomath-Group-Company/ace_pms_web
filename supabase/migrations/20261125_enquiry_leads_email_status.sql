-- =============================================================================
-- Migration: Enquiries → Leads + notification-email status
-- Date:      2026-11-25
--
-- WHAT IT DOES (additive only — safe on the live database):
--   • Adds 5 nullable/defaulted columns to public.callbacks
--   • Adds one RLS policy letting signed-in team members UPDATE callbacks
--   • Adds one function the public Contact form uses to record email outcome
--
-- WHAT IT DOES NOT DO:
--   • No DROP of tables/columns, no data changes to existing rows, no change to
--     existing policies (public insert / team read stay exactly as they are).
--
-- Existing rows: status stays 'new' (shown under Enquiries), email_status stays
-- NULL (shown as "Email status n/a"). Re-running this file is harmless.
--
-- HOW TO RUN: Supabase Dashboard → SQL Editor → paste this file → Run.
-- =============================================================================

begin;

-- 1. New columns (IF NOT EXISTS → no-op if already present) -------------------
alter table public.callbacks add column if not exists status       text not null default 'new';
alter table public.callbacks add column if not exists email_status text;         -- pending | sent | failed
alter table public.callbacks add column if not exists email_error  text;
alter table public.callbacks add column if not exists converted_at timestamptz;
alter table public.callbacks add column if not exists converted_by text;

-- 2. Team can convert enquiries to leads (and back) ---------------------------
--    Only signed-in Console users; the public still cannot read or edit rows.
drop policy if exists "callbacks team update" on public.callbacks;
create policy "callbacks team update" on public.callbacks
  for update to authenticated
  using (true) with check (true);

-- 3. Email-status reporter for the public Contact form -------------------------
--    The public can insert but not update, so the form calls this after sending
--    the email. It can only change a row that is still 'pending', and only to
--    'sent' or 'failed' — it can't touch any other column or row.
create or replace function public.set_callback_email_status(
  p_id     uuid,
  p_status text,
  p_error  text default null
)
returns void
language sql
security definer
set search_path = public
as $$
  update public.callbacks
     set email_status = p_status,
         email_error  = left(p_error, 500)
   where id = p_id
     and email_status = 'pending'
     and p_status in ('sent', 'failed');
$$;

revoke all on function public.set_callback_email_status(uuid, text, text) from public;
grant execute on function public.set_callback_email_status(uuid, text, text) to anon, authenticated;

commit;

-- =============================================================================
-- VERIFY (optional — run after the migration):
--
--   select column_name, data_type, column_default
--     from information_schema.columns
--    where table_schema = 'public' and table_name = 'callbacks'
--    order by ordinal_position;
--
--   select policyname, cmd from pg_policies where tablename = 'callbacks';
-- =============================================================================

-- =============================================================================
-- ROLLBACK (only if ever needed — run manually; removes the new features):
--
--   begin;
--   drop function if exists public.set_callback_email_status(uuid, text, text);
--   drop policy  if exists "callbacks team update" on public.callbacks;
--   alter table public.callbacks drop column if exists converted_by;
--   alter table public.callbacks drop column if exists converted_at;
--   alter table public.callbacks drop column if exists email_error;
--   alter table public.callbacks drop column if exists email_status;
--   -- (leave `status` in place: it existed in the original schema)
--   commit;
-- =============================================================================
