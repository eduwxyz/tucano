import { ipcRenderer } from 'electron'

// The light over the screen (src/main/screen-ask.ts), where Tucano takes the clicks in a window of its own
// (Windows, X11), and the picture a person draws an area on (Wayland): it only says where the left button
// went down and came up, in the window's own points. Nothing is exposed to the page.
window.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return
  document.documentElement.setPointerCapture(e.pointerId)
  ipcRenderer.send('light:press', e.clientX, e.clientY)
})
window.addEventListener('pointerup', (e) => e.button === 0 && ipcRenderer.send('light:release', e.clientX, e.clientY))
window.addEventListener('keydown', (e) => e.key === 'Escape' && ipcRenderer.send('light:cancel'))
