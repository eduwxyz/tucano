-- The list for the Android app, while it is in testing (site/worker.js writes it, through /api/lista with
-- `list: 'android'`). A table of its own: an email already in public.waitlist, for a plan, still gets in.
-- Same rule as the waitlist: row level security with no policy and no grant, so only the site worker's
-- secret key reads or writes it. Each email once; signing up again changes nothing.
create table public.android_waitlist (
  email text primary key check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(email) <= 254),
  lang text not null default 'pt' check (lang in ('pt', 'en')),
  source text check (length(source) <= 200),
  consent_at timestamptz not null,
  created_at timestamptz not null default now(),
  invited_at timestamptz                                    -- when they were let in, by hand
);
comment on table public.android_waitlist is 'Who asked for the Android app. RLS on, no policies: only the site worker.';

alter table public.android_waitlist enable row level security;
revoke all on table public.android_waitlist from anon, authenticated;
