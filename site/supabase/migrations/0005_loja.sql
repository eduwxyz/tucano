-- The Loja's community side: people publish their agents and teams, the owner reviews each version
-- before it shows, and every Tucano reads the approved catalog from tucano.sh (site/loja.js).
-- Same rule as the rest of the site: only the site worker reads or writes these, with the secret key.
-- Row level security is on with no policy and the public roles have no grant, so the project's public
-- key opens none of it. The app never talks to Supabase: it talks to tucano.sh.

-- ---------- who publishes ----------

-- An account exists only to publish: someone who only adds items from the Loja never has one. It is
-- made the first time an email confirms a code. The name is what the Loja shows as the author; the
-- email never leaves the worker.
create table public.loja_accounts (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email) and length(email) between 3 and 254 and email like '%_@_%'),
  name text check (length(name) between 1 and 60),
  banned boolean not null default false, -- by hand: can't sign in or publish
  created_at timestamptz not null default now()
);

-- The code sent by email, one at a time per address: asking again replaces it. Kept as a hash.
create table public.loja_codes (
  email text primary key,
  code_hash text not null,
  attempts int not null default 0,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

-- A signed-in app (or browser): the token it keeps is never stored, only its hash.
create table public.loja_sessions (
  token_hash text primary key,
  account uuid not null references public.loja_accounts (id) on delete cascade,
  created_at timestamptz not null default now(),
  last_used_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index loja_sessions_by_account on public.loja_sessions (account);

-- ---------- what is published ----------

-- An item: an agent or a team, with an address (slug) kept for good. owner is null for Tucano's own
-- items (official). approved_version is what the catalog shows; null until a version is approved.
create table public.loja_items (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$'),
  kind text not null check (kind in ('agent', 'team')),
  owner uuid references public.loja_accounts (id) on delete set null,
  official boolean not null default false,
  verified boolean not null default false, -- by hand: an author whose items were checked
  featured boolean not null default false, -- by hand: shown large above its kind
  installs int not null default 0,
  approved_version uuid,
  removed_at timestamptz, -- taken down by its author or by the review: out of the catalog
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index loja_items_by_owner on public.loja_items (owner, updated_at desc);

-- Each version sent goes to the review. data is the item as the app reads it (src/shared/store-data.ts):
-- its texts in one language, its agents' instructions, routines and what they need connected. flags are
-- what the automatic check found on the way in (a key, hidden text, a link…), for the review to see.
create table public.loja_versions (
  id uuid primary key default gen_random_uuid(),
  item uuid not null references public.loja_items (id) on delete cascade,
  version int not null check (version >= 1),
  data jsonb not null check (jsonb_typeof(data) = 'object' and octet_length(data::text) <= 200000),
  lang text not null check (lang in ('pt', 'en')),
  category text not null check (category ~ '^[a-z-]{1,40}$'),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  note text check (length(note) <= 2000), -- the review's reason, shown to the author
  flags jsonb not null default '[]' check (jsonb_typeof(flags) = 'array'),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  unique (item, version)
);
create index loja_versions_queue on public.loja_versions (status, created_at);

alter table public.loja_items
  add constraint loja_items_approved_version_fk foreign key (approved_version) references public.loja_versions (id) on delete set null;

-- What someone flagged about an item they saw in the Loja. No account needed: the install id is the
-- same random id the surveys use.
create table public.loja_reports (
  id uuid primary key default gen_random_uuid(),
  item uuid not null references public.loja_items (id) on delete cascade,
  reason text not null check (length(reason) between 1 and 1000),
  install_id text check (install_id ~ '^[A-Za-z0-9_-]{8,64}$'),
  status text not null default 'new' check (status in ('new', 'seen', 'done')),
  created_at timestamptz not null default now()
);

-- One more install of an item, counted by the worker when an app says it added it.
create function public.loja_count_install(p_slug text) returns void
language sql security definer set search_path = public as $$
  update public.loja_items set installs = installs + 1 where slug = p_slug and removed_at is null and approved_version is not null;
$$;

comment on table public.loja_accounts is 'Loja: who publishes. RLS on, no policies: only the site worker.';
comment on table public.loja_items is 'Loja: published agents and teams. RLS on, no policies: only the site worker.';
comment on table public.loja_versions is 'Loja: each version sent, with its review. RLS on, no policies: only the site worker.';

alter table public.loja_accounts enable row level security;
alter table public.loja_codes enable row level security;
alter table public.loja_sessions enable row level security;
alter table public.loja_items enable row level security;
alter table public.loja_versions enable row level security;
alter table public.loja_reports enable row level security;
revoke all on table public.loja_accounts, public.loja_codes, public.loja_sessions, public.loja_items, public.loja_versions, public.loja_reports from anon, authenticated;
revoke all on function public.loja_count_install(text) from public, anon, authenticated;
grant execute on function public.loja_count_install(text) to service_role;
