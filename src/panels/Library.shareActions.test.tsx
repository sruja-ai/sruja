import { loadSaved, saveSaved } from '../io/storage.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'
import { firebaseAuth, firebaseAuthIs } from '../io/firebaseAuth.ts'
import { shareFetchIs, shareServiceIs } from '../io/share.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { useProviders } from '../io/files/providers.ts'
import type { FileProvider } from '../io/files/types.ts'
import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { panelTest, type Control } from '../testing/panelTest.ts'
import { useDirectorySearch } from '../state/directorySearch.ts'
import { useUi } from '../state/ui.ts'
import { Library } from './Library.tsx'

vi.mock('react/jsx-dev-runtime', { spy: true })
// The count has its own hooks, which join the rendered tree asynchronously.
vi.mock('./NeedsAttention.tsx', () => ({ NeedsAttentionCount: () => null }))
// The same for the reviews that wait for this person, which a build with VITE_VERSION_REVIEW=1 adds to the Library:
// hookSlots.ts keeps hooks by call order, so the hooks of a part that arrives after the first draw move those after it.
vi.mock('./WaitingReviews.tsx', () => ({ WaitingReviews: () => null }))
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  ...(await import('../testing/panelTest.ts')).panelReactHooks(() => panel.slots(), { ref: true, callback: true }),
}))

const panel = panelTest(() => renderToStaticMarkup(<Library />))
const { draw, click } = panel

vi.mock('@xyflow/react', async (original) => ({
  ...(await original<typeof import('@xyflow/react')>()), useReactFlow: () => ({}),
}))

const originalAuth = firebaseAuth()
const service = 'https://share.example'
const teamId = 'abcdefghijklmnop'
const publicId = 'bbcdefghijklmnop'
const expiresAt = '2027-04-01T00:00:00.000Z'
const writeText = vi.fn<(text: string) => Promise<void>>()
const request = vi.fn<typeof fetch>(async (url) => {
  const path = new URL(String(url)).pathname
  if (path === '/me/shares') return Response.json({ shares: [
    { id: teamId, mode: 'team', title: 'Shared orders', expiresAt, updatedAt: expiresAt },
    { id: publicId, mode: 'link', title: '', expiresAt, updatedAt: expiresAt },
  ] })
  if (path === '/me/watching') return Response.json({ watching: [] })
  throw new Error(`Unexpected request ${path}`)
})

beforeEach(() => {
  panel.reset()
  writeText.mockReset().mockResolvedValue(undefined)
  shareServiceIs('')
  shareFetchIs(request)
  firebaseAuthIs({ ...originalAuth, available: false })
  useProviders([])
  useDiagrams.setState(createDiagramsState(), true)
  useUi.setState({ library: true, linkSettings: null, viewOnly: false })
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  vi.stubGlobal('window', { location: { href: 'https://sruja.test/?diagram=private&system=local&view=compact' } })
  vi.stubGlobal('HTMLElement', class {})
  vi.stubGlobal('document', Object.assign(new EventTarget(), { activeElement: null, querySelector: () => null }))
})

afterEach(() => {
  panel.dispose()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  firebaseAuthIs(originalAuth)
  shareServiceIs(null)
  shareFetchIs(fetch)
  useProviders(null)
})

it('copies a team link without local routing and opens settings for an anyone link', async () => {
  // The drawn hooks keep their order only while the same parts are on show, so the directory is there from the start.
  useDirectorySearch.getState().keepFor({ uid: 'owner', email: null, hd: 'example.com' })
  firebaseAuthIs({
    ...originalAuth, available: true,
    current: () => ({ uid: 'owner', email: null, hd: 'example.com' }),
    idToken: async () => 'token', whenChanged: () => () => {},
  })
  shareServiceIs(service)
  draw()
  await vi.waitFor(() => expect(draw()).toContain('Shared orders'))

  click('Shared orders')
  expect(writeText).toHaveBeenCalledExactlyOnceWith(`https://sruja.test/?view=compact#s=${teamId}`)
  expect(useUi.getState().linkSettings).toBeNull()
  click(publicId)
  expect(useUi.getState().linkSettings).toEqual({
    id: publicId, mode: 'link', title: publicId, expiresAt,
  })
  expect(writeText).toHaveBeenCalledOnce()
})

