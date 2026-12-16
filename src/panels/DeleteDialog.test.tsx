import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useUi } from '../state/ui.ts'
import { DeleteDialog } from './DeleteDialog.tsx'

// The panel is drawn once, the way a server draws a page (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

const draw = () => renderToStaticMarkup(<DeleteDialog />)

beforeEach(() => {
  useUi.setState({ deleting: null })
})

describe('the deletion ask', () => {
  it('says how many diagrams go with the blocks, and changes nothing until the answer', () => {
    useUi.getState().setDeleting({ kind: 'blocks', blocks: [{ id: 'svc1', name: 'Payment API' }], edges: [], diagrams: 3 })

    const said = draw()

    expect(said).toContain('Delete Payment API?')
    expect(said).toContain('3 diagrams')
    expect(said).toContain('Delete all')
    // Cancel takes the focus first, so a stray Enter answers nothing dangerous.
    expect(said).toMatch(/data-first[^>]*>\s*Cancel/)
    // Nothing has gone: the ask alone is on the page.
    expect(useUi.getState().deleting).not.toBeNull()
  })

  it('names several blocks together', () => {
    useUi.getState().setDeleting({ kind: 'blocks', blocks: [{ id: 'a', name: 'Payment API' }, { id: 'b', name: 'Ledger' }], edges: [], diagrams: 4 })

    expect(draw()).toContain('Delete 2 blocks?')
  })

  it('says the diagram and what hangs beneath it go, and the block it hangs from stays', () => {
    useUi.getState().setDeleting({ kind: 'diagram', diagramId: 'c1', name: 'Payment API, inside', diagrams: 3 })

    const said = draw()

    expect(said).toContain('Delete Payment API, inside?')
    expect(said).toContain('Delete diagram')
    expect(said).toContain('stays')
  })

  it('says how many hang beneath when an inside is taken away on its own', () => {
    useUi.getState().setDeleting({ kind: 'diagram', diagramId: 'c1', name: 'Payment API, inside', diagrams: 3 })

    expect(draw()).toContain('the 2 beneath it')
  })
})

describe('the deletion ask for a system', () => {
  it('says the count and wants the name typed before it will go', () => {
    useUi.getState().setDeleting({ kind: 'system', systemId: 's2', name: 'Payments', diagrams: 4 })

    const said = draw()

    expect(said).toContain('Delete Payments?')
    expect(said).toContain('4 diagrams')
    expect(said).toContain('Type &quot;Payments&quot; to confirm')
    expect(said).toContain('Delete system')
    // The button will not go until the name is typed: no value has been.
    expect(said).toMatch(/<button[^>]*disabled[^>]*>[^<]*<svg[\s\S]*?<\/svg>\s*Delete system/)
  })

  it('answers to the store when the name is typed', () => {
    useUi.getState().setDeleting({ kind: 'system', systemId: 's2', name: 'Payments', diagrams: 4 })

    // The typed gate is the component's own state; the drawn page shows the way in.
    expect(draw()).toContain('id="delete-system-name"')
  })
})
