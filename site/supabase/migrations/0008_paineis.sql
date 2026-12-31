-- The panels the app shows (src/shared/panels.ts is their format, docs/panels.md how they work), written at
-- tucano.sh/paineis/ and served by the site worker (paineis.js). Same rule as the surveys: row level security with no
-- policy and no grant, so only the worker's secret key reads or writes them.

create table public.panels (
  id text primary key check (id ~ '^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$'),
  doc jsonb not null check (jsonb_typeof(doc) = 'object'),
  state text not null default 'draft' check (state in ('draft', 'live', 'ended')),
  live_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.panels is 'Panels the Tucano app shows. Only the live ones are served. RLS on, no policies.';

-- One answer per install, panel and step: answering again replaces it. install_id is the random id the surveys use.
create table public.panel_answers (
  panel_id text not null references public.panels (id) on delete cascade,
  install_id uuid not null,
  step text not null check (length(step) between 1 and 30),
  value text[] not null check (cardinality(value) between 1 and 6),
  app_version text check (length(app_version) <= 40),
  os text check (length(os) <= 40),
  lang text check (lang in ('pt', 'en')),
  created_at timestamptz not null default now(),
  primary key (panel_id, install_id, step)
);
comment on table public.panel_answers is 'Answers to the app''s panels, one per install and step. RLS on, no policies.';

-- An email someone left on a panel, by itself: no install, no version, nothing that ties it to the answers above.
create table public.panel_emails (
  panel_id text not null references public.panels (id) on delete cascade,
  email text not null check (length(email) between 5 and 254),
  lang text check (lang in ('pt', 'en')),
  created_on date not null default current_date, -- the day only: a time would match it with an answer
  primary key (panel_id, email)
);
comment on table public.panel_emails is 'Emails left on the app''s panels, apart from the answers. RLS on, no policies.';

alter table public.panels enable row level security;
alter table public.panel_answers enable row level security;
alter table public.panel_emails enable row level security;
revoke all on table public.panels, public.panel_answers, public.panel_emails from anon, authenticated;

-- How many said each thing. security_invoker: it opens nothing the tables keep closed.
create view public.panel_results with (security_invoker = true) as
select a.panel_id, a.step, v.value, count(*) as answers, max(a.created_at) as last_at
from public.panel_answers a cross join lateral unnest(a.value) as v (value)
group by a.panel_id, a.step, v.value;

create view public.panel_people with (security_invoker = true) as
select p.id as panel_id,
  (select count(distinct a.install_id) from public.panel_answers a where a.panel_id = p.id) as people,
  (select count(*) from public.panel_emails e where e.panel_id = p.id) as emails
from public.panels p;
revoke all on table public.panel_results, public.panel_people from anon, authenticated;
