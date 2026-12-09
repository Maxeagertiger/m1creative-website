-- ============================================================================
-- M1CREATIVE Private Client Progress Tracker — Supabase SQL Setup
-- Run this entire script in the Supabase SQL Editor (Dashboard -> SQL Editor).
-- ============================================================================

-- 1. Enable pgcrypto for gen_random_uuid() (enabled by default on Supabase, safe to ensure)
create extension if not exists pgcrypto;

-- 2. Clients table
create table if not exists public.clients (
    id uuid primary key default gen_random_uuid(),
    token text unique not null check (char_length(token) >= 24),
    first_name text not null,
    business_name text not null,
    package text not null check (package in ('Bronze', 'Silver', 'Gold')),
    stages jsonb not null default '[
        {"key": "deposit", "label": "Deposit", "status": "todo"},
        {"key": "content", "label": "Content", "status": "todo"},
        {"key": "design", "label": "Design", "status": "todo"},
        {"key": "build", "label": "Build", "status": "todo"},
        {"key": "review", "label": "Review", "status": "todo"},
        {"key": "launch", "label": "Launch", "status": "todo"}
    ]'::jsonb,
    current_note text not null default '',
    needs_from_client text not null default '',
    launch_date date,
    archived boolean not null default false,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists clients_token_idx on public.clients (token);
create index if not exists clients_archived_updated_idx on public.clients (archived, updated_at desc);

-- 3. Updates timeline table
create table if not exists public.updates (
    id uuid primary key default gen_random_uuid(),
    client_id uuid not null references public.clients(id) on delete cascade,
    message text not null,
    created_at timestamptz not null default now()
);

create index if not exists updates_client_created_idx on public.updates (client_id, created_at desc);

-- 4. Rate limits table (used by /api functions across serverless instances)
create table if not exists public.rate_limits (
    key text primary key,
    count integer not null default 1,
    reset_at timestamptz not null
);

-- 5. Auto-update updated_at timestamp on clients
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
    new.updated_at = now();
    return new;
end;
$$;

drop trigger if exists trg_clients_updated_at on public.clients;
create trigger trg_clients_updated_at
before update on public.clients
for each row
execute function public.set_updated_at();

-- 6. Row Level Security (RLS) — LOCKED DOWN
-- With RLS enabled and NO public policies, anon and authenticated browser keys
-- have ZERO access to these tables. Only the server-side service_role key
-- (used exclusively inside Vercel /api functions) can read or write.
alter table public.clients enable row level security;
alter table public.updates enable row level security;
alter table public.rate_limits enable row level security;

-- Explicitly revoke any default table privileges from anon/authenticated just in case
revoke all on table public.clients from anon, authenticated;
revoke all on table public.updates from anon, authenticated;
revoke all on table public.rate_limits from anon, authenticated;

-- Explicitly grant full access to service_role (used only by server-side /api functions)
grant all on table public.clients to service_role;
grant all on table public.updates to service_role;
grant all on table public.rate_limits to service_role;
