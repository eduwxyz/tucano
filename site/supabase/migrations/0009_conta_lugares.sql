-- "Your Tucanos" (site/tucanos.js): the Tucanos we host that an email has signed in to, or bought. One email, many
-- workspaces. It holds the address and what that Tucano last said about it (its name, the person's role there and how
-- many people it has), never who else is in it. The Tucano itself decides: each time the list opens, tucano.sh asks it
-- whether this email is still in, and a no takes the row out. By email, not by account: a purchase comes before the
-- first sign-in. Same rule as the rest of the account: row level security with no policy and no grant, so only the
-- site worker's secret key reads or writes it.

create table public.account_places (
  email text not null check (length(email) between 3 and 254 and email = lower(email)),
  origin text not null check (origin ~ '^https://[a-z0-9-]+\.pro\.tucano\.sh$'),
  -- Null until that Tucano answered for the first time: until then the row is only a place to ask.
  name text check (length(name) between 1 and 60),
  role text check (role in ('owner', 'admin', 'member')),
  people integer check (people between 1 and 10000),
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  primary key (email, origin)
);
comment on table public.account_places is 'Hosted Tucanos an email signs in to. RLS on, no policies: only the site worker.';

alter table public.account_places enable row level security;
revoke all on table public.account_places from anon, authenticated;
