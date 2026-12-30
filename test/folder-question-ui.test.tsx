// What the menu of a folder in Documents does goes by the folder of now, the question before deleting it above all. An
// open menu keeps what it had when it opened, and someone else can rename the folder, put something in it, empty it or
// take it away before the person picks. The page, its menu, its question and the store are the real ones; only the
// server is simulated.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { noAccess } from '../src/shared/docs'
import type { Doc, DocFolder, DocsTree } from '../src/shared/docs'
import type { CoreEvent } from '../src/shared/rpc'
import type { Person } from '../src/shared/types'

// A promise settled from outside.
interface Deferred<T> {
  promise: Promise<T>
  reject: (error: Error) => void
  resolve: (value: T) => void
}
const deferred = <T,>(): Deferred<T> => {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, reject, resolve }
}

const dom = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
const { document, window } = dom
Object.assign(document, { oninput: null })
Object.assign(globalThis, {
  Element: window.Element,
  HTMLElement: window.HTMLElement,
  IS_REACT_ACT_ENVIRONMENT: true,
  Node: window.Node,
  document,
  localStorage: {
    getItem: () => null,
    removeItem: vi.fn<() => void>(),
    setItem: vi.fn<() => void>()
  },
  matchMedia: () => ({
    addEventListener: vi.fn<() => void>(),
    matches: false,
    removeEventListener: vi.fn<() => void>()
  }),
  requestAnimationFrame: vi.fn<() => number>(),
  window
})
Object.assign(window, {
  innerHeight: 800,
  innerWidth: 1200,
  tucano: { onNavigate: vi.fn<() => void>(), viewing: vi.fn<() => void>() }
})
// Where the menu opens.
Object.assign(window.HTMLElement.prototype, {
  getBoundingClientRect: () => ({ bottom: 0, height: 0, left: 0, width: 0 })
})

// What the server says on its own, what it answers about the documents, and what was asked of it.
let say: (event: CoreEvent) => void = vi.fn<(event: CoreEvent) => void>()
let opening: unknown
let documents: () => Promise<DocsTree>
const asked = vi.fn<(what: string, how?: unknown) => void>()
const DOES = new Set(['docFolderRemove', 'docFolderSave'])
vi.mock(import('../src/renderer/src/rpc'), async (original) => ({
  ...(await original()),
  call: vi.fn<(method: string, params?: unknown) => Promise<never>>(async (method, params) => {
    if (DOES.has(method)) {
      asked(method, params)
    }
    const answers = new Map<string, unknown>([
      ['docs', method === 'docs' && (await documents())],
      ['inbox', { approvals: [], questions: [] }],
      ['snapshot', opening]
    ])
    // Each other list the page reads is empty.
    return (answers.get(method) ?? []) as never
  }),
  connect: vi.fn<(apply: typeof say) => Promise<void>>(async (apply) => {
    say = apply
  }),
  disconnect: vi.fn<() => void>()
}))

const { createRoot } = await import('react-dom/client')
const { Dialogs } = await import('../src/renderer/src/components/Dialogs')
const { DocumentsView } = await import('../src/renderer/src/components/docs/Documents')
const store = await import('../src/renderer/src/store')

const ANA: Person = { about: '', id: 'ana', name: 'Ana', role: 'owner' }
const FINANCE: DocFolder = {
  access: { ...noAccess(), everyone: 'edit' },
  createdAt: 1,
  createdBy: 'person:ana',
  id: 'f1',
  name: 'Finance',
  needsApproval: false,
  parentId: null,
  privateTo: null,
  rule: ''
}
const INVOICES: DocFolder = {
  ...FINANCE,
  access: null,
  id: 'f2',
  name: 'Invoices',
  parentId: 'f1'
}
const MARCH: DocFolder = { ...INVOICES, id: 'f3', name: 'March' }
const IN_INVOICES: DocFolder = { ...MARCH, parentId: 'f2' }
const FILE: Doc = {
  catalogedAt: null,
  createdAt: 1,
  createdBy: 'person:ana',
  filing: null,
  folderId: 'f2',
  hash: '',
  id: 'd1',
  kind: 'text',
  name: 'notes.txt',
  officialVersion: null,
  origin: {},
  routineId: null,
  size: 1,
  status: null,
  statusAt: null,
  statusBy: null,
  statusNote: '',
  summary: '',
  trashedAt: null,
  updatedAt: 1,
  updatedBy: 'person:ana',
  version: 1
}
const treeOf = (folders: DocFolder[], docs: Doc[] = []): DocsTree => ({
  can: Object.fromEntries(folders.map((folder) => [folder.id, 'edit'])),
  dates: [],
  docs,
  folders,
  forAll: []
})
const EMPTY_FIRST = 'Empty the folder before deleting it.'

