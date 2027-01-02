import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { installCatalog } from '../i18n/catalog.ts'
import { useLocale } from '../i18n/localeStore.ts'
import { esMessages } from '../i18n/messages.es.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { model, node } from '../testing/fixtures.ts'
import { panelReactHooks, panelTest } from '../testing/panelTest.ts'
import type { Model } from '../model/types.ts'
import { RequirementExcerptsSection } from './RequirementExcerptsSection.tsx'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  ...panelReactHooks(() => panel.slots()),
}))

const panel = panelTest(() => renderToStaticMarkup(<RequirementExcerptsSection target="svc1" />))
const excerpt = {
  id: 'r1',
  text: 'Audit every state change.',
  targets: ['svc1'],
  sourceUrl: 'https://docs.example.com/req',
  sourceLabel: 'Requirements v1.2',
  copiedAt: '2026-12-20',
}

function draw(over: Partial<Model> = {}) {
  panel.reset()
  useDiagram.setState(createInitialState(), true)
  useDiagram.setState({ model: { ...model([node('svc1', 'service')]), ...over } })
  return panel.draw()
}

describe('the excerpts shown beside a block (spike #1551)', () => {
  it('shows the excerpt beside its block with where it came from and when it was taken', () => {
    const html = draw({ requirements: [excerpt] })
    expect(html).toContain('Requirements')
    expect(html).toContain('Prototype: requirements copied from a document kept elsewhere. The source stays authoritative.')
    expect(html).toContain('Audit every state change.')
    expect(html).toContain('From')
    expect(html).toContain('Requirements v1.2')
    expect(html).toContain('copied 2026-12-20')
    expect(html).toContain('(opens in a new tab)')
  })

  it('says where a source or a revision is missing, the way the briefing does', () => {
    expect(draw({ requirements: [{ id: 'r1', text: 'Audit every state change.', targets: ['svc1'] }] })).toContain('Source not recorded.')
    expect(draw({ requirements: [{ id: 'r1', text: 'Audit every state change.', targets: ['svc1'], copiedAt: '2026-12-20' }] })).toContain(
      'Source not recorded · copied 2026-12-20',
    )
    expect(draw({ requirements: [{ id: 'r1', text: 'Audit every state change.', targets: ['svc1'], sourceLabel: 'Requirements v1.2' }] })).toContain(
      'revision not recorded',
    )
  })

  it('shows every entry the file holds, even two that share an id', () => {
    const html = draw({ requirements: [excerpt, { ...excerpt, text: 'Second copy of the same id.' }] })
    expect(html).toContain('Audit every state change.')
    expect(html).toContain('Second copy of the same id.')
  })

  it('shows nothing where no excerpt names the block', () => {
    expect(draw({ requirements: [{ id: 'r1', text: 'About another block.', targets: ['db1'] }] })).toBe('')
  })

  it('speaks Spanish, headings and notices alike', () => {
    installCatalog('es', esMessages)
    useLocale.setState({ locale: 'es' })
    const html = draw({ requirements: [{ id: 'r1', text: 'Audit every state change.', targets: ['svc1'] }] })
    expect(html).toContain('Requisitos')
    expect(html).toContain('Prototipo: requisitos copiados de un documento guardado en otro lugar. La fuente sigue siendo la autoridad.')
    expect(html).toContain('No se ha registrado la fuente.')
    expect(html).not.toContain('Requirements')
    expect(html).not.toContain('Source not recorded.')
  })
})
