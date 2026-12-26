// The eight looks Tucano offers on desktop (src/renderer/src/skins.css) and mobile.
// Keep in sync with mobile/ios/Core/Sources/TucanoCore/Skins.swift (checked by Skins.test.ts).
export const SKINS = ['mata', 'praia', 'ipe', 'sertao', 'serra', 'cidade', 'olinda', 'papel'] as const
export type Skin = (typeof SKINS)[number]

/** What an install uses when no look has been picked yet (matches today's mobile colors). */
export const DEFAULT_SKIN: Skin = 'papel'

/** Illustration colors for the seven landscape scenes (`papel` has none). */
export interface SkinArt {
  readonly logo: string
  readonly sky: string
  readonly glow: string
  readonly sun: string
  readonly c1: string
  readonly c2: string
  readonly c3: string
  readonly c4: string
  readonly c5: string
  readonly spark: string
  readonly bar: string
}

export interface SkinColors {
  readonly bg: string
  readonly panel: string
  readonly raised: string
  readonly border: string
  readonly text: string
  readonly text2: string
  readonly text3: string
  readonly accent: string
  readonly accentSoft: string
  readonly good: string
  readonly warn: string
  readonly danger: string
  readonly action: string
  readonly onAction: string
  readonly actionText: string
  readonly ink: string
  readonly onInk: string
  readonly chip: string
  readonly sunk: string
  readonly track: string
  readonly art: SkinArt | null
}

export interface SkinPalette {
  readonly light: SkinColors
  readonly dark: SkinColors
}

/** Validates a raw skin id from the server or local storage. */
export function parseSkin(raw: string | null | undefined): Skin | null {
  if (raw == null) return null
  return (SKINS as readonly string[]).includes(raw) ? (raw as Skin) : null
}

