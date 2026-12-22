import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'

// The section is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

import { commentDate } from './commentDate.ts'
import { CommentsSection } from './CommentsSection.tsx'

describe('the comments of one block or connection', () => {
  beforeEach(async () => {
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(model([node('db1', 'database'), node('svc1', 'service')]))
    useUi.setState({ tool: 'select', selected: { nodes: [], edges: [] }, linkFrom: null, saved: 'idle', toasts: [] })
  })

  it('lists the comments pinned here, each with who wrote it, when, and what they say', () => {
    useDiagram.getState().addComment('db1', 'Asha', 'Do we need a read replica before launch?', '2026-12-13T10:15:00Z')

    const html = renderToStaticMarkup(<CommentsSection target="db1" />)
    const said = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

    expect(said).toContain('Asha')
    expect(html).toMatch(new RegExp(`<time[^>]*dateTime="2026-12-13T10:15:00Z"[^>]*>${commentDate('2026-12-13T10:15:00Z')}</time>`))
    expect(said).toContain('Do we need a read replica before launch?')
  })

  it('shows a stored time whose offset has no colon as a date, and gives machines the stored text', () => {
    const at = '2026-12-13T10:15:00+0530'
    useDiagram.getState().addComment('db1', 'Asha', 'From another tool.', at)

    expect(renderToStaticMarkup(<CommentsSection target="db1" />)).toContain(`<time class="comments__when" dateTime="${at}">${commentDate('2026-12-13T10:15:00+05:30')}</time>`)
  })

  it('shows a stored time that is no timestamp as it stands', () => {
    useDiagram.getState().addComment('db1', 'Asha', 'From an old file.', '0')

    expect(renderToStaticMarkup(<CommentsSection target="db1" />)).toContain('<span class="comments__when">0</span>')
  })

  it('says nothing of the comments that belong to another block', () => {
    useDiagram.getState().addComment('svc1', 'Dev', 'Words about the service.')

    expect(renderToStaticMarkup(<CommentsSection target="db1" />)).not.toContain('Words about the service.')
  })

  it('offers a box to say more, with the name remembered from the last comment typed in first', () => {
    useUi.setState({ author: 'Asha' })
    // A section that holds something stands open, so the box is on it.
    useDiagram.getState().addComment('db1', 'Dev', 'Words about the store.')

    const html = renderToStaticMarkup(<CommentsSection target="db1" />)
    const said = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

    expect(said).toContain('Comments')
    expect(said).toContain('Your name')
    expect(html).toContain('value="Asha"')
    expect(said).toContain('What is worth saying?')
    expect(said).toContain('Add the comment')
  })

  it('offers a way to take a comment back, and to change its words', () => {
    useDiagram.getState().addComment('db1', 'Asha', 'First words.', '2026-12-13T10:15:00Z')

    const said = renderToStaticMarkup(<CommentsSection target="db1" />)

    expect(said).toContain('Take this comment away')
    expect(said).toContain('Change these words')
  })
})

describe('the answers shown beside their block', () => {
  beforeEach(async () => {
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(model([node('lb1', 'load-balancer'), node('svc1', 'service')], [edge('lb1', 'svc1')]))
    useUi.setState({ tool: 'select', selected: { nodes: [], edges: [] }, linkFrom: null, saved: 'idle', toasts: [] })
  })

  it('shows, beside its block, the answers to the questions about it', async () => {
    const { questionKey, mergeFindings, runRules } = await import('../rules/engine.ts')
    const asked = mergeFindings(runRules(useDiagram.getState().model, useDiagram.getState().packs))[0]!
    useDiagram.getState().addComment(questionKey(asked), 'Asha', 'Accepted risk: the vendor guarantees failover.')

    const said = renderToStaticMarkup(<CommentsSection target="svc1" about="svc1" />).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

    expect(said).toContain('Accepted risk: the vendor guarantees failover.')
    // And without saying what the section stands beside, the answers of its questions stay in the review.
    expect(renderToStaticMarkup(<CommentsSection target="svc1" />)).not.toContain('Accepted risk: the vendor guarantees failover.')
  })
})
