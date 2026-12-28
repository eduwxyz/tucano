// A connector's view running: the service's page in a sandbox with no origin, and the bridge it talks through
// (MCP Apps, @modelcontextprotocol/ext-apps). It gets the call's data and nothing else of Tucano. A tool that
// writes and a link are shown first in Tucano's own dialog, outside the page, as a mini-app's are (MiniApp.tsx);
// a message goes to the composer, for the person to read and send. `alone`: it fills a page of its own, on a phone,
// where there is no composer, so it can't send one.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AppBridge, PostMessageTransport, type McpUiHostContext } from '@modelcontextprotocol/ext-apps/app-bridge'
import { viewUrl } from '../../../shared/connector-views'
import { L, locale } from '../../../shared/lang'
import type { ConnectorViewShown } from '../../../shared/rpc'
import { connectorViewCall, openExternal, windowless } from '../store'
import { useDark } from './Intro'
import { askFromApp, Confirm, OpenLink, type Ask } from './MiniApp'

const HEIGHT = { start: 320, min: 80, max: 600 }
const MESSAGE_MAX = 4000 // characters a page may put in the composer
const REFUSALS_MAX = 3 // after so many noes the page can't ask any more, or a loop of dialogs would never close

type Result = Parameters<AppBridge['sendToolResult']>[0]
const failed = (text: string): Result => ({ content: [{ type: 'text', text }], isError: true })

const context = (theme: 'light' | 'dark', alone: boolean): McpUiHostContext => ({
  theme,
  locale: locale(),
  ...(alone
    ? { platform: 'mobile', displayMode: 'fullscreen', availableDisplayModes: ['fullscreen'], containerDimensions: { width: window.innerWidth, height: window.innerHeight } }
    : { platform: windowless() ? 'web' : 'desktop', displayMode: 'inline', availableDisplayModes: ['inline'], containerDimensions: { maxHeight: HEIGHT.max } })
})

let asked = 0

export function ConnectorViewFrame({ view, alone = false }: { view: Extract<ConnectorViewShown, { state: 'on' }>; alone?: boolean }): ReactNode {
  const frame = useRef<HTMLIFrameElement>(null)
  const dark = useDark()
  const theme = dark ? ('dark' as const) : ('light' as const)
  const bridge = useRef<AppBridge | null>(null)
  const now = useRef({ view, theme })
  now.current = { view, theme }
  const [height, setHeight] = useState(HEIGHT.start)
  const [asks, setAsks] = useState<Ask[]>([])
  const [link, setLink] = useState<{ url: string; answer: (yes: boolean) => void } | null>(null)
  const refused = useRef(0)

  useEffect(() => {
    const win = frame.current?.contentWindow
    if (!win) return
    let gone = false
    const waiting = new Set<(yes: boolean) => void>()
    // The person's yes or no, once. A page that is gone gets a no.
    const ask = (show: (answer: (yes: boolean) => void) => void): Promise<boolean> =>
      new Promise((resolve) => {
        const answer = (yes: boolean): void => {
          if (!waiting.delete(answer)) return
          if (!yes) refused.current++
          resolve(yes)
        }
        waiting.add(answer)
        show(answer)
      })
    const b = new AppBridge(null, { name: 'Tucano', version: '1' }, { serverTools: {}, openLinks: {}, ...(alone ? {} : { message: { text: {} } }) }, {
      hostContext: context(now.current.theme, alone)
    })
    bridge.current = b
    b.oninitialized = () => {
      const { input, result } = now.current.view
      void b.sendToolInput({ arguments: input }).then(() => b.sendToolResult(result as Result)).catch(console.error)
    }
    b.onsizechange = ({ height: h }) => {
      if (h && Number.isFinite(h)) setHeight(Math.min(HEIGHT.max, Math.max(HEIGHT.min, Math.ceil(h))))
    }
    b.oncalltool = async ({ name, arguments: args = {} }) => {
      const { id, connectorId, name: title } = now.current.view
      let r = await connectorViewCall(id, name, args)
      if (!r.ok && r.confirm) {
        if (gone || refused.current >= REFUSALS_MAX) return failed(L('ui.views.unanswered'))
        const key = ++asked
        const yes = await ask((answer) => setAsks((list) => [...list, { key, app: { title }, tool: { name, connectorId, tool: name, write: true }, args, resolve: answer }]))
        if (!yes) return failed(L('ui.miniApp.youSaidNo'))
        r = await connectorViewCall(id, name, args, true)
      }
      return r.ok ? (r.result as Result) : failed(r.error)
    }
    let linking = false
    b.onopenlink = async ({ url }) => {
      if (linking || gone || refused.current >= REFUSALS_MAX || !/^https?:\/\//i.test(url)) return { isError: true }
      linking = true
      const yes = await ask((answer) => setLink({ url, answer }))
      linking = false
      setLink(null)
      if (yes) openExternal(url)
      return yes ? {} : { isError: true }
    }
    if (!alone) b.onmessage = async ({ content }) => {
      const text = content.map((c) => (c.type === 'text' ? c.text : '')).join('\n').trim().slice(0, MESSAGE_MAX)
      if (!text) return { isError: true }
      const { name: title, agentId, conversationId } = now.current.view
      askFromApp({ title, agentId, conversationId }, text)
      return {}
    }
    void b.connect(new PostMessageTransport(win, win)).catch(console.error)
    return () => {
      gone = true
      bridge.current = null
      for (const answer of [...waiting]) answer(false)
      setAsks([])
      setLink(null)
      void b.close().catch(() => {})
    }
  }, [view.id, view.page, alone])

  useEffect(() => {
    bridge.current?.setHostContext(context(theme, alone))
  }, [theme, alone])

  const settle = (yes: boolean, keys: number[]): void =>
    setAsks((list) => {
      const these = list.filter((a) => keys.includes(a.key))
      these.forEach((a) => a.resolve(yes))
      return list.filter((a) => !keys.includes(a.key))
    })

  return (
    <div className={`mapp-frame${alone ? ' mapp-frame--fill' : ''}`}>
      <iframe key={view.page} ref={frame} src={viewUrl(view.page)} sandbox="allow-scripts allow-forms" title={view.name} style={alone ? undefined : { height }} />
      {/* Over the whole window: a message's row holds what is fixed inside it, and the question could sit out of sight. */}
      {(asks[0] || link) && createPortal(asks[0] ? <Confirm asks={asks} onAnswer={settle} /> : link && <OpenLink app={{ title: view.name }} url={link.url} onAnswer={link.answer} />, document.body)}
    </div>
  )
}
