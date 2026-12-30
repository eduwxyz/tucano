// The sign-in page's own script (entrar.html), run against a small stand-in for the browser: where it
// goes back to, when it asks first, and what it refuses.
//   node --test site/
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const script = /<script>\n([\s\S]*?)<\/script>/.exec(readFileSync(new URL('./entrar.html', import.meta.url), 'utf8'))[1]
const ESTADO = 'k3Jx9QmV2pL8aZr5TnW1cYd7Bf4Hg6Ks0Ue_Mi-oPqR'

// `me`: the email tucano.sh's cookie is signed in as, if any.
async function open(params, me) {
  const els = new Map()
  const el = (id) => {
    if (!els.has(id)) els.set(id, { id, hidden: true, textContent: '', value: '', on: {}, addEventListener(type, f) { this.on[type] = f }, focus() {}, querySelector: () => el(id + ':button'), requestSubmit() {} })
    return els.get(id)
  }
  const went = []
  const calls = []
  const fetch = async (path, init) => {
    calls.push({ path, body: init?.body ? JSON.parse(init.body) : undefined })
    const answer = (status, out) => ({ ok: status === 200, status, json: async () => out })
    if (path === '/api/conta/eu') return me ? answer(200, { account: { email: me } }) : answer(401, {})
    if (path === '/api/conta/bilhete') return answer(200, { ticket: 'TICKET' })
    return answer(200, { ok: true })
  }
  const browser = { document: { documentElement: { lang: 'pt-BR' }, getElementById: el, title: '' }, location: { search: '?' + new URLSearchParams(params), replace: (href) => went.push(href) }, fetch, URL, URLSearchParams, setInterval: () => 0, clearInterval: () => {} }
  new Function(...Object.keys(browser), script)(...Object.values(browser))
  await new Promise((done) => setTimeout(done, 5))
  const shown = ['stepEmail', 'stepCode', 'stepConfirm', 'stepWait', 'stepBroken'].filter((s) => els.get(s)?.hidden === false)
  return { shown, went, calls, el, settle: () => new Promise((done) => setTimeout(done, 5)) }
}
const from = (origin, more = {}) => ({ para: origin, volta: origin + '/conta/volta', estado: ESTADO, ...more })

test('signed in already: straight back to a Tucano we host, with the ticket for that sign-in', async () => {
  const page = await open(from('https://kobi.pro.tucano.sh'), 'ana@exemplo.com')
  assert.deepEqual(page.went, [`https://kobi.pro.tucano.sh/conta/volta?bilhete=TICKET&estado=${ESTADO}`])
  assert.deepEqual(page.calls.find((c) => c.path === '/api/conta/bilhete').body, { aud: 'https://kobi.pro.tucano.sh', estado: ESTADO })
})

test('any other address asks first: opening a link hands nobody the email', async () => {
  for (const origin of ['https://evil.example', 'https://pro.tucano.sh.evil.example', 'http://kobi.pro.tucano.sh', 'https://a.b.pro.tucano.sh', 'http://127.0.0.1:7337']) {
    const page = await open(from(origin), 'ana@exemplo.com')
    assert.deepEqual(page.shown, ['stepConfirm'], origin)
    assert.deepEqual(page.went, [], origin)
    assert.equal(page.calls.some((c) => c.path === '/api/conta/bilhete'), false, origin)
    assert.equal(page.el('confirmWho').textContent, 'ana@exemplo.com')
    assert.equal(page.el('confirmHost').textContent, new URL(origin).host)
  }
  // A Tucano we host asks too when the server says so (confirming the email of someone already in).
  const tie = await open(from('https://kobi.pro.tucano.sh', { confirmar: '1' }), 'ana@exemplo.com')
  assert.deepEqual(tie.shown, ['stepConfirm'])
  assert.deepEqual(tie.went, [])
  // Saying yes goes back; "use another email" signs out and asks for one.
  const yes = await open(from('https://tucano.example.org'), 'ana@exemplo.com')
  yes.el('stepConfirm').on.submit({ preventDefault() {} })
  await yes.settle()
  assert.deepEqual(yes.went, [`https://tucano.example.org/conta/volta?bilhete=TICKET&estado=${ESTADO}`])
  const other = await open(from('https://tucano.example.org'), 'ana@exemplo.com')
  await other.el('confirmOther').on.click()
  assert.equal(other.calls.at(-1).path, '/api/conta/sair')
  assert.deepEqual(other.went, [])
})

test('not signed in: the email step, and nothing asked for', async () => {
  const page = await open(from('https://kobi.pro.tucano.sh'))
  assert.deepEqual(page.shown, ['stepEmail'])
  assert.deepEqual(page.went, [])
})

test('the way back is the server’s return page and nowhere else', async () => {
  const k = 'https://kobi.pro.tucano.sh'
  for (const volta of ['https://evil.example/conta/volta', k + '/', k + '/any/page?x=1', k + '/conta/volta?x=1', k + '/conta/volta#x', k + '/conta/volta/', 'javascript:alert(1)', '']) {
    const page = await open({ para: k, volta, estado: ESTADO }, 'ana@exemplo.com')
    assert.deepEqual(page.shown, ['stepBroken'], volta)
    assert.deepEqual(page.went, [], volta)
    assert.equal(page.calls.length, 0, volta)
  }
})
