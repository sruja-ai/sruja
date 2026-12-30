import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { installCatalog } from '../i18n/catalog.ts'
import { useLocale } from '../i18n/localeStore.ts'
import { esMessages } from '../i18n/messages.es.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { model, node } from '../testing/fixtures.ts'

// The catalogue moves the view to a block that was added. Nothing here has a view to move.
vi.mock('@xyflow/react', async (original) => ({ ...(await original<typeof import('@xyflow/react')>()), useReactFlow: () => ({}) }))

// Drawn once, the way a server draws a page, so each store is read as it is now.
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

import { Palette } from './Palette.tsx'

const CATEGORIES = ['Compute', 'Data', 'Messaging', 'Traffic', 'People', 'Systems', 'Clients', 'External', 'Containers', 'Annotations']

/** The name of each group of the list, in the order they are drawn. */
const groups = (html: string) => [...html.matchAll(/<h3 class="palette__category">([^<]*)<\/h3>/g)].map((match) => match[1])

/** The accessible label of every button offered in the list, in the order drawn. */
const offered = (html: string) => [...html.matchAll(/<button\b[^>]*aria-label="([^"]*)"/g)].map((match) => match[1])

const draw = (props?: Partial<Parameters<typeof Palette>[0]>) => renderToStaticMarkup(<Palette onPickType={vi.fn()} placeAt={{ x: 0, y: 0 }} {...props} />)

describe('the block catalogue browser', () => {
  beforeEach(async () => {
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(model([node('svc', 'service')]))
    useUi.setState({ selected: { nodes: [], edges: [] }, recent: [], viewOnly: false })
  })

  it('renders catalogue-only with no tabstrip, rail toggle, or hide button', () => {
    const html = draw()
    expect(html).not.toContain('palette-tab-blocks')
    expect(html).not.toContain('palette-tab-map')
    expect(html).not.toContain('palette--compact')
    expect(html).not.toContain('Show only icons')
    expect(html).not.toContain('Hide the blocks panel')
    expect(html).toContain('id="palette-search"')
  })

  it('shows popover back and close controls when hosted inside Add', () => {
    const html = draw({ onBack: () => {}, onClose: () => {}, initialQuery: 'data' })
    expect(html).toContain('palette palette--popover')
    expect(html).toContain('aria-label="Back to quick search"')
    expect(html).toContain('aria-label="Close blocks"')
    expect(html).toContain('value="data"')
    expect(html).toContain('aria-label="Add Database"')
    expect(html).not.toContain('aria-label="Add Service"')
  })

  it('keeps every category where it is when a block is selected and others have been used', () => {
    const idle = draw()
    useUi.setState({ selected: { nodes: ['svc'], edges: [] }, recent: ['service'] })
    const after = draw()

    expect(groups(idle)).toEqual(CATEGORIES)
    expect(groups(after)).toEqual([...CATEGORIES, 'Recently used', 'Likely next'])
  })

  it('offers the blocks of the categories in the same order whatever else is listed', () => {
    const idle = offered(draw())
    useUi.setState({ selected: { nodes: ['svc'], edges: [] }, recent: ['service'] })

    expect(offered(draw()).slice(0, idle.length)).toEqual(idle)
    expect(idle.slice(0, 2)).toEqual(['Add Service', 'Add Job'])
  })

  it('says of what usually comes next that it joins the block picked', () => {
    useUi.setState({ selected: { nodes: ['svc'], edges: [] } })
    const said = offered(draw())

    expect(said.filter((label) => label === 'Add Database').length).toBeGreaterThanOrEqual(1)
    expect(said).toContain('Add Database, joined to svc')
  })

  it('says in its header where what comes after the selected block is listed', () => {
    expect(draw()).toContain('Drag onto the canvas, or click to add.')

    useUi.setState({ selected: { nodes: ['svc'], edges: [] } })
    const after = draw()

    expect(after).toContain('What usually comes after it is at the end of this list.')
    expect(after).not.toContain('Drag onto the canvas, or click to add.')
  })

  it('goes back to its usual hint when the block selected has nothing that comes after it', () => {
    useDiagram.setState({ model: model([node('db', 'database')]) }, false)
    useUi.setState({ selected: { nodes: ['db'], edges: [] } })

    expect(draw()).toContain('Drag onto the canvas, or click to add.')
  })

  it('disables dragging when opened from a connected request', () => {
    const html = draw({ connectFrom: 'svc' })
    expect(html).not.toContain('draggable="true"')
  })

  it('announces zero, one, and multiple search matches without speaking when empty', () => {
    const statusOf = (html: string) => [...html.matchAll(/<p\b[^>]*role="status"[^>]*>([^<]*)<\/p>/g)].map((match) => match[1])

    expect(statusOf(draw({ initialQuery: '' }))).toEqual([''])
    expect(statusOf(draw({ initialQuery: '   ' }))).toEqual([''])

    const none = draw({ initialQuery: 'zzznomatch' })
    expect(statusOf(none)).toEqual(['No block matches &quot;zzznomatch&quot;.'])
    expect(none).toContain('class="palette__empty" role="status"')

    const one = draw({ initialQuery: 'Cache' })
    expect(statusOf(one)).toEqual(['1 block matches'])
    expect(one).toContain('class="visually-hidden" role="status"')

    const many = draw({ initialQuery: 'a' })
    const listed = [...many.matchAll(/<li\b/g)].length
    expect(listed).toBeGreaterThan(1)
    expect(statusOf(many)).toEqual([`${listed} blocks match`])
    expect(many).toContain('class="visually-hidden" role="status"')
  })

  it('says its chrome in Spanish while the pack words stay as written', () => {
    installCatalog('es', esMessages)
    useLocale.setState({ locale: 'es' })

    const html = draw()
    expect(html).toContain('aria-label="Bloques"')
    expect(html).toContain('<h2 class="panel-title">Bloques</h2>')
    expect(html).toContain('Arrastra al lienzo o haz clic para añadir.')
    expect(html).toContain('placeholder="Buscar un bloque"')
    expect(html).toContain('Paquetes: Core cloud backend · ')
    expect(html).toContain('>cambiar</button>')
    // The categories and blocks are the packs' own words, in every language.
    expect(html).toContain('<h3 class="palette__category">Compute</h3>')
    expect(html).toContain('aria-label="Añadir Service"')

    useUi.setState({ selected: { nodes: ['svc'], edges: [] } })
    const withNext = draw()
    expect(withNext).toContain('Lo que suele venir después está al final de esta lista.')
    expect(withNext).toContain('aria-label="Probablemente después"')
    expect(withNext).toContain('aria-label="Añadir Database, conectado a svc"')

    const popover = draw({ onBack: () => {}, onClose: () => {} })
    expect(popover).toContain('aria-label="Volver a la búsqueda rápida"')
    expect(popover).toContain('aria-label="Cerrar bloques"')
  })
})
