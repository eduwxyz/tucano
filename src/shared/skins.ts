// The looks Completo can wear: each has its colors, light and dark (renderer/src/skins.css), and, but for
// 'papel', a place in Brazil over the sidebar (renderer/src/components/Landscape.tsx).
export const SKINS = ['mata', 'praia', 'ipe', 'sertao', 'serra', 'cidade', 'olinda', 'papel'] as const
export type Skin = (typeof SKINS)[number]

// What a new install starts in, and what one from before the looks existed keeps until the person picks.
export const NEW_INSTALL_SKIN: Skin = 'mata'
export const DEFAULT_SKIN: Skin = 'papel'
