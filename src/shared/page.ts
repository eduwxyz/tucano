// What an agent's browser runs inside a page (spec §24), the same in Chrome and in
// Electron's Chromium: the numbered elements, where to click one, the text.
import { L } from './lang'

// A saved password typed by browser_login is kept in our isolated world (the page can't read it
// there) only so it never comes back out: a field holding it is shown as dots, even after the page's
// "show password" turned it to text or swapped the field for a new one, and the page's text masks it.
const SECRETS = `const secrets = window.__adSecrets || []
  const secretIn = (v) => !!v && secrets.some((s) => v.includes(s))
  const hideSecrets = () => { if (!secrets.length) return; const walk = (root) => { for (const f of root.querySelectorAll('input')) { if (f.type !== 'password' && secretIn(f.value)) f.type = 'password' } for (const e of root.querySelectorAll('*')) if (e.shadowRoot) walk(e.shadowRoot) }; walk(document) }`

// Before a picture of the screen: a saved password shown as text goes back to dots.
export const HIDE_SECRETS = `(() => { ${SECRETS}
  hideSecrets()
  return true
})()`

// What a page is clicked on, for SNAPSHOT, POINT and AT. CONTROLS are the ones that say so: a link, a button, a
// field, an ARIA role. Many systems draw theirs as a plain box their own script listens to, which nothing in the
// page tells except the hand the cursor turns into (Gestão Click's store picker, 2026-12-30): `begins` is where one starts.
const FINDS = `const CONTROLS = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=link],[role=tab],[role=checkbox],[role=radio],[role=menuitem],[role=menuitemcheckbox],[role=menuitemradio],[role=treeitem],[role=option],[role=combobox],[role=switch],[role=textbox],[role=searchbox],[role=slider],[contenteditable=""],[contenteditable=true],[aria-haspopup]:not([aria-haspopup=false]),[data-toggle=dropdown],[data-toggle=modal],[data-toggle=collapse],[data-toggle=tab],[data-bs-toggle=dropdown],[data-bs-toggle=modal],[data-bs-toggle=collapse],[data-bs-toggle=tab]'
  const SEL = CONTROLS + ',[onclick]'
  const clean = (s) => (s || '').replace(/\\s+/g, ' ').trim()
  const up = (el) => el.parentElement || (el.getRootNode && el.getRootNode().host) || null
  const hand = (el) => getComputedStyle(el).cursor === 'pointer'
  const drawn = (el) => { const r = el.getBoundingClientRect(); return r.width >= 3 && r.height >= 3 && (!el.checkVisibility || el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) }
  const inControl = (el) => { for (let n = el; n; n = up(n)) if (n.matches(CONTROLS)) return n; return null }
  // The name of something drawn with no words: a title, an image's or an icon's.
  const named = (el) => { const t = el.querySelector && el.querySelector(':scope > title, svg > title, img[alt], [aria-label], [title]'); return clean(el.getAttribute('aria-label')) || clean(el.getAttribute('title')) || clean(el.getAttribute('alt')) || (t ? clean(t.getAttribute('aria-label')) || clean(t.getAttribute('title')) || clean(t.getAttribute('alt')) || clean(t.textContent) : '') }
  // A page that puts the hand on all of itself (a common trick for taps on a phone) says nothing with it.
  const everywhere = !document.body || hand(document.body) || hand(document.documentElement)
  const begins = (el) => {
    if (everywhere || (el.namespaceURI !== 'http://www.w3.org/1999/xhtml' && el.localName !== 'svg') || !hand(el)) return false
    const parent = up(el)
    if (!parent || hand(parent) || inControl(el)) return false
    return !(el.localName === 'label' && el.control && drawn(el.control)) // the field itself is on the list
  }
  // The hand on a whole list is one thing to click per item, not one in all.
  const units = (el) => {
    const kids = [...el.children].filter((k) => clean(k.innerText) && drawn(k))
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim())
    const alike = kids.length > 1 && !own && el.localName !== 'tr' && kids.every((k) => k.localName === kids[0].localName && (k.localName === 'li' || k.classList[0] === kids[0].classList[0]) && hand(k))
    return alike ? kids.flatMap(units) : [el]
  }
  const stands = (el) => {
    if (el.matches(SEL) || !drawn(el)) return false
    const words = clean(el.innerText)
    if (words.length > 600) return false // a part of the page, not something to click
    const r = el.getBoundingClientRect()
    if (!words && r.width > innerWidth / 2 && r.height > innerHeight / 2) return false // the shade behind a window
    return !words || ![...el.querySelectorAll(CONTROLS)].some((c) => drawn(c) && (clean(c.innerText) || clean(c.value)) === words) // only the wrapping of a button
  }
  // What is drawn at a point, inside shadow roots too.
  const hitAt = (x, y) => { let el = document.elementFromPoint(x, y); while (el && el.shadowRoot) { const n = el.shadowRoot.elementFromPoint(x, y); if (!n || n === el) break; el = n } return el }`