type FileInput = {
  ref: { current: { click: () => void } | null }
  onChange: (event: { target: { files: File[] | null; value: string } }) => void
}

function fileInput() {
  const entry = vi.mocked(jsxDEV).mock.calls.find(([tag, props]) => tag === 'input' && (props as { type?: string }).type === 'file')
  if (!entry) throw new Error('Missing file picker')
  return entry[1] as FileInput
}

it('keeps the Library open when the browser picker is canceled and imports a subsequent choice', () => {
  const load = vi.spyOn(useDiagrams.getState(), 'importFile').mockResolvedValue(true)
  const chooseFile = vi.fn()
  draw()
  fileInput().ref.current = { click: chooseFile }
  click('Open a file…')
  expect(chooseFile).toHaveBeenCalledOnce()
  fileInput().onChange({ target: { files: null, value: '' } })
  expect(useUi.getState().library).toBe(true)
  expect(load).not.toHaveBeenCalled()

  const file = new File(['{}'], 'orders.json', { type: 'application/json' })
  const target = { files: [file], value: file.name }
  fileInput().onChange({ target })
  expect(load).toHaveBeenCalledExactlyOnceWith(file)
  expect(target.value).toBe('')
  expect(draw()).toBe('')
})

it.each([
  ['local', 'Open a file…'],
  ['drive', 'Open from Google Drive…'],
] as const)('opens a file using the %s provider and dismisses the Library', (id, name) => {
  const provider: FileProvider = {
    id, label: id === 'drive' ? 'Google Drive' : 'This computer', available: () => true,
    open: async () => ({ ok: false, problem: 'cancelled' }),
    save: async () => ({ ok: false, problem: 'cancelled' }),
    saveAs: async () => ({ ok: false, problem: 'cancelled' }),
  }
  useProviders([provider])
  const open = vi.spyOn(useDiagrams.getState(), 'openRemote').mockResolvedValue(true)
  draw()
  expect(click(name)).toBe('')
  expect(open).toHaveBeenCalledExactlyOnceWith(id)
})

it('can close and reopen the New options before creating with the current packs', () => {
  const create = vi.spyOn(useDiagrams.getState(), 'create').mockResolvedValue(undefined)
  draw()
  expect(click('New with the same packs')).toContain('aria-expanded="true"')
  expect(click('New with the same packs')).toContain('aria-expanded="false"')
  expect(create).not.toHaveBeenCalled()
  click('New with the same packs')
  const choices = vi.mocked(jsxDEV).mock.calls.filter(([tag, props]) =>
    tag === 'button' && (props as Control).children === 'New with the same packs')
  const choice = choices[0]?.[1] as Control | undefined
  if (!choice) throw new Error('Missing same-packs action')
  choice.onClick()
  expect(draw()).toBe('')
  expect(create).toHaveBeenCalledExactlyOnceWith(undefined, true)
})

function localRow() {
  useDiagrams.setState({ id: 'other', listing: [{ id: 'orders', name: 'Orders', savedAt: 1 }] })
  draw()
  click('Actions for Orders')
}

it('keeps a diagram when deletion is canceled and removes it only after confirmation', () => {
  const remove = vi.spyOn(useDiagrams.getState(), 'remove').mockResolvedValue(undefined)
  localRow()
  expect(click('Delete')).toContain('Delete “Orders”?')
  expect(click('Keep')).toContain('Actions for Orders')
  expect(remove).not.toHaveBeenCalled()
  click('Actions for Orders')
  click('Delete')
  expect(click('Delete')).toBe('')
  expect(remove).toHaveBeenCalledExactlyOnceWith('orders')
})

