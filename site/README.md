# Tucano's site

Live at **[tucano.sh](https://tucano.sh)**. One page to edit: `index.html` (CSS and JS inline) and `assets/`. `build.mjs` publishes it twice, in Portuguese at `/` and in English at `/en/`, into `dist/`.

- **Preview:** open `index.html` in a browser (there the PT | EN switch changes the language in place), or run `node build.mjs` and serve `dist/` to see both addresses. `index.html?shot` shows everything at once (for screenshots).
- **Languages:** Portuguese and English, with the PT | EN switch at the top. Every text is written in both, side by side (`<span lang="pt-BR">` and `<span lang="en">`), and the CSS shows the one matching `<html lang>`; what the scripts draw goes through `T(pt, en)`. On the site the address decides: `/` is Portuguese, `/en/` English, and PT | EN goes to the other page and remembers the choice, which later visits follow. With no saved choice, a visitor whose browser speaks the other language gets a link to it at the bottom (no automatic redirect, so search engines see each page as it is).
- **Search:** each page has its own title, description, canonical address and `hreflang` links to the other, plus structured data (the app, the organization and the FAQ, read from the page itself) that `build.mjs` adds. Each published page carries only its own language: the source has both side by side, and `build.mjs` drops the other one, so search engines and AI crawlers don't read the two interleaved. `dist/` also gets `sitemap.xml` (each page's `lastmod` is its file's last commit) and `robots.txt`. `seo.test.mjs` checks all of it on every page, guides included. To see what Google actually indexed and what each page gets from search: `node indexacao.mjs` (it asks Search Console; how to log in is at the top of the file).
- **Other pages:** the comparisons `alternativa-grok-bot.html` (with Grok Bot, MausBot, OpenBot and Rerun) and `alternativa-openclaw.html` (with OpenClaw, Hermes Agent and NanoClaw), styled by `assets/compare.css`, are written the same way, with the English title and descriptions in `data-en` and English links in `data-en-href`; `build.mjs` publishes each at `/alternativa-…/` and `/en/…-alternative/`. A new page goes in its `PAGES` list. The comparison's facts carry their sources and date at the bottom: update both together.
- **Guides:** `guias/` (and `docs/`, the same way) hold one folder per guide with `pt.md` and `en.md`: front matter on top, Markdown below. `build.mjs` (with `guides.mjs`) publishes each through `guia.html` at `/guias/…/` and `/en/guides/…/`, with an index per section, Article, BreadcrumbList, FAQ and HowTo structured data, the sitemap and `llms.txt`. How to write one: [guias/README.md](guias/README.md).
- **Analytics:** PostHog, the snippet in `index.html`'s `<head>`, which `build.mjs` copies into every other page. Only on tucano.sh, with no cookies.
- **Look:** the shapes of the app icon (the round body, the eye, the two-orange beak) in cream, black and orange. The toucan in the hero, the one in the footer and the agents follow the pointer with their eyes.
- **App screens:** drawn in HTML, not screenshots. The #checkout channel in the "Live" section plays by itself and waits for the visitor to approve.
- **Fonts:** Bricolage Grotesque (headings) and Inter (text), served from `assets/fonts/` (the Latin and Latin Extended variable files from Google Fonts, SIL Open Font License), so the first paint waits on no other host.
- **Logos:** `assets/logos/` come from [Simple Icons](https://simpleicons.org) (CC0).
- **Publishing:** served by Cloudflare as static files on `tucano.sh` (`wrangler.jsonc`, which runs `build.mjs` and publishes `dist/`; `_headers` adds the security headers):

  ```bash
  cd site && npx wrangler deploy
  ```
- **Other domains:** `www.tucano.sh`, `tucano.chat`, `usetucano.com` and `tucano.bot` (and their `www`) send a 301 to `tucano.sh`, keeping the path, through the Worker in `redirect/`:

  ```bash
  cd site/redirect && npx wrangler deploy
  ```

### Stripe notifications

Deploy the Worker with the StripeAlert binding and the v2-stripe-alerts migration in
wrangler.jsonc. Configure RESEND_API_KEY and LEADS_TO for email, PHONE_HOOK for phone alerts,
or both. Subscribe the signed endpoint to checkout.session.completed,
checkout.session.async_payment_succeeded, checkout.session.async_payment_failed,
invoice.payment_failed and customer.subscription.deleted.

A recognized event returns 503 until the configured channels accept it. A Durable Object per
event retains the pending note and retries with exponential backoff up to an hour. With no
channel configured the note stays pending. After delivery only a completion marker remains
for 30 days. The event ID is also the email idempotency key and the phone alert UID.

## Your Tucanos

`tucano.sh/entrar/` opened by itself lists the Tucanos we host that an email is in. The site keeps only where the email signed in or
bought (`account_places`) and asks each of them when the list opens (`tucanos.js`, answered by `src/server/account.ts`), so a server
from before 0.9.4 shows as not answering. Before the first deploy with it, run `supabase/migrations/0009_conta_lugares.sql`.

## Panels

What the app shows with no update is written at `tucano.sh/paineis/` ([docs/panels.md](../docs/panels.md)). `build.mjs` builds that page
from `src/panels-page` with the app's own component, so the repository's `npm ci` comes first. Before the first deploy with it, run
`supabase/migrations/0008_paineis.sql`.
