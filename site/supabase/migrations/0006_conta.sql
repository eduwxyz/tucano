-- The Tucano account: the sign-in that was born in the Loja (0005) becomes the person's account, not
-- only the Loja's. It stays optional: nobody needs it to use Tucano or to add from the Loja. When the
-- owner of a Tucano signs in, that Tucano is linked to the account, and the account lists its Tucanos.
-- Linking copies nothing of the Tucano: no agents, conversations, memories or keys leave the computer.
-- Same rule as the rest of the site: only the site worker (site/conta.js) reads or writes these.

alter table public.loja_accounts rename to accounts;
alter table public.loja_codes rename to account_codes;
alter table public.loja_sessions rename to account_sessions;
alter index public.loja_sessions_by_account rename to account_sessions_by_account;

comment on table public.accounts is 'Tucano accounts (optional): who publishes in the Loja and owns linked Tucanos. RLS on, no policies: only the site worker.';

-- A Tucano linked to an account. install is a random id the app makes for this only (not the usage
-- telemetry id, so the account never ties to usage counts). A Tucano belongs to one account at a time:
-- linking it to another moves it. name, platform and version are what the account page shows.
create table public.account_tucanos (
  id uuid primary key default gen_random_uuid(),
  account uuid not null references public.accounts (id) on delete cascade,
  install text not null unique check (install ~ '^[A-Za-z0-9_-]{16,64}$'),
  name text not null check (length(name) between 1 and 60),
  platform text not null check (platform in ('mac', 'windows', 'linux', 'server')),
  version text check (length(version) <= 30),
  linked_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index account_tucanos_by_account on public.account_tucanos (account, last_seen_at desc);

-- The session a linked Tucano signed in with: unlinking the Tucano signs it out (cascade). Null for a
-- browser (the review page) or a person who isn't the Tucano's owner.
alter table public.account_sessions add column tucano uuid references public.account_tucanos (id) on delete cascade;

comment on table public.account_tucanos is 'Tucanos linked to an account. RLS on, no policies: only the site worker.';

alter table public.account_tucanos enable row level security;
revoke all on table public.account_tucanos from anon, authenticated;