it.each([
  { name: '  Fulfillment  ', renameTo: 'Fulfillment' },
  { name: '  ', renameTo: null },
  { name: 'Orders', renameTo: null },
  { name: 'Draft', renameTo: null, cancel: true },
])('handles a rename of "$name" when the editor loses focus', ({ name, renameTo, cancel }) => {
  const rename = vi.spyOn(useDiagrams.getState(), 'rename').mockReturnValue(true)
  localRow()
  expect(click('Rename')).toContain('New name for Orders')
  const entry = vi.mocked(jsxDEV).mock.calls.find(([tag, props]) =>
    tag === 'input' && (props as Control)['aria-label'] === 'New name for Orders')
  if (!entry) throw new Error('Missing rename input')
  const control = entry[1] as {
    onBlur: (event: { target: { value: string } }) => void
    onKeyDown: (event: { key: string; currentTarget: { value: string; blur: () => void }; stopPropagation: () => void; preventDefault: () => void }) => void
  }
  const blur = () => control.onBlur({ target: { value: name } })
  const stopPropagation = vi.fn()
  const preventDefault = vi.fn()
  control.onKeyDown({ key: 'Tab', currentTarget: { value: name, blur }, stopPropagation, preventDefault })
  expect(stopPropagation).not.toHaveBeenCalled()
  expect(preventDefault).not.toHaveBeenCalled()
  if (cancel) {
    control.onKeyDown({ key: 'Escape', currentTarget: { value: name, blur }, stopPropagation, preventDefault })
    expect(preventDefault).toHaveBeenCalledOnce()
    blur()
    expect(draw()).toContain('Actions for Orders')
    expect(rename).not.toHaveBeenCalled()
    return
  }
  control.onKeyDown({ key: 'Enter', currentTarget: { value: name, blur }, stopPropagation, preventDefault })
  expect(preventDefault).toHaveBeenCalledOnce()
  blur()
  expect(draw()).toContain('Actions for Orders')
  if (renameTo) expect(rename).toHaveBeenCalledExactlyOnceWith(renameTo, 'orders')
  else expect(rename).not.toHaveBeenCalled()
})

it('keeps a newer name from another tab when the box is left with a taken name it has already saved', () => {
  const data = new Map<string, string>()
  const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value), removeItem: (key: string) => void data.delete(key) }
  useDiagramStorage(storage)
  const diagrams = (name: string) => savedWith(
    [stored('top', 'Orders', [node('api', 'service')], { systemId: 'shop' }), stored('inside', name, [], { systemId: 'shop', parent: { diagramId: 'top', blockId: 'api' } })],
    { systems: { shop: systemRecord('shop', 'Orders', 'top') }, open: 'top' },
  )
  const nameKept = () => loadSaved(storage).saved?.diagrams.find((diagram) => diagram.id === 'inside')?.name
  saveSaved(diagrams('Billing'), storage)
  useDiagrams.setState({ listing: [{ id: 'top', name: 'Orders', savedAt: 1 }, { id: 'inside', name: 'Billing', savedAt: 1 }] })
  draw()
  click('Actions for Billing')
  click('Rename')
  const leave = (focusStays: boolean) => {
    const entry = vi.mocked(jsxDEV).mock.calls.find(([tag, props]) => tag === 'input' && (props as { id?: string }).id === 'library-rename-inside')
    if (!entry) throw new Error('Missing rename input')
    const field = { value: 'Orders', ownerDocument: { activeElement: null as unknown } }
    if (focusStays) field.ownerDocument.activeElement = field
    ;(entry[1] as { onBlur: (event: object) => void }).onBlur({ target: field, nativeEvent: { target: field } })
    draw()
  }
  leave(true)
  expect(nameKept()).toBe('Orders (2)')
  saveSaved(diagrams('From the other tab'), storage)
  leave(false)
  expect(nameKept()).toBe('From the other tab')
})

