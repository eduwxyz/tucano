// What search engines and AI crawlers read, checked on every page build.mjs makes: one language per
// page, its own canonical address, hreflang links that point both ways, structured data that parses,
// and a sitemap with every page that can be found and none that can't. Run on a copy of the site, so
// dist/ here is left alone. A new page or guide gets all of this for free.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const SITE = 'https://tucano.sh'
const SITE_DIR = fileURLToPath(new URL('.', import.meta.url))

const dir = mkdtempSync(join(tmpdir(), 'tucano-seo-'))
for (const f of readdirSync(SITE_DIR)) if (f !== 'dist' && f !== 'node_modules') cpSync(join(SITE_DIR, f), join(dir, f), { recursive: true })
execFileSync(process.execPath, ['build.mjs'], { cwd: dir, stdio: 'pipe' })
const DIST = join(dir, 'dist')
process.on('exit', () => rmSync(dir, { recursive: true, force: true }))

const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]))
// Every page, by its address: dist/en/support/index.html → https://tucano.sh/en/support/
const pages = new Map(walk(DIST).filter((f) => f.endsWith('index.html')).map((f) => [`${SITE}/${relative(DIST, f).replace(/index\.html$/, '')}`, readFileSync(f, 'utf8')]))
const pageAt = (url) => pages.get(url)

const attr = (tag, name) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1]
const head = (html) => html.slice(0, html.indexOf('</head>'))
const noindex = (html) => /<meta name="robots" content="[^"]*noindex/.test(head(html))
const outsideCode = (html) => html.replace(/<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>/g, '')
const ld = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]))
const sitemap = readFileSync(join(DIST, 'sitemap.xml'), 'utf8')
const inSitemap = [...sitemap.matchAll(/<url><loc>([^<]+)<\/loc><lastmod>([^<]+)<\/lastmod>/g)].map(([, loc, lastmod]) => ({ loc, lastmod }))

test('there are pages to check', () => {
  assert.ok(pages.size >= 10, `only ${pages.size} pages in dist/`)
})

for (const [url, html] of pages) {
  test(`${url}: one language, its own address, links both ways, data that parses`, () => {
    const lang = html.match(/<html lang="([^"]+)">/)?.[1]
    assert.ok(lang === 'pt-BR' || lang === 'en', `<html lang> is ${lang}`)
    const other = lang === 'en' ? 'pt-BR' : 'en'
    const stray = outsideCode(html).match(new RegExp(`<[a-zA-Z][^>]*\\slang="${other}"[^>]*>`))
    assert.equal(stray, null, `text in ${other} left in the ${lang} page: ${stray?.[0]}`)

    const h = head(html)
    assert.match(h, /<title>[^<]{10,}<\/title>/, 'no title')
    assert.match(h, /<meta name="description"[^>]* content="[^"]{50,}"/, 'no description, or a very short one')
    const canon = h.match(/<link rel="canonical" href="([^"]+)">/g) || []
    assert.equal(canon.length, 1, `${canon.length} canonical links`)
    assert.equal(attr(canon[0], 'href'), url, 'the canonical address is another page')

    // hreflang: both languages and x-default, each a page we publish, each pointing back here.
    const alts = Object.fromEntries([...h.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)">/g)].map(([, l, u]) => [l, u]))
    assert.deepEqual(Object.keys(alts).sort(), ['en', 'pt-BR', 'x-default'])
    assert.equal(alts[lang], url, `hreflang="${lang}" isn't this page`)
    for (const [l, u] of Object.entries(alts)) {
      const there = pageAt(u)
      assert.ok(there, `hreflang="${l}" points at ${u}, which isn't published`)
      assert.match(head(there), new RegExp(`hreflang="${lang}" href="${url.replace(/[.?*+^$()[\]{}|\\]/g, '\\$&')}"`), `${u} doesn't point back here`)
    }

    const data = ld(html)
    assert.ok(data.length >= 1, 'no structured data')
    for (const node of data.flatMap((d) => d['@graph'] || [d])) {
      if (node.inLanguage) assert.equal(node.inLanguage, lang, `${node['@type']} says inLanguage ${node.inLanguage}`)
    }
  })
}

test('the sitemap lists every page that can be found, with a real date, and nothing else', () => {
  const listed = new Set(inSitemap.map((u) => u.loc))
  assert.equal(listed.size, inSitemap.length, 'an address twice in the sitemap')
  for (const { loc, lastmod } of inSitemap) {
    const html = pageAt(loc)
    assert.ok(html, `${loc} is in the sitemap but not published`)
    assert.ok(!noindex(html), `${loc} is in the sitemap but asks not to be indexed`)
    assert.match(lastmod, /^\d{4}-\d{2}-\d{2}$/)
  }
  for (const [url, html] of pages) {
    if (!noindex(html)) assert.ok(listed.has(url), `${url} can be indexed but isn't in the sitemap`)
  }
})

test('robots.txt lets everyone in and names the sitemap', () => {
  const robots = readFileSync(join(DIST, 'robots.txt'), 'utf8')
  assert.doesNotMatch(robots, /^Disallow:\s*\/\s*$/m)
  assert.match(robots, new RegExp(`^Sitemap: ${SITE}/sitemap.xml$`, 'm'))
})

test('every tucano.sh link in llms.txt is a page we publish', () => {
  const llms = readFileSync(join(DIST, 'llms.txt'), 'utf8')
  const links = [...llms.matchAll(/\]\((https:\/\/tucano\.sh\/[^)]*)\)/g)].map((m) => m[1])
  assert.ok(links.length >= 5)
  for (const u of links) assert.ok(pageAt(u), `llms.txt links ${u}, which isn't published`)
  assert.ok(existsSync(join(DIST, 'sitemap.xml')))
})
