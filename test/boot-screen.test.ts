import { describe, expect, it } from 'vitest'
import { bootScreen } from '../src/shared/boot-screen'

describe('the opening screen', () => {
  it('has the Tuca at work, what is happening, a bar, and the slow-connection word (hidden until it is slow)', () => {
    const html = bootScreen({ title: 'Carregando seu Tucano', slow: 'Está demorando mais que o normal.' })
    expect(html).toContain('class="boot-wait"')
    expect(html).toContain('role="status"')
    expect(html).toContain('avatar--tuca is-busy') // his beak goes, as when he works
    expect(html).toContain('<p class="boot-wait__title">Carregando seu Tucano</p>')
    expect(html).toContain('class="boot-wait__bar"')
    expect(html).toContain('<p class="boot-wait__slow">Está demorando mais que o normal.</p>')
    expect(bootScreen({ title: 't', slow: 's', isSlow: true })).toContain('class="boot-wait is-slow"')
    expect(bootScreen({ title: 't', slow: 's', fade: false })).toContain('class="boot-wait boot-wait--now"')
  })

  it('escapes its texts', () => {
    const html = bootScreen({ title: '<b>"x" & y</b>', slow: '<script>' })
    expect(html).toContain('&lt;b&gt;&quot;x&quot; &amp; y&lt;/b&gt;')
    expect(html).not.toContain('<script>')
  })
})
