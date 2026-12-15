import { L } from './lang'
import type { VoiceSettings } from './types'

const absolute = (p: string): boolean => /^(\/|[a-zA-Z]:[\\/])/.test(p)

// Only an absolute path to a whisper binary: this setting is run as a program.
export function voiceRefusal(voice: VoiceSettings | undefined): string | null {
  if (voice?.bin && (!absolute(voice.bin) || !/^whisper/i.test(voice.bin.split(/[\\/]/).pop() ?? ''))) return L('shared.voice.useTheFullPathToWhisperCli')
  if (voice?.model && (!absolute(voice.model) || !voice.model.endsWith('.bin'))) return L('shared.voice.useTheFullPathToTheModel')
  return null
}
