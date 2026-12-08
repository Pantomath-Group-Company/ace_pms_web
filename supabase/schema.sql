-- ============================================================================
-- ACE PMS — Supabase schema (idempotent). Paste into Supabase → SQL Editor
-- and Run. Safe to re-run.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table if not exists public.documents (
  id          uuid primary key default gen_random_uuid(),
  title       text not null,
  category    text not null,          -- Product decks | Monthly factsheets | Compliance & disclosures | Forms
  strategy    text,
  file_path   text,                   -- path in the 'documents' storage bucket
  file_name   text,
  file_type   text,
  uploaded_by text,
  seeded      boolean not null default false,
  created_at  timestamptz not null default now()
);

-- Upload history: earlier files replaced by the current one are kept in Storage
-- and listed here, newest first: [{ path, fileName, fileType, uploadedBy, uploadedAt }].
alter table public.documents add column if not exists file_history     jsonb not null default '[]'::jsonb;
alter table public.documents add column if not exists file_uploaded_at timestamptz;

create table if not exists public.articles (
  id           uuid primary key default gen_random_uuid(),
  kind         text not null default 'Article',   -- Article | Blog | Media
  category     text not null,
  title        text not null,
  summary      text not null,
  body         text,
  read_time    text,
  link         text,
  published_by text,
  seeded       boolean not null default false,
  created_at   timestamptz not null default now()
);

create table if not exists public.client_onboarding (
  id         uuid primary key default gen_random_uuid(),
  full_name  text not null,
  email      text not null,
  mobile     text not null,
  pan        text not null,
  notes      text,
  documents  jsonb not null default '[]'::jsonb,  -- [{key,label,path,fileName}]
  status     text not null default 'new',
  created_at timestamptz not null default now()
);

-- "Request a callback" enquiries from the public Contact page.
create table if not exists public.callbacks (
  id           uuid primary key default gen_random_uuid(),
  name         text not null,
  mobile       text not null,
  email        text not null,
  corpus       text,
  visitor_type text,
  city         text,
  message      text,
  status       text not null default 'new',
  created_at   timestamptz not null default now()
);

