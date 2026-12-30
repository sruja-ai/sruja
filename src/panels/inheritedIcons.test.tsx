import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { BlockIcon } from '../canvas/icons.tsx'
import { QuickAdd } from '../canvas/QuickAdd.tsx'
import type { PaletteEntry } from '../packs/types.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import type { QuickAdd as QuickAddRequest } from '../state/ui.ts'
import { model, node } from '../testing/fixtures.ts'
import { BlockForm } from './BlockForm.tsx'
import { Palette } from './Palette.tsx'

vi.mock('@xyflow/react', async (original) => ({ ...(await original<typeof import('@xyflow/react')>()), useReactFlow: () => ({}) }))
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('../state/layout.ts', async (original) => ({
  ...(await original<typeof import('../state/layout.ts')>()),
  useNarrowWindow: () => false,
  useTightWindow: () => false,
}))

/** Three types a drawing defines: one keeps the icon of a service, one is a kind of that one, and one has an icon of its own. */
const TYPES: PaletteEntry[] = [
  { type: 'worker', label: 'Worker hex', colour: '#4F6BED', category: 'Compute', extends: 'service' },
  { type: 'nightWorker', label: 'Night worker', colour: '#4F6BED', category: 'Compute', extends: 'worker' },
  { type: 'archive', label: 'Archive worker', icon: 'database', colour: '#4F6BED', category: 'Compute', extends: 'service' },
]

beforeEach(async () => {
  vi.stubGlobal('window', { innerWidth: 1440, innerHeight: 900 })
  useDiagram.setState(createInitialState(), true)
  await useDiagram.getState().open({ ...model([node('w', 'worker'), node('n', 'nightWorker'), node('a', 'archive')]), blocks: TYPES })
  useUi.setState({ paletteOpen: true, paletteCompact: false, selected: { nodes: [], edges: [] }, recent: [] })
})

afterEach(() => vi.unstubAllGlobals())

/** The class of the last icon drawn before a name, which is the icon that stands beside it. */
function iconBeside(html: string, name: string): string | undefined {
  const at = html.indexOf(`>${name}<`)
  expect(at, name).toBeGreaterThan(-1)
  return [...html.slice(0, at).matchAll(/<svg[^>]*class="([^"]*)"/g)].at(-1)?.[1]
}

const iconKey = (icon: string) => iconBeside(`${renderToStaticMarkup(<BlockIcon icon={icon} />)}<i>x</i>`, 'x')

it.each([
  ['Worker hex', 'w', 'service'],
  ['Night worker', 'n', 'service'],
  ['Archive worker', 'a', 'database'],
])('draws %s with the same icon in the palette, the box that adds a block and Properties', (name, id, icon) => {
  const palette = renderToStaticMarkup(<Palette onPickType={vi.fn()} placeAt={{ x: 0, y: 0 }} />)
  useUi.setState({ quickAdd: { x: 0, y: 0, query: name } as QuickAddRequest })
  const box = renderToStaticMarkup(<QuickAdd />)
  const properties = renderToStaticMarkup(<BlockForm id={id} />)
  const drawn = [iconBeside(palette, name), iconBeside(box, name), iconBeside(properties, name)]
  expect(drawn).toEqual([iconKey(icon), iconKey(icon), iconKey(icon)])
})
