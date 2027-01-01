// The lines a piece of work changed in one file, as its panel shows them (WorkPanel.tsx). A click on a line writes about
// it right there; what is written waits until it is sent.
import { Fragment, useMemo, useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { changedPart, type FilePatch, type PatchLine } from '../../../shared/patch'
import { pieces } from '../highlight'

type CodeLine = Exclude<PatchLine, { kind: 'gap' }>
const SHOWN = 300 // lines, before the rest is asked for
const SIGN = { add: '+', del: '−', same: '' } as const

// One line's name in its file: what a note is kept by, and what it says of where it is.
export const lineKey = (path: string, i: number): string => `${path}:${i}`

// The stretch that changed of each line that took another's place: a run of lines out followed by a run of lines in.
function changedIn(lines: PatchLine[]): Map<number, [number, number]> {
  const out = new Map<number, [number, number]>()
  for (let i = 0; i < lines.length; ) {
    if (lines[i]!.kind !== 'del') {
      i++
      continue
    }
    let dels = i
    while (lines[dels]?.kind === 'del') dels++
    let adds = dels
    while (lines[adds]?.kind === 'add') adds++
    // Each line out with the first line in, after the one before it, that has enough of it.
    for (let k = i, next = dels; k < dels; k++)
      for (let j = next; j < adds; j++) {
        const part = changedPart((lines[k] as CodeLine).text, (lines[j] as CodeLine).text)
        if (!part) continue
        out.set(k, part.del).set(j, part.add)
        next = j + 1
        break
      }
    i = adds
  }
  return out
}

function Code({ text, part }: { text: string; part?: [number, number] }): ReactNode {
  let at = 0
  return pieces(text).map((p, i) => {
    const from = at
    at += p.text.length
    const [a, b] = part ? [Math.min(Math.max(part[0] - from, 0), p.text.length), Math.min(Math.max(part[1] - from, 0), p.text.length)] : [0, 0]
    const body = b > a ? [p.text.slice(0, a), <mark key="m">{p.text.slice(a, b)}</mark>, p.text.slice(b)] : p.text
    return p.mark ? (
      <span key={i} className={`code-${p.mark}`}>
        {body}
      </span>
    ) : (
      <Fragment key={i}>{body}</Fragment>
    )
  })
}

// `under`: what goes below a line (the box that writes about it, a note already there).
export function Diff({ patch, onLine, under, marked }: { patch: FilePatch; onLine?: (i: number, line: CodeLine) => void; under?: (i: number) => ReactNode; marked?: (i: number) => boolean }): ReactNode {
  const [all, setAll] = useState(false)
  const parts = useMemo(() => changedIn(patch.lines), [patch])
  if (patch.binary) return <p className="patch__none">{L('ui.work.binaryFile')}</p>
  if (!patch.lines.length) return <p className="patch__none">{L('ui.work.nothingToShowOfThisFile')}</p>
  const lines = all ? patch.lines : patch.lines.slice(0, SHOWN)
  return (
    <div className="patch">
      <div className="patch__lines">
        {lines.map((l, i) =>
          l.kind === 'gap' ? (
            <span key={i} className="patch__gap">
              {l.same > 0 ? L('ui.work.nSameLines', { n: l.same }) : ' '}
            </span>
          ) : (
            <Fragment key={i}>
              <button type="button" className={`patch__line is-${l.kind} ${marked?.(i) ? 'is-marked' : ''}`} data-use="code_line" disabled={!onLine} title={onLine ? L('ui.work.writeAboutThisLine') : undefined} onClick={() => onLine?.(i, l)}>
                <i>{l.n ?? ''}</i>
                <em aria-hidden>{SIGN[l.kind]}</em>
                <code>
                  <Code text={l.text} part={parts.get(i)} />
                  {l.text === '' && ' '}
                </code>
              </button>
              {under?.(i)}
            </Fragment>
          )
        )}
      </div>
      {patch.lines.length > lines.length && (
        <button type="button" className="patch__more link" data-use="code_more" onClick={() => setAll(true)}>
          {L('ui.work.showTheOtherNLines', { n: patch.lines.length - lines.length })}
        </button>
      )}
    </div>
  )
}
