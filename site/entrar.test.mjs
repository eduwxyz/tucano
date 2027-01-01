// The sign-in page's own script (entrar.html), run against a small stand-in for the browser: where it
// goes back to, when it asks first, and what it refuses.
//   node --test site/
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const script = /<script>\n([\s\S]*?)<\/script>/.exec(readFileSync(new URL('./entrar.html', import.meta.url), 'utf8'))[1]
const ESTADO = 'k3Jx9QmV2pL8aZr5TnW1cYd7Bf4Hg6Ks0Ue_Mi-oPqR'

// `me`: the email tucano.sh's cookie is signed in as, if any.
// `lists`: what /api/conta/tucanos answers.
async function open(params, me, lists) {
  const els = new Map()
  const node = (id) => ({ id, hidden: true, textContent: '', value: '', on: {}, kids: [], style: {}, setAttribute() {}, append(...k) { this.kids.push(...k) }, replaceChildren(...k) { this.kids = k }, addEventListener(type, f) { this.on[type] = f }, focus() {}, querySelector: () => el(id + ':button'), requestSubmit() {} })
  const el = (id) => {
    if (!els.has(id)) els.set(id, node(id))
    return els.get(id)
  }
  const went = []
  const calls = []
  const fetch = async (path, init) => {
    calls.push({ path, body: init?.body ? JSON.parse(init.body) : undefined })
    const answer = (status, out) => ({ ok: status === 200, status, json: async () => out })
    if (path === '/api/conta/eu') return me ? answer(200, { account: { email: me } }) : answer(401, {})
    if (path === '/api/conta/tucanos') return lists ? answer(200, { account: { email: me || 'ana@exemplo.com' }, ...lists }) : answer(500, {})
    if (path === '/api/conta/bilhete') return answer(200, { ticket: 'TICKET' })
    return answer(200, { ok: true })
  }
  const browser = { document: { documentElement: { lang: 'pt-BR' }, getElementById: el, createElement: () => node(), title: '' }, location: { search: '?' + new URLSearchParams(params), replace: (href) => went.push(href) }, fetch, URL, URLSearchParams, setInterval: () => 0, clearInterval: () => {} }
  new Function(...Object.keys(browser), script)(...Object.values(browser))
  await new Promise((done) => setTimeout(done, 5))
  const shown = ['stepEmail', 'stepCode', 'stepConfirm', 'stepWait', 'stepMine', 'stepBroken'].filter((s) => els.get(s)?.hidden === false)
  const steps = () => ['stepEmail', 'stepCode', 'stepWait', 'stepMine', 'stepBroken'].filter((s) => els.get(s)?.hidden === false)
  return { shown, steps, went, calls, el, settle: () => new Promise((done) => setTimeout(done, 5)) }
}
const from = (origin, more = {}) => ({ para: origin, volta: origin + '/conta/volta', estado: ESTADO, ...more })

test('signed in already: straight back to a Tucano we host, with the ticket for that sign-in', async () => {
  const page = await open(from('https://kobi.pro.tucano.sh'), 'ana@exemplo.com')
  assert.deepEqual(page.went, [`https://kobi.pro.tucano.sh/conta/volta?bilhete=TICKET&estado=${ESTADO}`])
  assert.deepEqual(page.calls.find((c) => c.path === '/api/conta/bilhete').body, { aud: 'https://kobi.pro.tucano.sh', estado: ESTADO })
})

test('any other address asks first: opening a link hands nobody the email', async () => {
  for (const origin of ['https://evil.example', 'https://pro.tucano.sh.evil.example', 'http://kobi.pro.tucano.sh', 'https://a.b.pro.tucano.sh', 'https://3000-kobi.pro.tucano.sh', 'http://127.0.0.1:7337']) {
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

// The rows as text: [name, what it says, where it goes].
const rowsOf = (page) => page.el('mineList').kids.map((li) => { const [, words] = li.kids[0].kids; return [words.kids[0].textContent, words.kids[1].textContent, li.kids[0].href] })
const ACME = { origin: 'https://acme.pro.tucano.sh', name: 'Acme', role: 'owner', people: 8, up: true }
const NORTE = { origin: 'https://norte.pro.tucano.sh', name: 'Estúdio Norte', role: 'member', people: 3, up: false }

test('opened by itself and signed in: every Tucano this email is in, each a link to its own address', async () => {
  const page = await open({}, 'ana@exemplo.com', { tucanos: [ACME, { ...NORTE, people: 1, role: 'admin' }, { origin: 'https://nova.pro.tucano.sh', name: 'nova', role: null, people: null, up: false }], computers: [{ name: 'Mac da Ana', platform: 'mac' }] })
  assert.deepEqual(page.shown, ['stepMine'])
  assert.equal(page.el('mineWho').textContent, 'ana@exemplo.com')
  assert.deepEqual(rowsOf(page), [
    ['Acme', 'Dono · 8 pessoas', 'https://acme.pro.tucano.sh/'],
    ['Estúdio Norte', 'Admin · só você · sem resposta agora', 'https://norte.pro.tucano.sh/'],
    ['nova', 'sem resposta agora', 'https://nova.pro.tucano.sh/'],
    ['Mac da Ana', 'Num computador: abra pelo app, nele', undefined],
  ])
  assert.equal(page.el('mineNone').hidden, true)
  // Coming back to the list never jumps out of it, even with one: that is where someone changes the email.
  assert.deepEqual((await open({}, 'ana@exemplo.com', { tucanos: [ACME], computers: [] })).went, [])
})

test('opened by itself and not signed in: the email, the code, then the list, or straight into the only one', async () => {
  const typed = async (lists) => {
    const page = await open({}, undefined, lists)
    assert.deepEqual(page.shown, ['stepEmail'])
    page.el('email').value = 'ana@exemplo.com'
    page.el('code').value = '123456'
    await page.el('stepCode').on.submit({ preventDefault() {} })
    await page.settle()
    return page
  }
  assert.deepEqual((await typed({ tucanos: [ACME], computers: [] })).went, ['https://acme.pro.tucano.sh/'])
  const two = await typed({ tucanos: [ACME, NORTE], computers: [] })
  assert.deepEqual([two.went, two.steps()], [[], ['stepMine']])
  // One that isn't answering doesn't open by itself: it shows, and says so.
  assert.deepEqual((await typed({ tucanos: [NORTE], computers: [] })).went, [])
  const none = await typed({ tucanos: [], computers: [] })
  assert.equal(none.el('mineNone').hidden, false)
  // tucano.sh failing isn't "you are in none".
  const broken = await typed()
  assert.equal(broken.el('mineNone').hidden, true)
  assert.match(broken.el('mineErr').textContent, /Algo deu errado/)
})