-- One month-end NAV series per strategy, driving the growth chart on the Home
-- and Strategies pages. Uploaded from the Console (parsed from an Excel file).
create table if not exists public.strategy_nav (
  strategy_id text primary key,                    -- multicap | tentrillion | multiasset
  since       date not null,                       -- inception (first month)
  as_of       date not null,                       -- latest month
  labels      jsonb not null default '[]'::jsonb,  -- ["Aug 2018", ...]
  points      jsonb not null default '[]'::jsonb,  -- [[strategyRebased, benchmarkRebased], ...]
  uploaded_by text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- One horizon-returns row per strategy, driving the Performance page tables and
-- the returns grid in the strategy showcase. Arrays are [1Y, 3Y, 5Y, SI] TWRR %.
create table if not exists public.strategy_performance (
  strategy_id text primary key,                    -- multicap | tentrillion | multiasset
  portfolio   jsonb not null default '[]'::jsonb,  -- [1Y, 3Y, 5Y, SinceInception]
  benchmark   jsonb not null default '[]'::jsonb,  -- [1Y, 3Y, 5Y, SinceInception]
  uploaded_by text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Per-strategy editable copy (Console → Track Record). Overrides the built-in
-- track-record banner on the Strategies page; '' hides it, no row = built-in.
create table if not exists public.strategy_notes (
  strategy_id  text primary key,                   -- multicap | tentrillion | multiasset
  track_record text not null default '',
  updated_by   text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- Immutable log of every change made from the Console. Readable by System
-- Admins only; rows can be inserted but never updated or deleted from the app.
create table if not exists public.audit_logs (
  id          uuid primary key default gen_random_uuid(),
  actor_id    uuid,
  actor_email text not null,
  actor_name  text,
  action      text not null,      -- create | update | delete | upload | reset
  entity      text not null,      -- document | article | strategy_nav | strategy_performance | strategy_note | user | callback
  entity_id   text,
  summary     text not null,
  details     jsonb,
  created_at  timestamptz not null default now()
);
create index if not exists audit_logs_created_at_idx on public.audit_logs (created_at desc);

-- ---------------------------------------------------------------------------
-- Roles
-- Each team account carries its role in auth.users.raw_app_meta_data->>'role'
-- ('system_admin' | 'admin'; missing = 'admin'). app_metadata can only be set
-- with the service_role (Edge Functions / SQL editor), never by the user.
-- Bootstrap your first System Admin once in the SQL editor:
--   update auth.users
--      set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"system_admin"}'
--    where email = 'you@acm.co.in';
-- ---------------------------------------------------------------------------
create or replace function public.is_system_admin()
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select exists (
    select 1 from auth.users
     where id = auth.uid()
       and raw_app_meta_data->>'role' = 'system_admin'
  );
$$;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.documents         enable row level security;
alter table public.articles          enable row level security;
alter table public.client_onboarding enable row level security;
alter table public.callbacks         enable row level security;
alter table public.strategy_nav      enable row level security;
alter table public.strategy_performance enable row level security;
alter table public.strategy_notes    enable row level security;
alter table public.audit_logs        enable row level security;

-- Public site content: anyone may read
drop policy if exists "documents public read" on public.documents;
create policy "documents public read" on public.documents for select using (true);

drop policy if exists "articles public read" on public.articles;
create policy "articles public read" on public.articles for select using (true);

-- Only signed-in team members may write content
drop policy if exists "documents team write" on public.documents;
create policy "documents team write" on public.documents for all to authenticated using (true) with check (true);

drop policy if exists "articles team write" on public.articles;
create policy "articles team write" on public.articles for all to authenticated using (true) with check (true);

drop policy if exists "strategy_nav public read" on public.strategy_nav;
create policy "strategy_nav public read" on public.strategy_nav for select using (true);

drop policy if exists "strategy_nav team write" on public.strategy_nav;
create policy "strategy_nav team write" on public.strategy_nav for all to authenticated using (true) with check (true);

drop policy if exists "strategy_performance public read" on public.strategy_performance;
create policy "strategy_performance public read" on public.strategy_performance for select using (true);

drop policy if exists "strategy_performance team write" on public.strategy_performance;
create policy "strategy_performance team write" on public.strategy_performance for all to authenticated using (true) with check (true);

drop policy if exists "strategy_notes public read" on public.strategy_notes;
create policy "strategy_notes public read" on public.strategy_notes for select using (true);

drop policy if exists "strategy_notes team write" on public.strategy_notes;
create policy "strategy_notes team write" on public.strategy_notes for all to authenticated using (true) with check (true);

-- Audit log: any team member's own actions are recorded (actor must be the
-- caller); only System Admins may read. No update/delete policies → immutable.
drop policy if exists "audit_logs team insert" on public.audit_logs;
create policy "audit_logs team insert" on public.audit_logs for insert to authenticated
  with check (actor_id = auth.uid());

drop policy if exists "audit_logs system admin read" on public.audit_logs;
create policy "audit_logs system admin read" on public.audit_logs for select to authenticated
  using (public.is_system_admin());

-- Onboarding: the public may submit; only the team may read
drop policy if exists "onboarding public insert" on public.client_onboarding;
create policy "onboarding public insert" on public.client_onboarding for insert to anon, authenticated with check (true);

drop policy if exists "onboarding team read" on public.client_onboarding;
create policy "onboarding team read" on public.client_onboarding for select to authenticated using (true);

-- Callbacks: the public may submit; only the team may read
drop policy if exists "callbacks public insert" on public.callbacks;
create policy "callbacks public insert" on public.callbacks for insert to anon, authenticated with check (true);

drop policy if exists "callbacks team read" on public.callbacks;
create policy "callbacks team read" on public.callbacks for select to authenticated using (true);

-- Enquiry → Lead pipeline and notification-email status (Console → Enquiries).
--   status:       'new' (enquiry) | 'lead' (converted to a qualified lead)
--   email_status: 'pending' | 'sent' | 'failed' (null = submitted before tracking)
alter table public.callbacks add column if not exists email_status text;
alter table public.callbacks add column if not exists email_error  text;
alter table public.callbacks add column if not exists converted_at timestamptz;
alter table public.callbacks add column if not exists converted_by text;

drop policy if exists "callbacks team update" on public.callbacks;
create policy "callbacks team update" on public.callbacks for update to authenticated using (true) with check (true);

-- The public form can't read or update rows, so it reports the email outcome
-- through this function. It only touches rows still 'pending'.
create or replace function public.set_callback_email_status(p_id uuid, p_status text, p_error text default null)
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
grant execute on function public.set_callback_email_status(uuid, text, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Storage buckets
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public) values ('documents','documents', true)
  on conflict (id) do nothing;
insert into storage.buckets (id, name, public) values ('onboarding','onboarding', false)
  on conflict (id) do nothing;

-- documents bucket: public read, team write
drop policy if exists "documents storage read" on storage.objects;
create policy "documents storage read" on storage.objects for select using (bucket_id = 'documents');

drop policy if exists "documents storage write" on storage.objects;
create policy "documents storage write" on storage.objects for insert to authenticated with check (bucket_id = 'documents');

drop policy if exists "documents storage delete" on storage.objects;
create policy "documents storage delete" on storage.objects for delete to authenticated using (bucket_id = 'documents');

-- onboarding bucket: public may upload, only team may read (sensitive KYC)
drop policy if exists "onboarding storage insert" on storage.objects;
create policy "onboarding storage insert" on storage.objects for insert to anon, authenticated with check (bucket_id = 'onboarding');

drop policy if exists "onboarding storage read" on storage.objects;
create policy "onboarding storage read" on storage.objects for select to authenticated using (bucket_id = 'onboarding');

-- ---------------------------------------------------------------------------
-- Seed content (only if the tables are empty) — mirrors the original site copy
-- ---------------------------------------------------------------------------
insert into public.documents (title, category, seeded)
select * from (values
  ('ACE Multicap',                    'Product decks', true),
  ('ACE Ten Trillion Opportunities',  'Product decks', true),
  ('ACE Multi-Asset',                 'Product decks', true),
  ('ACE Multicap — June 2026',        'Monthly factsheets', true),
  ('ACE Ten Trillion — June 2026',    'Monthly factsheets', true),
  ('ACE Multi-Asset — June 2026',     'Monthly factsheets', true),
  ('Investor Charter',                'Compliance & disclosures', true),
  ('SEBI Disclosure Document',        'Compliance & disclosures', true),
  ('Fee illustration',                'Compliance & disclosures', true),
  ('Investor Grievance',              'Compliance & disclosures', true),
  ('Account opening form',            'Forms', true),
  ('PIS account guidance for NRIs',   'Forms', true)
) as v(title, category, seeded)
where not exists (select 1 from public.documents);

insert into public.articles (kind, category, title, summary, read_time, published_by, seeded)
select * from (values
  ('Article', 'Strategy commentary', 'What drove our portfolios this month',
   'Strategy-wise commentary tied to the monthly factsheets — attribution, changes and outlook.',
   '6 min', 'ACE PMS Desk', true),
  ('Article', 'In the media', 'ACE PMS in the press',
   'Interviews, quotes and coverage of our strategies and market views.',
   '3 min', 'ACE PMS Desk', true)
) as v(kind, category, title, summary, read_time, published_by, seeded)
where not exists (select 1 from public.articles);
