// Trajetória: what a reply did, step by step, and the comments people leave on it.
//
// This module is the window's only door to the core's trajectory: its calls, and the small
// readings of the tree the page does on its own (children, counting, search). Nothing outside this
// file names a method or a field, so a change in src/shared/trajectory.ts stops here.
import type { TrajectoryNode, TrajectoryNote, TrajectoryNotesPage, TrajectoryNotesQuery, TrajectoryQuery, TrajectoryTree } from '../../shared/trajectory'
import { call } from './rpc'

export const loadTrajectory = (q: TrajectoryQuery): Promise<TrajectoryTree> => call('trajectory', q)
export const loadTrajectoryNode = (nodeId: string): Promise<{ node: TrajectoryNode; blob: string | null }> => call('trajectoryNode', { nodeId })
export const checkTrajectoryNode = (nodeId: string, checked: boolean): Promise<{ node: TrajectoryNode }> => call('trajectoryCheck', { nodeId, checked })
export const addTrajectoryNote = (nodeId: string, text: string): Promise<{ note: TrajectoryNote }> => call('trajectoryNoteAdd', { nodeId, text })
export const editTrajectoryNote = (noteId: string, text: string): Promise<{ note: TrajectoryNote }> => call('trajectoryNoteEdit', { noteId, text })
export const removeTrajectoryNote = (noteId: string): Promise<{ ok: true }> => call('trajectoryNoteDelete', { noteId })
export const loadTrajectoryNotes = (q: TrajectoryNotesQuery): Promise<TrajectoryNotesPage> => call('trajectoryNotes', q)
// Settings › Workspace › Trajectory: the database's size, deleting it, and exporting it as JSON (admins).
export const trajectoryStats = (): Promise<{ sizeBytes: number }> => call('trajectoryStats')
export const deleteTrajectory = (): Promise<{ sizeBytes: number }> => call('trajectoryDelete')
export const exportTrajectory = (): Promise<{ filename: string; content: string; sizeBytes: number }> => call('trajectoryExport')

// The nodes as a tree, in the order they happened: children by `seq`, roots first, and a node whose
// parent is on another page reads as a root (the page still makes sense from where it starts).
export function treeOf(nodes: TrajectoryNode[]): { roots: TrajectoryNode[]; children: Map<string, TrajectoryNode[]> } {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const children = new Map<string, TrajectoryNode[]>()
  const roots: TrajectoryNode[] = []
  for (const n of nodes) {
    const parent = n.parentId ? byId.get(n.parentId) : undefined
    if (!parent) {
      roots.push(n)
      continue
    }
    const list = children.get(parent.id)
    if (list) list.push(n)
    else children.set(parent.id, [n])
  }
  for (const list of children.values()) list.sort((a, b) => a.seq - b.seq)
  roots.sort((a, b) => a.seq - b.seq)
  return { roots, children }
}

// What the tree counts for its header: the steps and calls, the marked ones, the comments.
export function tally(nodes: TrajectoryNode[]): { steps: number; checked: number; notes: number } {
  let steps = 0
  let checked = 0
  let notes = 0
  for (const n of nodes) {
    if (n.kind === 'step' || n.kind === 'call') steps++
    if (n.checkedBy) checked++
    notes += n.noteCount
  }
  return { steps, checked, notes }
}

// Whether a node's own text matches what was typed in the search field.
export function matches(n: TrajectoryNode, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return [n.title, n.detail, n.tool, n.kind].some((t) => !!t && t.toLowerCase().includes(q))
}
