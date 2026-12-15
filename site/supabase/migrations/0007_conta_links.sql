-- Where an author can be found: handles on known networks (X, LinkedIn, Instagram, YouTube, GitHub,
-- TikTok), shown next to their name on what they publish in the Loja. Handles only, never free links:
-- the address is made from the handle (site/conta.js, src/shared/social.ts).
alter table public.accounts add column links jsonb not null default '{}'
  check (jsonb_typeof(links) = 'object' and octet_length(links::text) <= 1000);
