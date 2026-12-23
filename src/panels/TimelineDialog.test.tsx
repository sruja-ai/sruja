import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { structuralSnapshot } from '../io/reviewDelta.ts'
import type { Model } from '../model/types.ts'
import { createDiagramsState, useDiagrams } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { carryOut } from './more.ts'

vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

import { TimelineDialog } from './TimelineDialog.tsx'

const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()

describe('TimelineDialog (#281)', () => {
  beforeEach(() => {
    useDiagram.setState(createInitialState(), true)
    useDiagrams.setState(createDiagramsState(), true)
    useUi.setState({ timeline: false, morePage: null })
  })

  it('opens from the More menu and closes the More sheet', () => {
    useUi.setState({ timeline: false, morePage: 'main' })
    carryOut('timeline')

    expect(useUi.getState()).toMatchObject({ timeline: true, morePage: null })
  })

  it('renders nothing when closed', () => {
    expect(renderToStaticMarkup(<TimelineDialog />)).toBe('')
  })

  it('shows an honest empty state when no earlier revisions or team link exist', async () => {
    await useDiagram.getState().open(model([node('svc1', 'service')], []))
    useUi.setState({ timeline: true })

    const html = renderToStaticMarkup(<TimelineDialog />)
    const text = words(html)
    expect(text).toContain('Architecture timeline')
    expect(text).toContain('Current working copy')
    expect(text).toContain('Current copy')
    expect(text).toContain('This diagram')
    expect(text).toContain('Team version history is unavailable')
    expect(text).toContain('No earlier revisions are recorded yet.')
    expect(html).toContain('Return to present')
  })

  it('compares the review baseline against the current copy with text alternatives and linked decisions', async () => {
    const baselineModel = model([{ ...node('svc1', 'service'), name: 'Orders' }], [])
    const currentModel: Model = {
      ...model(
        [{ ...node('svc1', 'service'), name: 'Orders API' }, { ...node('db1', 'database'), name: 'Orders DB' }],
        [edge('svc1', 'db1')],
      ),
      checked: { by: 'Asha', at: '2026-12-10T09:00:00Z' },
      reviewBaseline: { at: '2026-12-10T09:00:00Z', by: 'Asha', snapshot: structuralSnapshot(baselineModel) },
      decisions: [
        {
          id: 'd1',
          target: 'db1',
          statement: 'Persist orders in Postgres.',
          status: 'accepted',
          date: '2026-12-20',
          link: 'https://example.com/adr/1',
        },
      ],
    }

    await useDiagram.getState().open(currentModel)
    useUi.setState({ timeline: true })

    const html = renderToStaticMarkup(<TimelineDialog />)
    const text = words(html)
    expect(text).toContain('Milestones (2)')
    expect(text).toContain('Last reviewed baseline')
    expect(text).toContain('Review baseline')
    expect(text).toContain('by Asha')
    expect(text).toContain('2 added, 1 renamed')
    expect(text).toContain('Added Orders DB')
    expect(text).toContain('Renamed Orders → Orders API')
    expect(text).toContain('Orders DB: Persist orders in Postgres.')
    expect(html).toContain('href="https://example.com/adr/1"')
    expect(html).toContain('rel="noopener noreferrer"')
    expect(html).toContain('Select on canvas')
    expect(html).toContain('aria-label="Compare from Last reviewed baseline"')
    expect(html).toContain('aria-label="Compare to Current working copy"')
  })

  it('shows an honest notice when a recorded baseline snapshot is empty or unreadable', async () => {
    const broken: Model = {
      ...model([node('svc1', 'service')], []),
      checked: { by: 'Asha', at: '2026-12-10T09:00:00Z' },
      reviewBaseline: { at: '2026-12-10T09:00:00Z', by: 'Asha', snapshot: '' },
    }
    await useDiagram.getState().open(broken)
    useUi.setState({ timeline: true })

    const text = words(renderToStaticMarkup(<TimelineDialog />))
    expect(text).toContain('its snapshot is empty or unreadable and cannot be compared.')
  })

  it('displays supplemental endpoint and block-type changes from items', async () => {
    const baselineModel = model(
      [{ ...node('a', 'service'), name: 'A' }, { ...node('b', 'service'), name: 'B' }, { ...node('q', 'queue'), name: 'Events' }],
      [edge('a', 'b', {}, 'e1')],
    )
    const currentModel: Model = {
      ...model(
        [{ ...node('a', 'service'), name: 'A' }, { ...node('b', 'service'), name: 'B' }, { ...node('q', 'eventLog'), name: 'Events' }],
        [edge('b', 'a', {}, 'e1')],
      ),
      checked: { by: 'Asha', at: '2026-12-10T09:00:00Z' },
      reviewBaseline: { at: '2026-12-10T09:00:00Z', by: 'Asha', snapshot: structuralSnapshot(baselineModel) },
    }
    await useDiagram.getState().open(currentModel)
    useUi.setState({ timeline: true })

    const text = words(renderToStaticMarkup(<TimelineDialog />))
    expect(text).toContain('2 changed')
    expect(text).toContain('Changed Events')
    expect(text).toContain('Changed B → A')
  })
})