let root: Root
// The page of the folder Invoices, with its menu open.
const openMenu = async (tree: DocsTree): Promise<void> => {
  documents = async () => tree
  await store.start()
  // The page keeps what it read until it hears of a change: here, what the test before this one left.
  say({ type: 'docs' })
  store.navigate({ folder: 'f2', kind: 'documents' })
  await act(async () => {
    root.render(
      <>
        <DocumentsView />
        <Dialogs />
      </>
    )
  })
  await act(async () => {
    document.querySelector<HTMLButtonElement>('[aria-label="More folder options"]')!.click()
  })
}
// Someone else changes the documents, and the page hears of it and reads them again.
const change = async (answer: () => Promise<DocsTree>): Promise<void> => {
  documents = answer
  await act(async () => {
    say({ type: 'docs' })
  })
}
const button = (label: string): HTMLButtonElement | undefined => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === label)
const click = async (label: string): Promise<void> => {
  await act(async () => {
    button(label)!.click()
  })
}
// An item is picked before the page reads what changed.
const pickThen = async (label: string, settle: (answer: Deferred<DocsTree>) => void): Promise<void> => {
  const answer = deferred<DocsTree>()
  await openMenu(treeOf([FINANCE, INVOICES]))
  await change(async () => await answer.promise)
  await click(label)
  await act(async () => {
    settle(answer)
  })
}
const question = (): Element | null => document.querySelector('.modal')
const told = (): string[] =>
  store
    .getState()
    .toasts.filter((t) => t.leaving !== true)
    .map((t) => t.text)

beforeEach(() => {
  asked.mockClear()
  opening = {
    agents: [],
    approvals: [],
    artifacts: [],
    browsers: [],
    computers: [],
    connectors: [],
    conversations: [],
    inbox: { approvals: [], questions: [] },
    memories: [],
    messages: [],
    people: [ANA],
    routines: [],
    settings: { language: 'en', theme: 'system', workspaceName: 'Ana' },
    skills: [],
    you: 'ana'
  }
  root = createRoot(document.querySelector('#root')!)
})
afterEach(async () => {
  await act(async () => {
    // A question outlives the page it was asked on: one left open would show in the next test.
    button('Cancel')?.click()
  })
  await act(async () => {
    root.unmount()
  })
  for (const { id } of store.getState().toasts) {
    store.dismissToast(id)
  }
})

describe('when the folder changes with its menu open', () => {
  it('asks to delete it by its new name', async () => {
    await openMenu(treeOf([FINANCE, INVOICES]))
    // The old name can be another folder's by now: what goes is still the one the menu was opened on.
    await change(async () => treeOf([FINANCE, { ...INVOICES, name: 'Receipts' }, { ...MARCH, name: 'Invoices' }]))
    await click('Delete folder')
    expect(question()?.textContent).toContain('Delete the folder "Receipts"?')
    expect(question()?.textContent).not.toContain('Invoices')
    await act(async () => {
      question()!.querySelector<HTMLButtonElement>('.btn--danger')!.click()
    })
    expect(asked.mock.calls).toStrictEqual([['docFolderRemove', { id: 'f2' }]])
  })

  it.each([
    { tree: treeOf([FINANCE, INVOICES], [FILE]), what: 'a file' },
    { tree: treeOf([FINANCE, INVOICES, IN_INVOICES]), what: 'a folder' }
  ])('asks to empty it first once it has $what', async ({ tree }) => {
    await openMenu(treeOf([FINANCE, INVOICES]))
    await change(async () => tree)
    await click('Delete folder')
    expect(question()).toBeNull()
    expect(told()).toStrictEqual([EMPTY_FIRST])
  })

  it.each([
    { tree: treeOf([FINANCE, INVOICES], [FILE]), what: 'file' },
    { tree: treeOf([FINANCE, INVOICES, IN_INVOICES]), what: 'folder' }
  ])('asks to delete it once its only $what left', async ({ tree }) => {
    await openMenu(tree)
    await change(async () => treeOf([FINANCE, INVOICES]))
    await click('Delete folder')
    expect(question()?.textContent).toContain('Delete the folder "Invoices"?')
    expect(told()).toStrictEqual([])
  })

  it('opens to rename with its new name', async () => {
    await openMenu(treeOf([FINANCE, INVOICES]))
    await change(async () => treeOf([FINANCE, { ...INVOICES, name: 'Receipts' }]))
    await click('Rename folder')
    expect(question()?.querySelector('input')?.value).toBe('Receipts')
  })
})

