// The names of the window's controls for the usage data (scripts/lib/usage-controls.mjs): made from the code alone,
// one of a kind, and on every control the window draws.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseSync } from 'vite'
import { describe, expect, it } from 'vitest'
import { allControls, controlsIn, named, NAMED_BY_USE } from '../scripts/lib/usage-controls.mjs'

const ids = (code: string, file = 'Skills.tsx'): string[] => controlsIn(code, file).map((c) => c.id)
const all = allControls()

describe('the name of a control', () => {
  it('is its file, its component and what it says in the catalog', () => {
    expect(ids(`export function Page() { return <button onClick={go}><Icon />{L('ui.skills.newSkill')}</button> }`)).toEqual(['Skills.Page.newSkill'])
    expect(ids(`function Skills() { return <input placeholder={L('ui.skills.search')} /> }`)).toEqual(['Skills.search'])
  })

  it('is what it calls when it says nothing of the app, never what is written on it', () => {
    expect(ids(`const Row = ({ a }) => <button onClick={() => openDm(a.id)}>{a.name}</button>`)).toEqual(['Skills.Row.openDm'])
    expect(ids(`const Row = () => <input onChange={(e) => patch({ name: e.target.value })} />`)).toEqual(['Skills.Row.patch_name'])
    expect(ids(`const Row = () => <button onClick={() => void call('saveRoutine', { id })}>{x}</button>`)).toEqual(['Skills.Row.call_saveRoutine'])
    expect(ids(`const Row = ({ dm }) => <button onClick={() => (dm ? navigate({ kind: 'x' }) : openDm())}>{x}</button>`)).toEqual(['Skills.Row.navigate_kind'])
    expect(ids(`const Row = ({ a }) => <button className="face face--big" >{a.name}</button>`)).toEqual(['Skills.Row.face'])
    // A note that shows now and then is not its name.
    expect(ids(`const Row = ({ a }) => <button onClick={open}>{a.name}{a.late && L('ui.skills.late')}</button>`)).toEqual(['Skills.Row.open'])
    expect(ids(`const Row = ({ a }) => <button onClick={open} title={a.late ? L('ui.skills.late') : undefined}>{a.name}</button>`)).toEqual(['Skills.Row.open'])
    expect(ids(`const Row = ({ a }) => <button onClick={flip}>{a ? L('ui.skills.hide') : L('ui.skills.show')}</button>`)).toEqual(['Skills.Row.hide'])
  })

  it('tells two alike apart, and a control inside another from it', () => {
    expect(ids(`const Row = () => <div onClick={open}><button>{L('ui.a.save')}</button><button>{L('ui.b.save')}</button></div>`)).toEqual(['Skills.Row.open', 'Skills.Row.save', 'Skills.Row.save~2'])
  })

  it('goes on the control without moving anything to another line, and what it was given wins', () => {
    const code = `const Row = (p) => (\n  <button\n    {...p}\n  >x</button>\n)`
    const out = named(code, controlsIn(code, 'Row.tsx'))
    expect(out).toContain('<button data-ui="Row.button"\n    {...p}')
    expect(out.split('\n')).toHaveLength(code.split('\n').length)
  })
})

describe('the controls of the window', () => {
  it('are named, each with a name of its own that is only letters of the code', () => {
    expect(all.length).toBeGreaterThan(1_500)
    expect(new Set(all.map((c) => c.id)).size).toBe(all.length)
    for (const c of all) expect(c.id).toMatch(/^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+){1,2}(~\d+)?$/)
  })

  it('leave no button out, and still parse', () => {
    for (const file of new Set(all.map((c) => c.file))) {
      const code = readFileSync(join(import.meta.dirname, '../src/renderer/src', file), 'utf8')
      const out = named(code, controlsIn(code, file))
      expect(parseSync(file, out, { lang: 'tsx' }).errors, file).toEqual([])
      const buttons = all.filter((c) => c.file === file && c.tag === 'button').length
      expect(out.match(/<button data-ui="/g)?.length ?? 0, file).toBe(buttons)
    }
  })

  it('shared by many screens say where they are', () => {
    const source = ['Pages', 'Select', 'ui', 'AccessPill', 'Harness'].map((f) => readFileSync(join(import.meta.dirname, `../src/renderer/src/components/${f}.tsx`), 'utf8')).join('\n')
    for (const name of NAMED_BY_USE) {
      const at = source.search(new RegExp(`export function ${name}\\b`))
      expect(at, name).toBeGreaterThan(-1)
      expect(source.slice(at, at + 1_200), name).toMatch(/'data-ui'|\.\.\.rest/)
    }
    expect(all.filter((c) => c.tag === 'Toggle').length).toBeGreaterThan(40)
  })
})