// What can be clicked or filled, numbered, inside shadow roots too.
export const SNAPSHOT = `(() => { ${SECRETS}
  hideSecrets()
  ${FINDS}
  const found = [], loose = new Set()
  const walk = (root) => { for (const el of root.querySelectorAll('*')) { if (el.matches(SEL)) found.push(el); else if (loose.size < 400 && begins(el)) for (const u of units(el)) if (!loose.has(u) && stands(u)) { loose.add(u); found.push(u) } if (el.shadowRoot) walk(el.shadowRoot) } }
  walk(document)
  const W = innerWidth, H = innerHeight, refs = [], out = []
  // "Tudo Tudo": a visible label and a hidden copy for screen readers.
  const once = (s) => { const w = s.split(' '); const h = w.length / 2; return w.length % 2 === 0 && w.slice(0, h).join(' ') === w.slice(h).join(' ') ? w.slice(0, h).join(' ') : s }
  const ROLES = { button: 'botão', tab: 'aba', menuitem: 'item de menu', menuitemcheckbox: 'item de menu', menuitemradio: 'item de menu', option: 'opção', combobox: 'campo', textbox: 'campo', searchbox: 'campo', switch: 'chave', slider: 'controle' }
  // The element that has the focus, inside shadow roots too.
  let active = document.activeElement
  while (active && active.shadowRoot && active.shadowRoot.activeElement) active = active.shadowRoot.activeElement
  // What a field's form sends with: its submit button's label (Enter in the field presses it).
  const sender = (f) => {
    const form = f.form || (f.closest && f.closest('form'))
    if (!form) return undefined
    const b = form.querySelector('button:not([type]),button[type=submit],input[type=submit],input[type=image]')
    if (!b) return ''
    return clean(b.getAttribute('aria-label')) || clean(b.innerText) || clean(b.value) || clean(b.getAttribute('title')) || clean(b.getAttribute('alt'))
  }
  const byIds = (ids) => clean((ids || '').split(/\\s+/).map((id) => { const n = id && (el.getRootNode().getElementById ? el.getRootNode() : document).getElementById(id); return n ? n.innerText || n.textContent : '' }).join(' '))
  let el
  for (el of found) {
    const r = el.getBoundingClientRect()
    if (r.width < 3 || r.height < 3) continue
    if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    const tag = el.tagName.toLowerCase(), type = (el.getAttribute('type') || '').toLowerCase()
    const field = tag === 'textarea' || (tag === 'input' && !['checkbox', 'radio', 'submit', 'button', 'reset', 'image', 'file'].includes(type)) || el.isContentEditable
    const aria = el.getAttribute('role')
    const role = (aria && (ROLES[aria] || aria)) || (tag === 'a' ? 'link' : tag === 'select' ? 'lista' : field ? 'campo' : tag === 'input' && (type === 'checkbox' || type === 'radio') ? type : loose.has(el) ? 'item' : 'botão')
    let label = clean(el.getAttribute('aria-label')) || byIds(el.getAttribute('aria-labelledby')) || clean(el.getAttribute('title'))
    if (!label && field) label = clean(el.labels && el.labels[0] && el.labels[0].innerText) || clean(el.getAttribute('placeholder')) || clean(el.getAttribute('name'))
    if (!label && !field) label = clean(el.innerText) || clean(el.getAttribute('alt')) || clean(el.querySelector && el.querySelector('img[alt]') && el.querySelector('img[alt]').alt) || clean(el.value) || (loose.has(el) ? named(el) : '')
    if (secretIn(label)) label = '••••'
    let value
    if (tag === 'select') value = clean(el.selectedOptions[0] && el.selectedOptions[0].text)
    else if (field && !el.isContentEditable) value = type === 'password' || secretIn(el.value) ? (el.value ? '••••' : '') : clean(el.value).slice(0, 80)
    else if (el.isContentEditable) value = clean(el.innerText).slice(0, 80)
    const c = el.checked !== undefined && (type === 'checkbox' || type === 'radio') ? el.checked : el.getAttribute('aria-checked') === 'true' || el.getAttribute('aria-selected') === 'true' ? true : undefined
    // One that only looks like a button: all its words, when the label is cut, so a risky one past the cut counts.
    const says = loose.has(el) && !secretIn(clean(el.innerText)) && clean(el.innerText).length > 100 ? clean(el.innerText) : undefined
    refs.push(new WeakRef(el))
    const submits = field && tag === 'input' ? sender(el) : undefined
    out.push({ ref: refs.length, role, label: once(label).slice(0, 100), value: value || undefined, checked: c, disabled: el.disabled === true || el.getAttribute('aria-disabled') === 'true' || undefined, inView: r.bottom > 0 && r.right > 0 && r.top < H && r.left < W, focused: el === active || undefined, multiline: (field && (tag === 'textarea' || el.isContentEditable)) || undefined, submits: submits === undefined ? undefined : submits.slice(0, 100), loose: loose.has(el) || undefined, says })
  }
  window.__adRefs = refs
  // What the page is when it isn't the page (shared/wall.ts): the start of its visible words, how
  // much of it there is, and the marks a bot check leaves. It stops at the cap, so a long page
  // costs about as much as a short one, and a wall's own words are all inside the sample.
  const CAP = 1200, SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG'])
  let sample = '', more = false
  const walkText = (node) => {
    if (node.shadowRoot) walkText(node.shadowRoot) // what it draws itself; the slotted children come next
    for (const c of node.childNodes) {
      if (sample.length >= CAP) { more = true; return }
      if (c.nodeType === 3) { const t = c.data.replace(/\\s+/g, ' ').trim(); if (t) { sample += t + ' '; if (sample.length >= CAP) more = true } }
      else if (c.nodeType === 1 && !SKIP.has(c.tagName.toUpperCase())) { if (c.checkVisibility && !c.checkVisibility()) continue; walkText(c) }
    }
  }
  if (document.body) walkText(document.body)
  let words = sample.replace(/\\s+/g, ' ').trim().slice(0, CAP).toLowerCase()
  for (const s of secrets) if (s.length >= 4) words = words.split(s.toLowerCase()).join('••••')
  const count = (role) => out.filter((e) => e.role === role).length
  const marks = []
  for (const m of ['challenge-form', 'challenge-stage', 'cf-turnstile', 'g-recaptcha', 'h-captcha', 'px-captcha', 'datadome']) if (document.querySelector('#' + m + ', .' + m)) marks.push(m)
  // Cloudflare's own page of the check, in whatever language it came: the script that runs it.
  if (document.querySelector('script[src*="/cdn-cgi/challenge-platform/"][src*="/chl_page/"]')) marks.push('cloudflare-challenge')
  const signs = {
    chars: words.length,
    more,
    words,
    links: count('link'),
    fields: count('campo'),
    buttons: count('botão'),
    password: [...document.querySelectorAll('input[type=password]')].filter((i) => !i.checkVisibility || i.checkVisibility()).length,
    frames: [...document.querySelectorAll('iframe')].map((f) => (f.getAttribute('src') || '').toLowerCase()).filter(Boolean).slice(0, 8),
    marks,
    media: [...document.querySelectorAll('img,video,canvas,embed,object')].filter((e) => { const r = e.getBoundingClientRect(); return r.width >= 100 && r.height >= 100 }).length
  }
  return { url: location.href, title: document.title, w: W, h: H, scrollY: Math.round(scrollY), scrollH: document.documentElement.scrollHeight, elements: out, signs }
})()`

