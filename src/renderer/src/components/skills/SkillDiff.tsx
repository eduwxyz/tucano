import { useMemo, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { compareSkill } from '../../../../shared/skill-diff'

// Line by line: what was removed and what was added.
export function Diff({ before, after }: { before: string; after: string }): ReactNode {
  const comparison = useMemo(() => compareSkill(before, after), [before, after])
  if (comparison.kind === 'full') return (
    <div className="diff-full">
      <p className="hint">{L('ui.skills.skillDiff.largeChangeBothVersionsAre')}</p>
      <section aria-label={L('ui.skills.skillDiff.before')}>
        <h4 className="field__label">{L('ui.skills.skillDiff.before')}</h4>
        <pre className="diff">{before}</pre>
      </section>
      <section aria-label={L('ui.skills.skillDiff.after')}>
        <h4 className="field__label">{L('ui.skills.skillDiff.after')}</h4>
        <pre className="diff">{after}</pre>
      </section>
    </div>
  )
  return (
    <pre className="diff">
      {comparison.lines.map((line, key) => (
        <div key={key} className={line.kind === '+' ? 'diff__add' : line.kind === '-' ? 'diff__del' : 'diff__same'}>
          {line.kind} {line.text}
        </div>
      ))}
    </pre>
  )
}
