import type { AvatarDefinition } from 'open-bot-avatar'
import type { Agent } from './types'

// The default face as a drawn character, so it can wear a finish as the others do. An app that doesn't
// know the plush draws it flat.
export const FACE: AvatarDefinition = {
  version: 1,
  id: 'tucano-face',
  name: 'Face',
  body: { path: 'M35 12H65Q88 12 88 35V65Q88 88 65 88H35Q12 88 12 65V35Q12 12 35 12Z' },
  eyes: { x: 50, y: 47, spacing: 25, scale: 1.2 }
}

// The look an agent is born with, wherever it is made.
export const FELT_LOOK: Pick<Agent, 'avatar' | 'avatarFinish'> = { avatar: FACE, avatarFinish: 'felt' }
