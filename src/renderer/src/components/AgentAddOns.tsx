// The six extensions an agent's browser can carry, one row each (Settings › Agents › Extensões do
// navegador), and under them one switch for how that browser behaves. Each row is its own switch: on
// downloads it, sets it up for an agent and puts it in the next session's browser; off takes its folder
// off the disk. The catalogue of the six lives in shared/addons.ts, which the core also installs from,
// so a name cannot drift from what is on disk.
import type { ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { ADD_ONS, addOnOn, addOnsOf } from '../../../shared/addons'
import type { AddOn } from '../../../shared/types'
import { useStore, updateSettings } from '../store'
import { Icon, Toggle, type IconName } from './ui'

// What each one promises to fix, in one line, and the glyph that stands for it. The store's own logo would
// be a second download for a picture, and it is not there before the extension is.
const LOOK: Record<AddOn, { icon: IconName; fixes: () => string }> = {
  ads: { icon: 'shield', fixes: () => L('ui.agentaddons.takes-the-ads-off-the-page-d68831') },
  cookies: { icon: 'hide', fixes: () => L('ui.agentaddons.closes-the-cookie-notice-by-itself-9cdde9') },
  consent: { icon: 'ask', fixes: () => L('ui.agentaddons.answers-the-consent-dialog-including-the-13f0ad') },
  popups: { icon: 'layers', fixes: () => L('ui.agentaddons.clears-what-sits-on-top-of-1daca0') },
  clutter: { icon: 'book', fixes: () => L('ui.agentaddons.leaves-the-page-as-what-is-26102a') },
  defuddle: { icon: 'clip', fixes: () => L('ui.agentaddons.pulls-the-article-out-of-the-ba366f') }
}

export function AgentAddOns(): ReactNode {
  const stored = useStore((s) => s.settings.browserAddOns)
  const info = useStore((s) => s.settings.addOns)
  const accessible = useStore((s) => !!s.settings.browserAccessibility)
  const browser = info?.browser
  return (
    <>
      {/* Chrome for Testing, which the six share: the one download that is not any of their switches. */}
      {browser?.state === 'preparing' && (
        <p className="muted small">
          {L('ui.agentaddons.downloading-chrome-for-testing-361d12')}
          {browser.progress?.total ? ` · ${Math.min(99, Math.round((browser.progress.received / browser.progress.total) * 100))}%` : '…'}{' '}
          {L('ui.agentaddons.the-browser-works-as-it-is-3924b4')}
        </p>
      )}
      {browser?.state === 'failed' && (
        <p className="field__error">
          {L('ui.agentaddons.chrome-for-testing-isn-t-available-fa520f')}
          {browser.error ?? ''}
        </p>
      )}
      {ADD_ONS.map((extension) => {
        const look = LOOK[extension.key]
        const step = info?.extensions[extension.key]
        return (
          <div className="key-row" key={extension.key}>
            <Icon name={look.icon} />
            <div className="grow">
              <strong>{extension.name}</strong>
              <p className="muted small">{look.fixes()}</p>
              {step?.state === 'preparing' && <p className="muted small">{L('ui.agentaddons.downloading-it-joins-the-next-session-a70086')}</p>}
              {/* Its own vendor's default rather than the one an agent needs: said plainly, under its row. */}
              {step?.note && <p className="muted small">{step.note}</p>}
              {step?.state === 'failed' && (
                <p className="field__error">
                  {L('ui.agentaddons.it-didn-t-download-476ffe')}
                  {step.error ?? ''}
                </p>
              )}
            </div>
            <Toggle
              on={addOnOn(stored, extension.key)}
              onChange={(v) => updateSettings({ browserAddOns: { ...addOnsOf(stored), [extension.key]: v } })}
            />
          </div>
        )
      })}
      {/* Not an extension: two of Chrome's own switches, which is why it is one row and one word. */}
      <div className="key-row">
        <Icon name="eye" />
        <div className="grow">
          <strong>{L('ui.agentaddons.additional-accessibility-8e105c')}</strong>
          <p className="muted small">
            {L('ui.agentaddons.pages-ask-for-less-motion-the-cc8f6f')}
          </p>
        </div>
        <Toggle on={accessible} onChange={(v) => updateSettings({ browserAccessibility: v })} />
      </div>
    </>
  )
}
