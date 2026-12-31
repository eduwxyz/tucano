// Importing from Hermes Agent (spec §26): the core reads the Hermes folder where it is and says what
// would come in; nothing is added until the person picks the profiles and confirms.
import { useEffect, useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import type { HermesPreview, HermesProfile } from '../../../shared/hermes-import'
import { hermesPreview, importHermes } from '../store'
import { Modal } from './Modal'

const message = (e: unknown): string => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))
const n = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`

// What one profile brings, in one line: "instruções, 12 memórias, 3 sobre você, 5 skills, 2 rotinas".
function brings(p: HermesProfile): string {
  const parts = [
    p.instructions && L('ui.hermesImport.instructionsSoulMd'),
    p.memories > 0 && L('ui.hermesImport.nMemories', { memories: p.memories }),
    p.userMemories > 0 && L('ui.hermesImport.nMemoriesAboutYou', { userMemories: p.userMemories }),
    p.skills > 0 && n(p.skills, 'skill', 'skills'),
    p.routines > 0 && L('ui.hermesImport.nRoutines', { routines: p.routines })
  ].filter((x): x is string => !!x)
  return parts.length ? parts.join(', ') : L('ui.hermesImport.justTheName')
}

export function HermesImport({ onClose, onDone }: { onClose: () => void; onDone: (summary: string) => void }): ReactNode {
  const [preview, setPreview] = useState<HermesPreview | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)
  const [chosen, setChosen] = useState<string[]>([])

  const read = (path?: string): void => {
    setBusy(true)
    setError('')
    hermesPreview(path)
      .then((p) => {
        setPreview(p)
        setChosen(p.profiles.map((x) => x.key))
      })
      .catch((e: unknown) => {
        setPreview(null)
        setError(message(e))
      })
      .finally(() => setBusy(false))
  }
  // First the usual folder ($HERMES_HOME or ~/.hermes): most people never need to pick one.
  useEffect(() => read(), [])

  const pick = (): void => {
    void window.tucano.pickFolder({ start: '.hermes', hidden: true }).then((path) => path && read(path))
  }
  const apply = (): void => {
    if (!preview || !chosen.length) return
    setBusy(true)
    importHermes(preview.path, chosen)
      .then((summary) => {
        onDone(summary)
        onClose()
      })
      .catch((e: unknown) => (setError(message(e)), setBusy(false)))
  }
  const flip = (key: string, on: boolean): void => setChosen((c) => (on ? [...c, key] : c.filter((k) => k !== key)))

  const many = (preview?.profiles.length ?? 0) > 1
  const names = preview
    ? [
        { label: L('ui.hermesImport.mcpServers'), items: preview.servers },
        { label: L('ui.hermesImport.gateways'), items: preview.gateways },
        { label: L('ui.hermesImport.model'), items: preview.models }
      ].filter((g) => g.items.length)
    : []
  const leftOut = preview?.profiles.flatMap((p) => p.routinesAsNames.map((r) => L('ui.hermesImport.rRoutineItsScheduleDoesnt', { r }))) ?? []

  return (
    <Modal usage="import_team" title={L('ui.hermesImport.importFromHermes')} onClose={onClose} className="hermes-import">
      <div className="hermes-import__where">
        <span className="small muted mono">{preview?.path ?? (busy ? L('ui.hermesImport.lookingForTheHermesFolder') : '')}</span>
        <button className="btn btn--ghost btn--sm" onClick={pick} disabled={busy}>
          {preview ? L('ui.hermesImport.anotherFolder') : L('ui.hermesImport.chooseFolder')}
        </button>
      </div>

      {error && <p className="hint hint--warn">{error}</p>}
      {!preview && !busy && !error && <p className="small muted">{L('ui.hermesImport.chooseTheHermesFolderUsually')}</p>}

      {preview && (
        <div className="hermes-import__body">
          <section>
            <h4>{many ? L('ui.hermesImport.profilesEachOneBecomesAn') : L('ui.hermesImport.becomesAnAgent')}</h4>
            <div className="checks checks--skills">
              {preview.profiles.map((p) => (
                <label key={p.key} className="check check--skill">
                  {many && <input type="checkbox" checked={chosen.includes(p.key)} disabled={busy} onChange={(e) => flip(p.key, e.target.checked)} />}
                  <span>
                    <strong>{p.name}</strong>
                    {p.key !== 'default' && p.key !== p.name && <span className="tag">{p.key}</span>}
                    <span className="small skill__desc muted">{brings(p)}</span>
                  </span>
                </label>
              ))}
            </div>
          </section>

          <section>
            <h4>{L('ui.hermesImport.howItComesIn')}</h4>
            <ul className="small">
              <li>{L('ui.hermesImport.noConnectorsWebSearchOrComputer')}</li>
              <li>{L('ui.hermesImport.memoriesWaitForYouToConfirm')}</li>
              <li>{L('ui.hermesImport.routinesComeInTurnedOff')}</li>
            </ul>
          </section>

          {names.length > 0 && (
            <section>
              <h4>{L('ui.hermesImport.namesOnlyConfigureManually')}</h4>
              <dl className="hermes-import__names small">
                {names.map((g) => (
                  <div key={g.label}>
                    <dt className="muted">{g.label}</dt>
                    <dd>{g.items.join(', ')}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}

          {(leftOut.length > 0 || preview.notes.length > 0) && (
            <section>
              <h4>{L('ui.hermesImport.staysOut')}</h4>
              <ul className="small muted">
                {[...leftOut, ...preview.notes].map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      <footer className="modal__foot">
        <span className="small muted">{preview && many && !chosen.length ? L('ui.hermesImport.chooseAtLeastOneProfile') : ''}</span>
        <button className="btn btn--ghost btn--sm" onClick={onClose}>
          {L('ui.hermesImport.cancel')}
        </button>
        <button className="btn btn--primary btn--sm" onClick={apply} disabled={!preview || !chosen.length || busy}>
          {chosen.length > 1 ? L('ui.hermesImport.importChosencountAgents', { chosenCount: chosen.length }) : L('ui.hermesImport.import')}
        </button>
      </footer>
    </Modal>
  )
}