// Where to click an element of the last snapshot, brought into view first. One that only looks like a button may
// hold real ones (a card with a delete button in its middle): the point is on none of them.
export const POINT = (ref: number, focus: boolean): string => `(() => { ${FINDS}
  const el = window.__adRefs && window.__adRefs[${ref - 1}] && window.__adRefs[${ref - 1}].deref()
  if (!el || !el.isConnected) return null
  el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
  const r = el.getBoundingClientRect()
  if (${focus}) {
    el.focus()
    if (el.select) el.select()
    else if (el.isContentEditable) getSelection().selectAllChildren(el)
  }
  const at = (fx, fy) => ({ x: r.left + r.width * fx, y: r.top + r.height * fy, select: el.tagName === 'SELECT' })
  if (el.matches(SEL)) return at(0.5, 0.5)
  const inside = [...el.querySelectorAll(SEL)].filter(drawn)
  if (!inside.length) return at(0.5, 0.5)
  const steps = [0.5, 0.3, 0.7, 0.15, 0.85, 0.05, 0.95]
  for (const fy of steps) for (const fx of steps) {
    const p = at(fx, fy)
    let n = hitAt(p.x, p.y)
    while (n && n !== el && !n.matches(SEL)) n = up(n)
    if (n === el) return p
  }
  return null
})()`