function libraryRenameStorage(initialName: string, openId = 'top') {
  const data = new Map<string, string>()
  const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value), removeItem: (key: string) => void data.delete(key) }
  const diagrams = (name: string) => savedWith(
    [stored('top', 'Orders', [node('api', 'service')], { systemId: 'shop' }), stored('inside', name, [], { systemId: 'shop', parent: { diagramId: 'top', blockId: 'api' } })],
    { systems: { shop: systemRecord('shop', 'Orders', 'top') }, open: openId },
  )
  const nameKept = () => loadSaved(storage).saved?.diagrams.find((diagram) => diagram.id === 'inside')?.name
  const start = () => {
    saveSaved(diagrams(initialName), storage)
    useDiagrams.setState({ id: openId, listing: [{ id: 'top', name: 'Orders', savedAt: 1 }, { id: 'inside', name: initialName, savedAt: 1 }] })
    draw()
    click(`Actions for ${initialName}`)
    click('Rename')
  }
  const input = () => {
    const entry = vi.mocked(jsxDEV).mock.calls.findLast(([tag, props]) => tag === 'input' && (props as { id?: string }).id === 'library-rename-inside')
    if (!entry) throw new Error('Missing rename input')
    return entry[1] as {
      onBlur: (event: object) => void
      onKeyDown: (event: { key: string; currentTarget: { value: string }; stopPropagation: () => void; preventDefault: () => void }) => void
    }
  }
  const blurKeepingFocus = (value: string) => {
    const field = { value, ownerDocument: { activeElement: null as unknown } }
    field.ownerDocument.activeElement = field
    input().onBlur({ target: field, nativeEvent: { target: field } })
    draw()
  }
  const pressEscape = (value: string) => {
    input().onKeyDown({ key: 'Escape', currentTarget: { value }, stopPropagation: vi.fn(), preventDefault: vi.fn() })
    input().onBlur({ target: { value } })
    draw()
  }
  return { storage, diagrams, nameKept, start, blurKeepingFocus, pressEscape }
}

it('restores the opening name on Escape after a tab switch saved a typed name, including a taken one', () => {
  const plain = libraryRenameStorage('Billing')
  useDiagramStorage(plain.storage)
  plain.start()
  plain.blurKeepingFocus('Draft')
  expect(plain.nameKept()).toBe('Draft')
  plain.pressEscape('Draft and more')
  expect(plain.nameKept()).toBe('Billing')

  panel.reset()
  const taken = libraryRenameStorage('Billing')
  useDiagramStorage(taken.storage)
  taken.start()
  taken.blurKeepingFocus('Orders')
  expect(taken.nameKept()).toBe('Orders (2)')
  taken.pressEscape('Orders and more')
  expect(taken.nameKept()).toBe('Billing')
})

it('keeps a newer name from another tab on Escape after a tab switch saved a typed name', () => {
  const { storage, diagrams, nameKept, start, blurKeepingFocus, pressEscape } = libraryRenameStorage('Billing')
  useDiagramStorage(storage)
  start()
  blurKeepingFocus('Draft')
  expect(nameKept()).toBe('Draft')
  saveSaved(diagrams('From the other tab'), storage)
  pressEscape('Draft and more')
  expect(nameKept()).toBe('From the other tab')
})

it('does not recreate a diagram on Escape when another tab deleted it after a tab switch', () => {
  const { storage, nameKept, start, blurKeepingFocus, pressEscape } = libraryRenameStorage('Billing')
  useDiagramStorage(storage)
  start()
  blurKeepingFocus('Draft')
  saveSaved(savedWith([stored('top', 'Orders', [node('api', 'service')], { systemId: 'shop' })], { systems: { shop: systemRecord('shop', 'Orders', 'top') }, open: 'top' }), storage)
  pressEscape('Draft and more')
  expect(nameKept()).toBeUndefined()
})

