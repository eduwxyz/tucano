import type { Plugin } from 'vite'
export interface Control {
  id: string // its name: Skills.newSkill
  message?: string // the catalog's id of what it says, when it says one
  tag: string
  at: number // where its tag's name ends in the source
}
export const VIRTUAL: string
export const NAMED_BY_USE: ReadonlySet<string>
export function controlsIn(code: string, file: string): Control[]
export function named(code: string, controls: Control[]): string
export function allControls(): (Control & { file: string })[]
export function nameControls(): Plugin
export function controlList(): Plugin
