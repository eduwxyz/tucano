// What the Settings window and an agent's page are made of: a small heading, a box, and one line per thing, with
// its control always at the right. A line with more behind it opens a page of its own instead of growing here.
import type { ReactNode } from 'react'
import { AccessPill, type PillOption, type PillTone } from './AccessPill'
import { Icon, type IconName } from './ui'

export function Block({ title, foot, children }: { title?: string; foot?: ReactNode; children: ReactNode }): ReactNode {
  return (
    <section className="set-block" aria-label={title}>
      {title && <h3>{title}</h3>}
      <div className="set-box">{children}</div>
      {foot && <p className="set-foot">{foot}</p>}
    </section>
  )
}

// `open`: the whole line is a button to what's behind it, and `children` is only what it says at the right.
// `mark`: what stands before the name (a face, a brand); `icon`: one of the app's, on a quiet tile.
export function Line({ name, about, icon, mark, open, danger, className = '', children }: { name: ReactNode; about?: ReactNode; icon?: IconName; mark?: ReactNode; open?: () => void; danger?: boolean; className?: string; children?: ReactNode }): ReactNode {
  const inside = (
    <>
      {mark ?? (icon && <span className="set-tile"><Icon name={icon} size={17} /></span>)}
      <span className="set-line__text">
        <strong className={danger ? 'is-danger' : ''}>{name}</strong>
        {about && <span>{about}</span>}
      </span>
      {children !== undefined && <span className="set-line__ctl">{children}</span>}
    </>
  )
  return open ? (
    <button type="button" className={`set-line is-open ${className}`} onClick={open}>
      {inside}
      <Icon name="chevron" size={14} />
    </button>
  ) : (
    <div className={`set-line ${className}`}>{inside}</div>
  )
}

// One of a few, from a short menu. What each one means goes under it in the menu, not on the line.
export function Pick<T extends string>({ name, value, options, disabled, onChange }: { name: string; value: T; options: (Omit<PillOption<T>, 'tone'> & { tone?: PillTone })[]; disabled?: boolean; onChange: (v: T) => void }): ReactNode {
  return (
    <span className="set-pick">
      <AccessPill value={value} label={name} disabled={disabled} options={options.map((o) => ({ tone: 'off' as const, ...o }))} onChange={onChange} />
    </span>
  )
}