function libraryUntitledSystemRename() {
  const data = new Map<string, string>()
  const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value), removeItem: (key: string) => void data.delete(key) }
  const diagrams = (diagramName: string, systemName: string) => savedWith(
    [stored('root', diagramName, [], { systemId: 'sys' })],
    { systems: { sys: systemRecord('sys', systemName, 'root') }, open: 'root' },
  )
  const namesKept = () => {
    const saved = loadSaved(storage).saved
    return {
      diagram: saved?.diagrams.find((diagram) => diagram.id === 'root')?.name,
      system: saved?.systems.sys?.name,
    }
  }
  const start = () => {
    saveSaved(diagrams('Untitled diagram', 'Untitled system'), storage)
    useDiagrams.setState({ id: 'root', name: 'Untitled diagram', listing: [{ id: 'root', name: 'Untitled diagram', savedAt: 1 }] })
    draw()
    click('Actions for Untitled diagram')
    click('Rename')
  }
  const input = () => {
    const entry = vi.mocked(jsxDEV).mock.calls.findLast(([tag, props]) => tag === 'input' && (props as { id?: string }).id === 'library-rename-root')
    if (!entry) throw new Error('Missing rename input')
    return entry[1] as {
      onBlur: (event: object) => void
      onKeyDown: (event: { key: string; currentTarget: { value: string }; stopPropagation: () => void; preventDefault: () => void }) => void
    }
  }
  const blurKeepingFocus = (value: string) => {
    const field = { value, ownerDocument: { activeElement: null as unknown } }
    field.ownerDocument.activeElement = field
    input().onBlur({ target: field, nativeEvent: { target: field } })
    draw()
  }
  const pressEscape = (value: string) => {
    input().onKeyDown({ key: 'Escape', currentTarget: { value }, stopPropagation: vi.fn(), preventDefault: vi.fn() })
    input().onBlur({ target: { value } })
    draw()
  }
  return { storage, diagrams, namesKept, start, blurKeepingFocus, pressEscape }
}

it('restores an untitled system name on Escape after a tab switch renamed its root diagram', () => {
  const one = libraryUntitledSystemRename()
  useDiagramStorage(one.storage)
  one.start()
  one.blurKeepingFocus('Draft')
  expect(one.namesKept()).toEqual({ diagram: 'Draft', system: 'Draft' })
  one.pressEscape('Draft and more')
  expect(one.namesKept()).toEqual({ diagram: 'Untitled diagram', system: 'Untitled system' })
})

it('keeps a newer system name on Escape when another tab renamed the system after the switch', () => {
  const one = libraryUntitledSystemRename()
  useDiagramStorage(one.storage)
  one.start()
  one.blurKeepingFocus('Draft')
  expect(one.namesKept()).toEqual({ diagram: 'Draft', system: 'Draft' })
  saveSaved(one.diagrams('Draft', 'Team system'), one.storage)
  one.pressEscape('Draft and more')
  expect(one.namesKept()).toEqual({ diagram: 'Untitled diagram', system: 'Team system' })
})

it('restores the newer name from another tab on Escape after a second switch overwrote it', () => {
  const { storage, diagrams, nameKept, start, blurKeepingFocus, pressEscape } = libraryRenameStorage('Billing')
  useDiagramStorage(storage)
  start()
  blurKeepingFocus('Draft')
  expect(nameKept()).toBe('Draft')
  saveSaved(diagrams('Theirs'), storage)
  blurKeepingFocus('Draft two')
  expect(nameKept()).toBe('Draft two')
  pressEscape('Draft two')
  expect(nameKept()).toBe('Theirs')
})

