// The screen while a Tucano opens: the Tuca at work, a bar going and what's happening, and after a
// while a word that it's slower than usual. One markup for both moments of the wait, so the one turns
// into the other with nothing seen to change: the server's page has it before the app's script has
// come down (src/server/index.ts index()), and the app shows it until the workspace arrives
// (App.tsx BootWait). Styles in styles.css (.boot-wait), which the page loads before its body.

// Past this, counted from the page's start, the screen says it's taking longer than usual.
export const BOOT_SLOW_MS = 8000

const escape = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// The app's toucan (TucaMark in components/ui.tsx) as plain markup, its beak going as when he works.
const BIRD =
  '<svg class="boot-wait__bird avatar avatar--tuca is-busy" width="64" height="64" viewBox="0 0 100 100" aria-hidden="true">' +
  '<defs><clipPath id="boot-tuca-clip"><rect width="100" height="100" rx="28"/></clipPath></defs>' +
  '<g clip-path="url(#boot-tuca-clip)">' +
  '<rect width="100" height="100" fill="#F1ECE2"/>' +
  '<circle cx="27" cy="73" r="48" fill="#121212"/>' +
  '<g class="tuca__eye"><circle cx="38" cy="47" r="14" fill="#fff"/><circle cx="43" cy="47" r="5.5" fill="#121212"/></g>' +
  '<path class="tuca__jaw" d="M53 57 L95 57 Q86 70 53 71 Z" fill="#E5531F"/>' +
  '<path d="M53 24 Q84 25 93 44 L96 57 L53 57 Z" fill="#FF8C24"/>' +
  '<path d="M83 57 A9 12 0 0 1 97 47 L97 57 Z" fill="#121212"/>' +
  '</g></svg>'

export function bootScreen(o: { title: string; slow: string; isSlow?: boolean; fade?: boolean }): string {
  const cls = `boot-wait${o.isSlow ? ' is-slow' : ''}${o.fade === false ? ' boot-wait--now' : ''}`
  return (
    `<div class="${cls}" role="status" aria-live="polite">` +
    BIRD +
    `<p class="boot-wait__title">${escape(o.title)}</p>` +
    '<div class="boot-wait__bar" aria-hidden="true"><i></i></div>' +
    `<p class="boot-wait__slow">${escape(o.slow)}</p>` +
    '</div>'
  )
}