export const SKIN_PALETTES: Record<Skin, SkinPalette> = {
  mata: {
    light: {
      bg: '#f8f5ec', panel: '#fffdf8', raised: '#fffefa', border: '#e7e3d9',
      text: '#23241e', text2: '#615f55', text3: '#716e64',
      accent: '#944106', accentSoft: '#fff2da', good: '#1f9d55', warn: '#c27803', danger: '#d23b3b',
      action: '#ff962e', onAction: '#2f1d0a', actionText: '#944106',
      ink: '#123e34', onInk: '#fffdf6', chip: '#f4f1e9', sunk: '#f4f1e9', track: '#d8d5c9',
      art: {
        logo: '#15221e', sky: '#fff5d6', glow: '#ffce88', sun: '#ff922e',
        c1: '#d99a55', c2: '#87965a', c3: '#487456', c4: '#265c46', c5: '#1a4939',
        spark: '#ffffff', bar: '#123e34',
      },
    },
    dark: {
      bg: '#141513', panel: '#191a18', raised: '#222421', border: '#32342f',
      text: '#f5f2e9', text2: '#c8c6ba', text3: '#afa99d',
      accent: '#ffb460', accentSoft: '#352a1d', good: '#3ccb7f', warn: '#f2b84b', danger: '#ff6b6b',
      action: '#ffa342', onAction: '#2f1d0a', actionText: '#ffb460',
      ink: '#e1eae2', onInk: '#0b2a25', chip: '#2c2e2a', sunk: '#222421', track: '#45463f',
      art: {
        logo: '#fff8e6', sky: '#102b34', glow: '#436468', sun: '#ffcf83',
        c1: '#3f6666', c2: '#2a5356', c3: '#1a4844', c4: '#133a32', c5: '#10332c',
        spark: '#ffedc6', bar: '#0b2a25',
      },
    },
  },
  praia: {
    light: {
      bg: '#f3f8f9', panel: '#fdfefe', raised: '#ffffff', border: '#e0e8ea',
      text: '#1c2528', text2: '#55646a', text3: '#607076',
      accent: '#a33c14', accentSoft: '#ffece3', good: '#1f9d55', warn: '#c27803', danger: '#d23b3b',
      action: '#ff8a66', onAction: '#34140a', actionText: '#a33c14',
      ink: '#0b4a6b', onInk: '#fffdf6', chip: '#eef4f5', sunk: '#eef4f5', track: '#cfdbde',
      art: {
        logo: '#0d2c3b', sky: '#d9f2f6', glow: '#ffdcab', sun: '#ff9254',
        c1: '#5b9fa9', c2: '#58aebb', c3: '#2f8ba5', c4: '#176b8f', c5: '#083a56',
        spark: '#ffffff', bar: '#0b4a6b',
      },
    },
    dark: {
      bg: '#101518', panel: '#14191c', raised: '#1b2328', border: '#29333a',
      text: '#eef4f5', text2: '#bfcbcf', text3: '#9aabb0',
      accent: '#ffb092', accentSoft: '#35231d', good: '#3ccb7f', warn: '#f2b84b', danger: '#ff6b6b',
      action: '#ff9b78', onAction: '#34140a', actionText: '#ffb092',
      ink: '#dcebf2', onInk: '#08314a', chip: '#222b30', sunk: '#1b2328', track: '#3a474e',
      art: {
        logo: '#f3fbff', sky: '#071c31', glow: '#2f6786', sun: '#f8e9c3',
        c1: '#1d4f66', c2: '#1f5a75', c3: '#174c67', c4: '#0f3f59', c5: '#05263b',
        spark: '#dff1ff', bar: '#08314a',
      },
    },
  },
  ipe: {
    light: {
      bg: '#fbf4f7', panel: '#fffcfd', raised: '#ffffff', border: '#efe3e9',
      text: '#2a1f27', text2: '#65545f', text3: '#796772',
      accent: '#8a5a00', accentSoft: '#fff3d2', good: '#1f9d55', warn: '#c27803', danger: '#d23b3b',
      action: '#ffc23d', onAction: '#33240a', actionText: '#8a5a00',
      ink: '#5a2347', onInk: '#fffdf6', chip: '#f8eff3', sunk: '#f8eff3', track: '#e2d0d9',
      art: {
        logo: '#3b1530', sky: '#fff0f3', glow: '#ffcdb8', sun: '#ff9a76',
        c1: '#eab0b6', c2: '#d28ba4', c3: '#a85e84', c4: '#7c3a62', c5: '#6a2c54',
        spark: '#ff8fbd', bar: '#5a2347',
      },
    },
    dark: {
      bg: '#151013', panel: '#1a1518', raised: '#231c20', border: '#352b31',
      text: '#f7eff3', text2: '#d2c2cb', text3: '#ad9aa5',
      accent: '#ffd06b', accentSoft: '#342a17', good: '#3ccb7f', warn: '#f2b84b', danger: '#ff6b6b',
      action: '#ffcb52', onAction: '#33240a', actionText: '#ffd06b',
      ink: '#f5e3ec', onInk: '#3d1731', chip: '#2c2328', sunk: '#231c20', track: '#4a3c44',
      art: {
        logo: '#fff2f8', sky: '#26122e', glow: '#7a3a66', sun: '#ffe0c2',
        c1: '#6b335c', c2: '#5c2a50', c3: '#50244a', c4: '#47203f', c5: '#36132b',
        spark: '#e070a4', bar: '#3d1731',
      },
    },
  },
  sertao: {
    light: {
      bg: '#fbf4e9', panel: '#fffcf7', raised: '#fffefb', border: '#eee2d4',
      text: '#2b211a', text2: '#6b5a4c', text3: '#7a685a',
      accent: '#8f3d10', accentSoft: '#fff0d3', good: '#1f9d55', warn: '#c27803', danger: '#d23b3b',
      action: '#ffb63d', onAction: '#35200a', actionText: '#8f3d10',
      ink: '#7c3418', onInk: '#fffdf6', chip: '#f7eee2', sunk: '#f7eee2', track: '#dfcfbd',
      art: {
        logo: '#4a1d0c', sky: '#ffedc0', glow: '#ffa765', sun: '#f4552d',
        c1: '#e08a55', c2: '#cf6b3b', c3: '#b25029', c4: '#96421f', c5: '#5f2610',
        spark: '#ffffff', bar: '#7c3418',
      },
    },
    dark: {
      bg: '#161210', panel: '#1b1714', raised: '#241e1a', border: '#372e27',
      text: '#f8efe6', text2: '#d5c5b7', text3: '#b19f90',
      accent: '#ffc266', accentSoft: '#35291a', good: '#3ccb7f', warn: '#f2b84b', danger: '#ff6b6b',
      action: '#ffbe52', onAction: '#35200a', actionText: '#ffc266',
      ink: '#f8e4d6', onInk: '#4e1f0f', chip: '#2d2520', sunk: '#241e1a', track: '#4d4037',
      art: {
        logo: '#fff1e0', sky: '#2a1230', glow: '#a34a2e', sun: '#ffcf8a',
        c1: '#7c351f', c2: '#6f2e1a', c3: '#632816', c4: '#582413', c5: '#3a1509',
        spark: '#ffe3c0', bar: '#4e1f0f',
      },
    },
  },
  serra: {
    light: {
      bg: '#f5f7fc', panel: '#fcfdff', raised: '#ffffff', border: '#e2e6f0',
      text: '#1d2130', text2: '#565c72', text3: '#666d84',
      accent: '#3b4cc4', accentSoft: '#eaedff', good: '#1f9d55', warn: '#c27803', danger: '#d23b3b',
      action: '#4c61e6', onAction: '#ffffff', actionText: '#3b4cc4',
      ink: '#2a3566', onInk: '#fffdf6', chip: '#eff2f9', sunk: '#eff2f9', track: '#d0d6e5',
      art: {
        logo: '#1b2347', sky: '#eaf0ff', glow: '#ffd9cf', sun: '#ff9f8f',
        c1: '#b5bfe4', c2: '#8f9bd0', c3: '#6574b8', c4: '#465394', c5: '#1f2850',
        spark: '#ffffff', bar: '#2a3566',
      },
    },
    dark: {
      bg: '#10121a', panel: '#15171f', raised: '#1b1e29', border: '#2a2e3d',
      text: '#eef0f8', text2: '#c1c6d8', text3: '#99a0b8',
      accent: '#a9b6ff', accentSoft: '#20253f', good: '#3ccb7f', warn: '#f2b84b', danger: '#ff6b6b',
      action: '#8497ff', onAction: '#0e1436', actionText: '#a9b6ff',
      ink: '#dfe4f7', onInk: '#1a2147', chip: '#232735', sunk: '#1b1e29', track: '#3c4256',
      art: {
        logo: '#f4f6ff', sky: '#0b1030', glow: '#4a4f8f', sun: '#f3eccf',
        c1: '#424c8c', c2: '#353f79', c3: '#2a3367', c4: '#212a57', c5: '#111737',
        spark: '#e6ebff', bar: '#1a2147',
      },
    },
  },
  cidade: {
    light: {
      bg: '#f7f6f9', panel: '#fdfdfd', raised: '#ffffff', border: '#e6e5ea',
      text: '#1f1f23', text2: '#5c5b64', text3: '#6f6d78',
      accent: '#b81f54', accentSoft: '#ffe9f0', good: '#1f9d55', warn: '#c27803', danger: '#d23b3b',
      action: '#d93369', onAction: '#ffffff', actionText: '#b81f54',
      ink: '#2b2833', onInk: '#fffdf6', chip: '#f2f1f5', sunk: '#f2f1f5', track: '#d6d4dc',
      art: {
        logo: '#241f30', sky: '#ffe6d6', glow: '#f7a3b4', sun: '#ffd27a',
        c1: '#d59ab5', c2: '#97739f', c3: '#655480', c4: '#443c58', c5: '#1f1c26',
        spark: '#ffe08a', bar: '#2b2833',
      },
    },
    dark: {
      bg: '#111013', panel: '#161518', raised: '#1e1d22', border: '#2e2c33',
      text: '#f1f0f4', text2: '#c8c5cf', text3: '#a09caa',
      accent: '#ff9dbb', accentSoft: '#35202a', good: '#3ccb7f', warn: '#f2b84b', danger: '#ff6b6b',
      action: '#ff6f9c', onAction: '#35091a', actionText: '#ff9dbb',
      ink: '#e6e3ec', onInk: '#1c1a22', chip: '#27252c', sunk: '#1e1d22', track: '#434049',
      art: {
        logo: '#fbf8ff', sky: '#120f24', glow: '#5b3a6e', sun: '#fbe7b5',
        c1: '#4a3564', c2: '#3a2d52', c3: '#2d2541', c4: '#242032', c5: '#131118',
        spark: '#ffd977', bar: '#1c1a22',
      },
    },
  },
  olinda: {
    light: {
      bg: '#fbf5f4', panel: '#fffdfc', raised: '#ffffff', border: '#eee2e2',
      text: '#2a1d1f', text2: '#66555a', text3: '#77656a',
      accent: '#7d5500', accentSoft: '#fff5d3', good: '#1f9d55', warn: '#c27803', danger: '#d23b3b',
      action: '#ffcf3a', onAction: '#33240a', actionText: '#7d5500',
      ink: '#9b2335', onInk: '#fffdf6', chip: '#f8eeee', sunk: '#f8eeee', track: '#e1d0d1',
      art: {
        logo: '#4a0f1a', sky: '#d8f0fa', glow: '#ffe2b5', sun: '#ffb03b',
        c1: '#86c5a0', c2: '#5aa886', c3: '#ffcb45', c4: '#3aa3c9', c5: '#f27c92',
        spark: '#ffffff', bar: '#9b2335',
      },
    },
    dark: {
      bg: '#151011', panel: '#1a1516', raised: '#231c1d', border: '#362b2d',
      text: '#f8efef', text2: '#d3c2c4', text3: '#ae9b9e',
      accent: '#ffd663', accentSoft: '#342b18', good: '#3ccb7f', warn: '#f2b84b', danger: '#ff6b6b',
      action: '#ffd34f', onAction: '#33240a', actionText: '#ffd663',
      ink: '#f8e1e3', onInk: '#5e1421', chip: '#2d2325', sunk: '#231c1d', track: '#4b3d3f',
      art: {
        logo: '#fff3ea', sky: '#0f1838', glow: '#6a3a68', sun: '#ffe6b0',
        c1: '#35705f', c2: '#24544c', c3: '#c28a2c', c4: '#2a6c93', c5: '#a9465f',
        spark: '#ffe3a0', bar: '#5e1421',
      },
    },
  },
  papel: {
    light: {
      bg: '#f4efe6', panel: '#fffdf9', raised: '#ffffff', border: '#e8e3da',
      text: '#1d1a16', text2: '#5f584e', text3: '#69635a',
      accent: '#d9581a', accentSoft: '#fbe9de', good: '#1f9d55', warn: '#c27803', danger: '#d23b3b',
      action: '#c84e12', onAction: '#ffffff', actionText: '#b8460f',
      ink: '#1d1a16', onInk: '#f4efe6', chip: '#eae3d7', sunk: '#e9e1d4', track: '#d9d2c6',
      art: null,
    },
    dark: {
      bg: '#121110', panel: '#1c1a18', raised: '#22201d', border: '#2a2825',
      text: '#efeae2', text2: '#aaa39a', text3: '#99938a',
      accent: '#ff8a3d', accentSoft: '#3a2316', good: '#3ccb7f', warn: '#f2b84b', danger: '#ff6b6b',
      action: '#e8692a', onAction: '#1d1a16', actionText: '#ff9a55',
      ink: '#efeae2', onInk: '#1d1a16', chip: '#2a2724', sunk: '#22201d', track: '#3a3632',
      art: null,
    },
  },
}

/** Colors for a skin and mode; OLED keeps a true black canvas over the dark palette. */
export function skinColors(skin: Skin, dark: boolean, oled = false): SkinColors {
  const base = dark || oled ? SKIN_PALETTES[skin].dark : SKIN_PALETTES[skin].light
  return oled ? { ...base, bg: '#000000' } : base
}

/** Landscape illustration colors for a skin and mode, or null for `papel`. */
export function skinArt(skin: Skin, dark: boolean): SkinArt | null {
  return (dark ? SKIN_PALETTES[skin].dark : SKIN_PALETTES[skin].light).art
}
