import { describe, expect, test } from 'vitest'
import type { Http } from '../Http'
import { Navigation } from '../Navigation'
import { Pairing } from '../Pairing'

const token = 'Zx9-abc_DEF0123456789xyzQ'

/** Pairing with a Tucano on a server. */
describe('PairingTests', () => {
  test('reads the link tucano-ctl prints, down to the origin', () => {
    const p = Pairing.parse(`tucano://connect?url=https%3A%2F%2Fana.pro.tucano.sh&token=${token}`)
    expect(p).toEqual(new Pairing({ origin: 'https://ana.pro.tucano.sh', token }))
    expect(p?.name).toBe('ana.pro.tucano.sh')
    const withPath = Pairing.parse(`tucano://connect?url=https%3A%2F%2FAna.Pro.Tucano.sh%3A443%2Fsome%2Fpath%3Fx%3D1&token=${token}`)
    expect(withPath?.origin).toBe('https://ana.pro.tucano.sh')
    expect(Pairing.parse(`tucano://connect?url=http%3A%2F%2F127.0.0.1%3A7400&token=${token}`)?.origin).toBe('http://127.0.0.1:7400')
  })

  test('reads the link that signs a browser in, too', () => {
    expect(Pairing.parse(`https://ana.pro.tucano.sh/?token=${token}`)?.origin).toBe('https://ana.pro.tucano.sh')
    expect(Pairing.parse(`  https://ana.pro.tucano.sh?token=${token}\n`)?.token).toBe(token)
  })

  test("reads a one-time code, from the app's link and the browser's, and never both at once", () => {
    const code = 'Qm8x_one-time-code-01'
    expect(Pairing.parse(`tucano://connect?url=https%3A%2F%2Fana.pro.tucano.sh&code=${code}`)).toEqual(new Pairing({ origin: 'https://ana.pro.tucano.sh', code }))
    expect(Pairing.parse(`https://ana.pro.tucano.sh/?code=${code}`)?.code).toBe(code)
    expect(Pairing.parse(`tucano://connect?url=https%3A%2F%2Fana.pro.tucano.sh&code=${code}&token=${token}`)).toBeNull()
    expect(Pairing.parse('tucano://connect?url=https%3A%2F%2Fana.pro.tucano.sh&code=short')).toBeNull()
  })

  test("a computer at home - its certificate's fingerprint comes with the code, and only of the right shape", () => {
    const fp = 'A'.repeat(43)
    const p = Pairing.parse(`tucano://connect?url=https%3A%2F%2Fmy-mac.local%3A7412&code=Qm8x_one-time-code-01&fp=${fp}`)
    expect(p?.pin === fp && p.origin === 'https://my-mac.local:7412').toBe(true)
    expect(Pairing.parse('tucano://connect?url=https%3A%2F%2F192.168.0.12%3A7412&code=Qm8x_one-time-code-01&fp=short')).toBeNull()
  })

  test('refuses what a page or a QR code could send to take the app somewhere else', () => {
    for (const link of [
      `tucano://connect?url=http%3A%2F%2Fana.pro.tucano.sh&token=${token}`, // plain http on the internet
      `tucano://connect?url=file%3A%2F%2F%2Fetc%2Fpasswd&token=${token}`,
      `tucano://connect?url=javascript%3Aalert(1)&token=${token}`,
      `tucano://connect?url=https%3A%2F%2Fuser%3Apw%40ana.pro.tucano.sh&token=${token}`,
      `tucano://artifact/x?url=https%3A%2F%2Fana.pro.tucano.sh&token=${token}`,
      `http://ana.pro.tucano.sh/?token=${token}`,
      `https://ana.pro.tucano.sh/somewhere?token=${token}`,
      'tucano://connect?url=https%3A%2F%2Fana.pro.tucano.sh&token=short',
      'tucano://connect?url=https%3A%2F%2Fana.pro.tucano.sh&token=has%20spaces%3Ctags%3E',
      'tucano://connect?url=https%3A%2F%2Fana.pro.tucano.sh',
      'not a link',
    ]) {
      expect(Pairing.parse(link), link).toBeNull()
    }
  })
})