describe('when approval changes with the menu open', () => {
  const ASKING = { ...INVOICES, needsApproval: true }

  it('does what the menu said, also when someone else just did it', async () => {
    await openMenu(treeOf([FINANCE, INVOICES]))
    await change(async () => treeOf([FINANCE, ASKING]))
    await click('Ask for approval in this folder')
    expect(asked.mock.calls).toStrictEqual([['docFolderSave', { id: 'f2', name: 'Invoices', needsApproval: true, parentId: 'f1', rule: '' }]])
  })

  it('keeps the name, the place and the rule that someone else just gave it', async () => {
    await openMenu(treeOf([FINANCE, MARCH, INVOICES]))
    await change(async () => treeOf([FINANCE, MARCH, { ...INVOICES, name: 'Receipts', parentId: 'f3', rule: 'One a month.' }]))
    await click('Ask for approval in this folder')
    expect(asked.mock.calls).toStrictEqual([['docFolderSave', { id: 'f2', name: 'Receipts', needsApproval: true, parentId: 'f3', rule: 'One a month.' }]])
  })

  it("doesn't say that it stopped once the folder above asks", async () => {
    await openMenu(treeOf([FINANCE, ASKING]))
    await change(async () => treeOf([{ ...FINANCE, needsApproval: true }, ASKING]))
    await click('Stop asking for approval')
    expect(asked.mock.calls).toStrictEqual([['docFolderSave', { id: 'f2', name: 'Invoices', needsApproval: false, parentId: 'f1', rule: '' }]])
    expect(told()).toStrictEqual([])
  })
})

describe('when approval is picked and there is nothing to change anymore', () => {
  it.each([
    { said: [], settle: ({ resolve }: Deferred<DocsTree>) => resolve(treeOf([FINANCE])), what: 'the folder is gone' },
    { said: ["I couldn't change that. The server didn't answer."], settle: ({ reject }: Deferred<DocsTree>) => reject(new Error("The server didn't answer.")), what: "the documents can't be read" }
  ])('saves nothing when $what', async ({ said, settle }) => {
    await pickThen('Ask for approval in this folder', settle)
    expect(asked).not.toHaveBeenCalled()
    expect(told()).toStrictEqual(said)
  })
})

describe('when the person can only read it by now', () => {
  it.each(['Rename folder', 'Delete folder', 'Ask for approval in this folder'])('%s says so, and does nothing', async (label) => {
    await pickThen(label, ({ resolve }) => {
      resolve({ ...treeOf([FINANCE, INVOICES]), can: { f1: 'view', f2: 'view' } })
    })
    expect(question()).toBeNull()
    expect(asked).not.toHaveBeenCalled()
    expect(told()).toStrictEqual(['You can only read this folder.'])
  })
})

