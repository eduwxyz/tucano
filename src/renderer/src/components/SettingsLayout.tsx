import { createContext, type ReactNode } from 'react'
import { subOf, type SettingsSection, type SettingsSectionId } from '../settings-structure'

// The name of the page a card is drawn in. A card inside Settings is one of its groups: its title is the small
// heading over the group, and a title that only repeats the page's is left out (Pages.tsx Card).
export const SettingsSubjectTitle = createContext<string | null>(null)

// One subject of the window, by its id in settings-structure.ts: what a search result and a link land on.
export function Subject({ id, sections, children }: { id: SettingsSectionId; sections: readonly SettingsSection[]; children: ReactNode }): ReactNode {
  const section = sections.find((s) => s.id === id)
  if (!section?.visible) return null
  return (
    <div className="set-subject" data-settings-section={id} tabIndex={-1}>
      <SettingsSubjectTitle.Provider value={subOf(section) ? section.label : ''}>{children}</SettingsSubjectTitle.Provider>
    </div>
  )
}