it('tries a name that could not be stored again when the open box is left again', () => {
  const rename = vi.spyOn(useDiagrams.getState(), 'rename').mockReturnValueOnce(false).mockReturnValue(true)
  localRow()
  click('Rename')
  for (let left = 0; left < 3; left += 1) {
    const entry = vi.mocked(jsxDEV).mock.calls.find(([tag, props]) => tag === 'input' && (props as { id?: string }).id === 'library-rename-orders')
    if (!entry) throw new Error('Missing rename input')
    const field = { value: 'Billing', ownerDocument: { activeElement: null as unknown } }
    field.ownerDocument.activeElement = field
    ;(entry[1] as { onBlur: (event: object) => void }).onBlur({ target: field, nativeEvent: { target: field } })
    draw()
  }
  expect(rename.mock.calls).toEqual([['Billing', 'orders'], ['Billing', 'orders']])
})

it('uses Escape to dismiss the row menu before dismissing the Library', () => {
  localRow()
  const event = { key: 'Escape', stopPropagation: vi.fn(), preventDefault: vi.fn() }
  const handlers = vi.mocked(jsxDEV).mock.calls
    .filter(([tag]) => tag === 'div')
    .map(([, props]) => props as { role?: string; onKeyDown?: (pressed: typeof event) => void })
  const dialog = handlers.find((props) => props.role === 'dialog')
  const row = handlers.find((props) => props.role !== 'dialog' && props.onKeyDown)
  if (!row?.onKeyDown || !dialog?.onKeyDown) throw new Error('Missing Library keyboard controls')
  row.onKeyDown(event)
  expect(event.stopPropagation).toHaveBeenCalledOnce()
  expect(draw()).not.toContain('role="menu"')
  expect(useUi.getState().library).toBe(true)
  dialog.onKeyDown(event)
  expect(draw()).toBe('')
})

it.each(['overview', 'sketch'] as const)('duplicates the %s with its expected scope', async (kind) => {
  const entries = new Map<string, string>()
  const storage = {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => void entries.set(key, value),
    removeItem: (key: string) => void entries.delete(key),
  }
  const overview = stored('orders', 'Orders', [{ ...node('api', 'service'), opens: 'detail' }], { systemId: 'shop' })
  const detail = stored('detail', 'Order API', [], { systemId: 'shop', parent: { diagramId: overview.id, blockId: 'api' } })
  const sketch = stored('sketch', 'Sketch', [node('draft', 'service')])
  const selected = kind === 'overview' ? overview : sketch
  saveSaved(savedWith([overview, detail, sketch], {
    open: selected.id, systems: { shop: systemRecord('shop', 'Orders system', overview.id) },
  }), storage)
  useDiagramStorage(storage)
  useDiagram.setState({ ...createInitialState(), model: selected.model }, true)
  useDiagrams.setState({
    ...createDiagramsState(), id: selected.id, name: selected.name,
    listing: [overview, detail, sketch].map(({ id, name, savedAt }) => ({ id, name, savedAt })),
  }, true)

  draw()
  click(`Actions for ${selected.name}`)
  expect(click(kind === 'overview' ? 'Duplicate system' : 'Duplicate')).toBe('')
  await vi.waitFor(() => expect(useDiagrams.getState().id).not.toBe(selected.id))
  const saved = loadSaved(storage).saved
  const copy = saved?.diagrams.find((candidate) => candidate.id === saved.open)
  expect(copy?.id).toBeDefined()
  expect(copy?.id).not.toBe(selected.id)
  if (kind === 'overview') {
    expect(copy?.systemId).not.toBe(overview.systemId)
    const children = saved?.diagrams.filter((candidate) => candidate.parent?.diagramId === copy?.id)
    expect(children?.map((child) => child.name)).toEqual(['Order API'])
    expect(children?.[0]?.id).not.toBe(detail.id)
  } else {
    expect(copy?.model.nodes.map((block) => block.id)).toEqual(['draft'])
    expect(saved?.diagrams).toHaveLength(4)
    expect(Object.keys(saved?.systems ?? {})).toEqual(['shop'])
  }
})