const openMore = async (): Promise<void> => {
  await act(async () => {
    document.querySelector<HTMLButtonElement>('[aria-label="More folder options"]')!.click()
  })
}
describe('when two items are picked while the page still reads', () => {
  it.each([
    {
      meanwhile: async () => {
        store.navigate({ kind: 'documents' })
      },
      what: 'the person left the page'
    },
    {
      meanwhile: async () => {
        await openMore()
        await click('Rename folder')
      },
      what: 'they asked to rename it'
    }
  ])('still asks for approval, though $what', async ({ meanwhile }) => {
    const answer = deferred<DocsTree>()
    await openMenu(treeOf([FINANCE, INVOICES]))
    await change(async () => await answer.promise)
    await click('Ask for approval in this folder')
    await act(meanwhile)
    await act(async () => {
      answer.resolve(treeOf([FINANCE, INVOICES]))
    })
    expect(asked.mock.calls).toStrictEqual([['docFolderSave', { id: 'f2', name: 'Invoices', needsApproval: true, parentId: 'f1', rule: '' }]])
  })

  it('opens nothing over the one of who sees the folder', async () => {
    const answer = deferred<DocsTree>()
    await openMenu(treeOf([FINANCE, INVOICES]))
    await change(async () => await answer.promise)
    await click('Rename folder')
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[title="Who sees this folder"]')!.click()
    })
    await act(async () => {
      answer.resolve(treeOf([FINANCE, INVOICES]))
    })
    expect(document.querySelectorAll('.modal')).toHaveLength(1)
    expect(question()?.textContent).toContain('Who gets into Invoices')
  })

  it('opens only the window of the last one', async () => {
    const answer = deferred<DocsTree>()
    await openMenu(treeOf([FINANCE, INVOICES]))
    await change(async () => await answer.promise)
    await click('Delete folder')
    await openMore()
    await click('Rename folder')
    await act(async () => {
      answer.resolve(treeOf([FINANCE, INVOICES]))
    })
    expect(document.querySelectorAll('.modal')).toHaveLength(1)
    expect(question()?.querySelector('input')?.value).toBe('Invoices')
  })
})

// The menu of the folder is open and something in it changed: what is picked waits for the answer.
const pickWaiting = async (label: string, docs: Doc[] = []): Promise<(now?: DocsTree) => Promise<void>> => {
  const tree = treeOf([FINANCE, INVOICES], docs)
  const answer = deferred<DocsTree>()
  await openMenu(tree)
  await change(async () => await answer.promise)
  await click(label)
  return async (now = tree) => {
    await act(async () => {
      answer.resolve(now)
    })
  }
}
const READ_ONLY: DocsTree = { ...treeOf([FINANCE, INVOICES]), can: { f1: 'view', f2: 'view' } }
const leave = async (): Promise<void> => {
  await act(async () => {
    store.navigate({ kind: 'documents' })
  })
}

describe('when something else is done while the page still reads', () => {
  it('still opens to rename the folder once a file went to the trash', async () => {
    const finish = await pickWaiting('Rename folder', [FILE])
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[aria-label="More options"]')!.click()
    })
    await click('Send to the trash')
    await finish()
    expect(question()?.querySelector('input')?.value).toBe('Invoices')
  })

  it('still opens to rename the folder once a search in it changed', async () => {
    const finish = await pickWaiting('Rename folder')
    for (const words of ['how much?', 'how many?']) {
      await act(async () => {
        const box = document.querySelector<HTMLInputElement>('.dc-search input')!
        // linkedom gives a field without a type none, and React hears only a text one.
        box.setAttribute('type', 'text')
        Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(box, words)
        box.dispatchEvent(new window.Event('input', { bubbles: true }))
      })
    }
    await finish()
    expect(question()?.querySelector('input')?.value).toBe('Invoices')
  })

  it('says on another page that the folder it was to ask for is gone', async () => {
    const finish = await pickWaiting('Ask for approval in this folder')
    await leave()
    await finish(treeOf([FINANCE]))
    expect(asked).not.toHaveBeenCalled()
    expect(told()).toStrictEqual(["That file or folder isn't here anymore, or you don't have access to it."])
  })

  it.each([
    { now: READ_ONLY, what: 'the person can only read the folder' },
    { now: treeOf([FINANCE]), what: 'the folder is gone' }
  ])('says nothing on another page of a window that was not to open, once $what', async ({ now }) => {
    const finish = await pickWaiting('Rename folder')
    await leave()
    await finish(now)
    expect(told()).toStrictEqual([])
  })
})

