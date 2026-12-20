// Is Google indexing each page of the sitemap, and what does each one get from search? Asks Google
// Search Console (the tucano.sh domain property, verified by the DNS TXT record) about every address
// in https://tucano.sh/sitemap.xml: its index state, last crawl, the canonical Google chose, and its
// clicks, impressions and average position over the last 28 days.
//   node indexacao.mjs                  every page
//   node indexacao.mjs guias            only the addresses that contain "guias"
// It needs a Google token that can read Search Console, from an account with access to the property.
// Once, on this Mac (it opens the browser):
//   gcloud auth application-default login --scopes=https://www.googleapis.com/auth/webmasters.readonly,https://www.googleapis.com/auth/cloud-platform
// Or pass one in GSC_TOKEN. Google bills the calls (free) to a Cloud project with the Search Console API
// on: tucano-5cc1b, or GSC_QUOTA_PROJECT. Google allows 2,000 inspections a day: plenty for the sitemap.
import { execFileSync } from 'node:child_process'

const PROPERTY = process.env.GSC_PROPERTY || 'sc-domain:tucano.sh'
const SITEMAP = process.env.SITEMAP || 'https://tucano.sh/sitemap.xml'
const QUOTA_PROJECT = process.env.GSC_QUOTA_PROJECT || 'tucano-5cc1b'
const only = process.argv[2] || ''

const token = process.env.GSC_TOKEN || (() => {
  try {
    return execFileSync('gcloud', ['auth', 'application-default', 'print-access-token'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    console.error('No Google token. Run, once:\n  gcloud auth application-default login --scopes=https://www.googleapis.com/auth/webmasters.readonly,https://www.googleapis.com/auth/cloud-platform\nor set GSC_TOKEN.')
    process.exit(1)
  }
})()

async function google(url, body) {
  const res = await fetch(url, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'x-goog-user-project': QUOTA_PROJECT, 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const data = await res.json()
  if (!res.ok) {
    const msg = data.error?.message || res.statusText
    if (res.status === 403 && /scope/i.test(msg)) console.error('The token can\'t read Search Console: log in again with the webmasters.readonly scope (see the top of this file).')
    throw new Error(`${res.status} ${msg}`)
  }
  return data
}

const xml = await (await fetch(SITEMAP)).text()
const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]).filter((u) => u.includes(only))

// Clicks and impressions per page, last 28 days (Search Console's data runs ~2 days behind).
const day = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10)
const perf = new Map()
const report = await google(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(PROPERTY)}/searchAnalytics/query`, { startDate: day(30), endDate: day(2), dimensions: ['page'], rowLimit: 1000 })
for (const r of report.rows || []) perf.set(r.keys[0], r)

const rows = []
for (const url of urls) {
  const { inspectionResult: r } = await google('https://searchconsole.googleapis.com/v1/urlInspection/index:inspect', { inspectionUrl: url, siteUrl: PROPERTY })
  const idx = r?.indexStatusResult || {}
  const p = perf.get(url)
  rows.push({
    page: url.replace('https://tucano.sh', ''),
    verdict: idx.verdict || '?',
    state: idx.coverageState || '?',
    crawled: idx.lastCrawlTime?.slice(0, 10) || '-',
    canonical: idx.googleCanonical && idx.googleCanonical !== url ? idx.googleCanonical.replace('https://tucano.sh', '') : '',
    clicks: p?.clicks ?? 0,
    impressions: p?.impressions ?? 0,
    position: p ? p.position.toFixed(1) : '-',
  })
}
console.table(rows)
const indexed = rows.filter((r) => r.verdict === 'PASS').length
console.log(`${indexed} of ${rows.length} indexed. Clicks and impressions: ${day(30)} to ${day(2)}.`)
const pages = [...perf.values()].filter((r) => !urls.includes(r.keys[0]) && r.keys[0].includes(only))
if (pages.length) console.log(`Pages getting impressions that aren't in the sitemap: ${pages.map((r) => r.keys[0]).join(', ')}`)