// What a click at this point of the screen would land on, by the page's own words: a control's name, else those
// of what is drawn right there. `says` is everything that may tell what it does. No label: the page doesn't say (an
// icon with no name, a map, a frame), and mark is what to find there again.
export const AT = (x: number, y: number): string => `(() => { ${SECRETS}
  ${FINDS}
  const hit = hitAt(${x}, ${y})
  if (!hit) return null
  const r = hit.getBoundingClientRect()
  const mark = [hit.localName, r.x, r.y, r.width, r.height].map((v) => typeof v === 'number' ? Math.round(v) : v).join(' ')
  if (/^(iframe|frame|embed|object|html|body)$/.test(hit.localName)) return { label: '', says: '', mark }
  const text = (el) => { const t = clean(el.innerText); return t.length > 600 ? '' : t }
  const name = (el) => clean(el.getAttribute('aria-label')) || clean(el.getAttribute('title')) || clean(el.labels && el.labels[0] && el.labels[0].innerText) || clean(el.getAttribute('placeholder')) || text(el) || (['submit', 'button', 'reset'].includes(el.type) ? clean(el.value) : '') || named(el)
  const control = inControl(hit)
  let on = hit
  while (on.ownerSVGElement) on = on.ownerSVGElement
  const says = [name(on)]
  let label = control ? name(control) : name(on)
  if (control) says.push(name(control), text(control))
  // The box it is in, when all of it answers to the click.
  for (let n = on; n && n !== document.body; n = up(n)) if (n !== on && ((hand(n) && !everywhere) || n.matches('[onclick]'))) says.push(text(n))
  if (secretIn(label)) label = ''
  return { label: label.slice(0, 100), says: says.filter((s) => s && !secretIn(s)).join(' | '), mark }
})()`

// A <select> takes the option whose text matches, like a person picking it.
export const PICK = (ref: number, text: string): string => `(() => {
  const el = window.__adRefs[${ref - 1}].deref(), want = ${JSON.stringify(text.toLowerCase())}
  const opt = [...el.options].find((o) => o.text.trim().toLowerCase() === want) || [...el.options].find((o) => o.text.toLowerCase().includes(want))
  if (!opt) return [...el.options].map((o) => o.text.trim())
  el.value = opt.value
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
  return true
})()`

// A field of the last snapshot about to take a saved login, or why not: the page must be on the
// exact origin the login was saved for, and a password goes only into a password field. With focus,
// the field is focused and selected (what's there gets replaced) and a password is remembered as
// one, to be masked from then on (SECRETS above).
export const FILL = (ref: number, origin: string, password: boolean, focus: boolean, secret = ''): string => `(() => {
  if (location.origin !== ${JSON.stringify(origin)}) return 'origin'
  const el = window.__adRefs && window.__adRefs[${ref - 1}] && window.__adRefs[${ref - 1}].deref()
  if (!el || !el.isConnected) return 'gone'
  const type = (el.getAttribute('type') || 'text').toLowerCase()
  if (el.tagName !== 'INPUT' || el.disabled || el.readOnly) return 'field'
  if (${password} ? type !== 'password' : !['text', 'email', 'tel', 'number', 'search', 'url'].includes(type)) return ${password} ? 'password' : 'field'
  el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
  const r = el.getBoundingClientRect()
  if (${focus}) {
    ${secret ? `window.__adSecrets = (window.__adSecrets || []).filter((s) => s !== ${JSON.stringify(secret)}).concat(${JSON.stringify(secret)})` : ''}
    el.focus()
    el.select()
  }
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
})()`

// Why FILL said no, for the agent: never the text it was going to type.
export const fillRefused = (why: string): string =>
  ({
    origin: L('shared.page.pageChangedAddressTheSaved'),
    gone: L('shared.page.thatFieldIsNoLongerOnThe'),
    password: L('shared.page.thatIsNotAPasswordFieldThe'),
    field: L('shared.page.thatIsNotAUsernameOrEmail')
  })[why] ?? L('shared.page.savedLoginWasNotTyped')

// The text a person reads on the page, shadow roots included, line by block.
export const TEXT = `(() => { ${SECRETS}
  const out = [], SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'svg', 'SVG'])
  const walk = (node) => {
    for (const c of (node.shadowRoot || node).childNodes) {
      if (c.nodeType === 3) { const t = c.data.replace(/\\s+/g, ' ').trim(); if (t) out.push(t + ' ') }
      else if (c.nodeType === 1 && !SKIP.has(c.tagName)) {
        if (c.checkVisibility && !c.checkVisibility()) continue
        const d = getComputedStyle(c).display
        const block = d !== 'inline' && d !== 'contents' && d !== 'inline-block'
        if (block) out.push('\\n')
        walk(c)
        if (block) out.push('\\n')
      }
    }
  }
  walk(document.body)
  let text = out.join('').replace(/ +\\n/g, '\\n').replace(/\\n{3,}/g, '\\n\\n').trim()
  for (const s of secrets) if (s.length >= 4) text = text.split(s).join('••••')
  return text
})()`