describe('when the folder leaves with its menu open', () => {
  it('closes the menu with the page', async () => {
    await openMenu(treeOf([FINANCE, INVOICES]))
    await change(async () => treeOf([FINANCE]))
    expect(button('Delete folder')).toBeUndefined()
  })
})

describe('when it is picked while the page still reads the change', () => {
  it('asks by the new name', async () => {
    await pickThen('Delete folder', ({ resolve }) => {
      resolve(treeOf([FINANCE, { ...INVOICES, name: 'Receipts' }]))
    })
    expect(question()?.textContent).toContain('Delete the folder "Receipts"?')
  })

  it('asks nothing about a folder that is gone', async () => {
    await pickThen('Delete folder', ({ resolve }) => {
      resolve(treeOf([FINANCE]))
    })
    expect(question()).toBeNull()
    expect(told()).toStrictEqual([])
  })

  it('asks nothing once the person left the page and came back', async () => {
    const answer = deferred<DocsTree>()
    await openMenu(treeOf([FINANCE, INVOICES]))
    await change(async () => await answer.promise)
    await click('Delete folder')
    for (const folder of ['f1', 'f2']) {
      await act(async () => {
        store.navigate({ folder, kind: 'documents' })
      })
    }
    await act(async () => {
      answer.resolve(treeOf([FINANCE, INVOICES]))
    })
    expect(question()).toBeNull()
  })

  it('asks nothing once the person left the page', async () => {
    await pickThen('Delete folder', ({ resolve }) => {
      store.navigate({ folder: 'f1', kind: 'documents' })
      resolve(treeOf([FINANCE, INVOICES]))
    })
    expect(question()).toBeNull()
  })

  it('opens to rename with the new name', async () => {
    await pickThen('Rename folder', ({ resolve }) => {
      resolve(treeOf([FINANCE, { ...INVOICES, name: 'Receipts' }]))
    })
    expect(question()?.querySelector('input')?.value).toBe('Receipts')
  })

  it("asks nothing when the documents can't be read, and says so", async () => {
    await pickThen('Delete folder', ({ reject }) => {
      reject(new Error("The server didn't answer."))
    })
    expect(question()).toBeNull()
    expect(told()).toStrictEqual(["I couldn't delete the folder. The server didn't answer."])
  })

  it("opens nothing to rename when the documents can't be read, and says so", async () => {
    await pickThen('Rename folder', ({ reject }) => {
      reject(new Error("The server didn't answer."))
    })
    expect(question()).toBeNull()
    expect(told()).toStrictEqual(["I couldn't open your documents. The server didn't answer."])
  })
})

describe('once the window to rename it is open', () => {
  const give = async (): Promise<void> => {
    await act(async () => {
      question()!
        .querySelector('form')!
        .dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }))
    })
  }

  // The change was heard, and the page doesn't have it yet when the person saves.
  const giveWhileReading = async (now: DocsTree): Promise<void> => {
    const answer = deferred<DocsTree>()
    await openMenu(treeOf([FINANCE, MARCH, INVOICES]))
    await click('Rename folder')
    await change(async () => await answer.promise)
    await give()
    expect(asked).not.toHaveBeenCalled()
    await act(async () => {
      answer.resolve(now)
    })
  }

  it('saves the place and the rule that someone else gave it meanwhile', async () => {
    await giveWhileReading(treeOf([FINANCE, MARCH, { ...INVOICES, parentId: 'f3', rule: 'One a month.' }]))
    expect(asked.mock.calls).toStrictEqual([['docFolderSave', { id: 'f2', name: 'Invoices', parentId: 'f3', rule: 'One a month.' }]])
  })

  it('saves nothing when someone else deleted it meanwhile', async () => {
    await giveWhileReading(treeOf([FINANCE, MARCH]))
    expect(asked).not.toHaveBeenCalled()
  })
})

describe('once the question is open', () => {
  it('stays as the person read it', async () => {
    await openMenu(treeOf([FINANCE, INVOICES]))
    await click('Delete folder')
    await change(async () => treeOf([FINANCE, { ...INVOICES, name: 'Receipts' }], [FILE]))
    expect(question()?.textContent).toContain('Delete the folder "Invoices"?')
  })
})
