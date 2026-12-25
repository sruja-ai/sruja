import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { MapTreeRow } from './MapTreeRow.tsx'
import { MapPanel } from './MapPanel.tsx'
import { saveSaved } from '../io/storage.ts'
import { useDiagramStorage } from '../state/diagrams.ts'
import { useUi } from '../state/ui.ts'
import { node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'

// Keep React's renderer and hooks. Capture the event handlers it would attach in a browser.
vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

function control(className: string, text?: string) {
  const props = vi.mocked(jsxDEV).mock.calls.map(([, value]) => value as {
    className?: string
    children?: string
    onClick: (event: { stopPropagation: () => void }) => void
    onKeyDown: (event: { key: string; stopPropagation: () => void; currentTarget?: { value: string } }) => void
    onFocus: (event: { currentTarget: { select: () => void } }) => void
    onBlur: (event: { target: { value: string } }) => void
    onContextMenu: (event: { target: object; preventDefault: () => void }) => void
  }).find(item => item.className?.split(' ').includes(className) && (text === undefined || item.children === text))
  if (!props) throw new Error(`Missing ${className} ${text ?? ''}`)
  return props
}

function draw(mode: 'rename' | 'menu', rename: () => boolean = () => true) {
  const row = { id: 'd1', name: 'Orders', from: 'Shop', level: undefined, own: 1, total: 1, inside: [], children: [] }
  const callbacks = { onMenu: vi.fn(), onRename: vi.fn(rename), onRenameDone: vi.fn(), onOpen: vi.fn(), onToggle: vi.fn(), onFocusRow: vi.fn() }
  renderToStaticMarkup(
    <MapTreeRow row={row} depth={1} matched={false} needle="" folded={false} focused current
      renaming={mode === 'rename'} menuOpen={mode === 'menu'} {...callbacks} />,
  )
  return callbacks
}

it.each([['Enter', 'Commerce overview'], ['Escape', null]])('resolves a rename once on %s before blur and returns focus to its row', (key, result) => {
  const { onRename, onRenameDone } = draw('rename')
  const field = control('map-tree__rename')
  const stopPropagation = vi.fn()
  const target = { value: ' Commerce overview ' }
  // The focus also comes back from another browser tab, where it must leave what was typed as it is.
  const select = vi.fn()
  field.onFocus({ currentTarget: { select } })
  expect(select).not.toHaveBeenCalled()
  field.onClick({ stopPropagation })
  field.onKeyDown({ key, currentTarget: target, stopPropagation })
  expect(stopPropagation).toHaveBeenCalledTimes(2)
  expect(onRename).toHaveBeenCalledExactlyOnceWith(result)
  expect(onRenameDone).toHaveBeenCalledExactlyOnceWith('d1')
  field.onBlur({ target })
  expect(onRename.mock.calls).toEqual([[result], [null]])
})

it.each([['  ', null], [' Orders ', null], [' Checkout ', 'Checkout']])('resolves "%s" on blur without stealing focus', (value, result) => {
  const { onRename, onRenameDone } = draw('rename')
  control('map-tree__rename').onBlur({ target: { value } })
  expect(onRename).toHaveBeenCalledExactlyOnceWith(result)
  expect(onRenameDone).not.toHaveBeenCalled()
})

it('says a name once while the box stays open, and says it again only after more is typed', () => {
  const { onRename } = draw('rename')
  const field = control('map-tree__rename')
  for (const value of ['Checkout', 'Checkout', 'Checkout two']) field.onBlur({ target: { value } })
  expect(onRename.mock.calls).toEqual([['Checkout'], [null], ['Checkout two']])
})

it('tries a name that could not be stored again each time the box is left, until it is stored', () => {
  const { onRename } = draw('rename', vi.fn(() => true).mockReturnValueOnce(false))
  const field = control('map-tree__rename')
  for (const value of ['Checkout', 'Checkout', 'Checkout']) field.onBlur({ target: { value } })

  expect(onRename.mock.calls).toEqual([['Checkout'], ['Checkout'], [null]])
})

it('keeps menu keys out of the tree and routes actions to the selected diagram', () => {
  const { onMenu } = draw('menu')
  const stopPropagation = vi.fn()
  control('map-tree__more').onClick({ stopPropagation })
  const menu = control('map-tree__menu')
  menu.onKeyDown({ key: 'ArrowDown', stopPropagation })
  menu.onKeyDown({ key: 'Escape', stopPropagation })
  expect(stopPropagation).toHaveBeenCalledTimes(3)
  expect(onMenu.mock.calls).toEqual([['more'], ['close']])
  for (const action of ['Open', 'Rename', 'Show block in parent', 'Delete diagram']) {
    control('map-tree__menu-item', action).onClick({ stopPropagation })
  }
  expect(onMenu.mock.calls.slice(2)).toEqual([['open'], ['rename'], ['parent'], ['delete']])
})

it('leaves the native context menu available for pasting during rename', () => {
  const { onMenu } = draw('rename')
  class Input {
    closest(selector: string) { return selector === 'input' ? this : null }
  }
  vi.stubGlobal('HTMLElement', Input)
  const preventDefault = vi.fn()
  const row = control('map-tree__line')
  row.onContextMenu({ target: new Input(), preventDefault })
  expect(preventDefault).not.toHaveBeenCalled()
  expect(onMenu).not.toHaveBeenCalled()
  row.onContextMenu({ target: {}, preventDefault })
  expect(preventDefault).toHaveBeenCalledOnce()
  expect(onMenu).toHaveBeenCalledExactlyOnceWith('more')
})

it('folds and unfolds a branch without opening the parent', () => {
  const data = new Map<string, string>()
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  }
  useDiagramStorage(storage)
  const top = stored('top', 'Orders', [node('api', 'service')], { systemId: 'shop' })
  const child = stored('child', 'Service', [], { systemId: 'shop', parent: { diagramId: 'top', blockId: 'api' } })
  const saved = savedWith([top, child], { systems: { shop: systemRecord('shop', 'Orders', 'top') }, open: 'top' })
  saveSaved(saved, storage)
  renderToStaticMarkup(<MapPanel diagrams={saved.diagrams} focus="top" />)
  const stopPropagation = vi.fn()
  const fold = control('map-tree__twisty')
  fold.onClick({ stopPropagation })
  expect(useUi.getState().mapFolded.shop).toEqual(['top'])
  fold.onClick({ stopPropagation })
  expect(useUi.getState().mapFolded.shop ?? []).toEqual([])
  expect(stopPropagation).toHaveBeenCalledTimes(2)
})
