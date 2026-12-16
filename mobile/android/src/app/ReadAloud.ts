import * as Speech from 'expo-speech'
import { useSyncExternalStore } from 'react'
import { L10n } from '../ui/L10n'

const listeners = new Set<() => void>()
let active = false
let session = 0
function update(value: boolean) {
  active = value
  listeners.forEach((listener) => listener())
}
export function useReading() {
  return useSyncExternalStore(subscribe, () => active)
}
function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
export function stopReading() {
  session++
  if (active) void Speech.stop().catch(() => {})
  update(false)
}
export async function readAloud(text: string, failed: () => void) {
  const id = ++session
  const finish = () => {
    if (id === session) update(false)
  }
  const onError = () => {
    if (id === session) {
      finish()
      failed()
    }
  }
  try {
    await Speech.stop()
    if (id !== session) return
    update(true)
    const limit = Math.min(Speech.maxSpeechInputLength || 3000, 3000)
    const parts = Array.from(text)
    const next = () => {
      if (id !== session) return
      if (!parts.length) {
        finish()
        return
      }
      // A Unicode scalar takes one or two UTF-16 code units.
      const part = parts.splice(0, Math.max(1, Math.floor(limit / 2))).join('')
      Speech.speak(part, { language: L10n.isEnglish ? 'en-US' : 'pt-BR', onDone: next, onError, onStopped: finish })
    }
    next()
  } catch {
    onError()
  }
}