/** A pasted link, with whatever came around it. */
describe('PastedLinkTests', () => {
  const code = 'Qm8x_one-time-code-01'
  const expected = new Pairing({ origin: 'https://ana.pro.tucano.sh', code })

  test("finds the link in a whole message, in brackets, or with the sentence's punctuation after it", () => {
    for (const text of [
      'Seu link: https://ana.pro.tucano.sh/?code=Qm8x_one-time-code-01',
      'Oi! Conecta por aqui https://ana.pro.tucano.sh/?code=Qm8x_one-time-code-01. Vale por 10 minutos.',
      '<https://ana.pro.tucano.sh/?code=Qm8x_one-time-code-01>',
      '(https://ana.pro.tucano.sh/?code=Qm8x_one-time-code-01)',
      '“https://ana.pro.tucano.sh/?code=Qm8x_one-time-code-01”',
      'o link é https://ana.pro.tucano.sh/?code=Qm8x_one-time-code-01, abre no iPhone',
      'Abra tucano://connect?url=https%3A%2F%2Fana.pro.tucano.sh&code=Qm8x_one-time-code-01!',
      'Site: https://tucano.sh\nConectar: https://ana.pro.tucano.sh/?code=Qm8x_one-time-code-01',
    ]) {
      expect(Pairing.parse(text), text).toEqual(expected)
    }
  })

  test('a code that ends in - or _ keeps it', () => {
    expect(Pairing.parse('Link: https://ana.pro.tucano.sh/?code=Qm8x_one-time-code-_.')?.code).toBe('Qm8x_one-time-code-_')
  })

  test("still refuses a message whose links aren't pairings", () => {
    for (const text of [
      'Conheça o Tucano em https://tucano.sh.',
      'Link: http://ana.pro.tucano.sh/?code=Qm8x_one-time-code-01',
      'Link: https://ana.pro.tucano.sh/somewhere?code=Qm8x_one-time-code-01',
      'Link: https://ana.pro.tucano.sh/?code=short',
    ]) {
      expect(Pairing.parse(text), text).toBeNull()
    }
  })
})

/** Answers every request with the status the test set, for the calls that trade a code. */
class Stub {
  constructor(
    public status = 200,
    public body = '',
  ) {}

  readonly http: Http = {
    request: async () => ({ status: this.status, text: this.body, bytes: new TextEncoder().encode(this.body) }),
    stream: async () => {
      throw new Error('no stream')
    },
  }
}

/** Trading a one-time code. */
describe('RedeemTests', () => {
  const origin = 'https://ana.pro.tucano.sh'
  const stub = new Stub()

  const redeem = async (status: number, body = ''): Promise<{ value?: string; error?: unknown }> => {
    stub.status = status
    stub.body = body
    try {
      return { value: await Pairing.redeem(origin, 'Qm8x_one-time-code-01', 'Android', { http: stub.http }) }
    } catch (error) {
      return { error }
    }
  }

  test('a key comes back, a used code is refused, too many tries say so, not check the internet', async () => {
    expect(await redeem(200, '{"key":"p_abcdefghijklmnopqrstuvwxyz"}')).toEqual({ value: 'p_abcdefghijklmnopqrstuvwxyz' })
    expect((await redeem(410, '{"error":"used"}')).error).toEqual(new Pairing.RedeemError.Refused())
    expect((await redeem(410, '{"error":"used"}')).error).toBeInstanceOf(Pairing.RedeemError.Refused)
    if (!((await redeem(429)).error instanceof Pairing.RedeemError.Said)) expect.fail('429 should be said')
    expect((await redeem(500)).error).toBeInstanceOf(Pairing.RedeemError.Unreachable)
  })
})

/** Where a server's page may go. */
describe('NavigationTests', () => {
  const server = 'https://ana.pro.tucano.sh'

  test('its own pages and its previews stay, the web and mail leave, the rest goes nowhere', () => {
    expect(Navigation.decide('https://ana.pro.tucano.sh/#/agent/1', server)).toBe(Navigation.Stay)
    expect(Navigation.decide('https://5173-ana.pro.tucano.sh/app', server)).toBe(Navigation.Stay)
    expect(Navigation.decide('https://example.com/x', server)).toBe(Navigation.Outside)
    expect(Navigation.decide('mailto:a@b.com', server)).toBe(Navigation.Outside)
    expect(Navigation.decide('https://bruno.pro.tucano.sh/', server)).toBe(Navigation.Outside) // another person's: not inside this app
    expect(Navigation.decide('file:///etc/hosts', server)).toBe(Navigation.Refuse)
    expect(Navigation.decide('tucano://artifact/x', server)).toBe(Navigation.Refuse)
    expect(Navigation.decide('javascript:alert(1)', server)).toBe(Navigation.Refuse)
  })

  test('has no previews beside a domain anyone may register the like of', () => {
    for (const host of ['ana.com', 'ana.com.br', 'ana.co.uk']) expect(Navigation.isPreview(`https://5173-${host}/`, `https://${host}`), host).toBe(false)
    expect(Navigation.isPreview('https://5173-tucano.ana.com.br/', 'https://tucano.ana.com.br')).toBe(true)
    expect(Navigation.sameOrigin('https://5173-ana.pro.tucano.sh/x.pdf', server)).toBe(false) // stays in the app, but gets no sign-in
  })
  test('knows its previews from look-alikes', () => {
    expect(Navigation.isPreview('https://5173-ana.pro.tucano.sh/', server)).toBe(true)
    expect(Navigation.isPreview('https://5173-bruno.pro.tucano.sh/', server)).toBe(false)
    expect(Navigation.isPreview('http://5173-ana.pro.tucano.sh/', server)).toBe(false)
    expect(Navigation.isPreview('https://evil-ana.pro.tucano.sh/', server)).toBe(false)
    expect(Navigation.isPreview('https://123456-ana.pro.tucano.sh/', server)).toBe(false)
    expect(Navigation.isPreview('https://5173-anaxpro.tucano.sh/', server)).toBe(false)
  })
})
