// The Loja is tagged new in the sidebar until this person opens it once, on this device.
const KEY = 'tucano.store-seen'

export function storeSeen(): boolean {
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    return true // nowhere to remember it: no tag that would never go away
  }
}

export function markStoreSeen(): void {
  try {
    localStorage.setItem(KEY, '1')
  } catch {}
}
