// The looks, each a small window in its own colors (skins.css, .skin-tile), on the side, light or dark, the
// app is on: in Configurações › Aparência, and in the window that first shows them (Looks.tsx).
import type { ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { DEFAULT_SKIN, SKINS, type Skin } from '../../../shared/skins'
import { updateSettings, useStore } from '../store'
import { Landscape } from './Landscape'
import { Icon } from './ui'

const NAMES = (): Record<Skin, string> => ({
  mata: L('ui.skins.mata'),
  praia: L('ui.skins.praia'),
  ipe: L('ui.skins.ipe'),
  sertao: L('ui.skins.sertao'),
  serra: L('ui.skins.serra'),
  cidade: L('ui.skins.cidade'),
  olinda: L('ui.skins.olinda'),
  papel: L('ui.skins.papel')
})

export const skinName = (skin: Skin): string => NAMES()[skin]

export function SkinPicker(): ReactNode {
  const on = useStore((s) => s.settings.skin ?? DEFAULT_SKIN)
  return (
    <div className="skins">
      <strong>{L('ui.skins.title')}</strong>
      <p className="muted small">{L('ui.skins.hint')}</p>
      <SkinGrid value={on} onPick={(skin) => updateSettings({ skin })} />
    </div>
  )
}

export function SkinGrid({ value: on, onPick }: { value: Skin; onPick: (skin: Skin) => void }): ReactNode {
  const names = NAMES()
  return (
    <div className="skins__grid" role="radiogroup" aria-label={L('ui.skins.title')}>
      {SKINS.map((id) => (
        <button key={id} type="button" role="radio" aria-checked={on === id} className="skins__one" onClick={() => onPick(id)}>
          <span className="skin-tile" data-skin={id} aria-hidden>
            <span className="skin-tile__bar">
              <Landscape skin={id} />
              <i />
              <i className="is-on" />
              <i />
            </span>
            <span className="skin-tile__page">
              <i />
              <i />
              <b />
            </span>
          </span>
          <span className="skins__name">
            {names[id]}
            {on === id && <Icon name="check" size={13} />}
          </span>
        </button>
      ))}
    </div>
  )
}
