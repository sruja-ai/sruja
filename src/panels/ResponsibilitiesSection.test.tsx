import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RESPONSIBILITY_LIMIT } from '../model/responsibilities.ts'
import type { Responsibility } from '../model/types.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { model, node } from '../testing/fixtures.ts'
import { panelReactHooks, panelTest } from '../testing/panelTest.ts'
import { ResponsibilitiesSection } from './ResponsibilitiesSection.tsx'

vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('react/jsx-dev-runtime', { spy: true })

const panel = panelTest(() => renderToStaticMarkup(<ResponsibilitiesSection />))
vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), ...panelReactHooks(() => panel.slots(), { ref: true }) }))

type Field = { name?: string; onChange?: (event: { target: { value: string } }) => void }
/** Types into the field drawn last with this name. */
function type(name: string, value: string) {
  const fields = vi.mocked(jsxDEV).mock.calls.filter(([tag]) => tag === 'input').map(([, props]) => props as Field)
  fields.findLast((props) => props.name === name)!.onChange!({ target: { value } })
  return panel.draw()
}

const SECURITY = { aspect: 'security', responsible: 'Platform team' }
const COST = { aspect: 'cost', responsible: 'Finance' }
const listed = () => useDiagram.getState().model.responsibilities
function drawWith(responsibilities?: Responsibility[]) {
  useDiagram.setState({ model: { ...model([node('svc1', 'service')]), ...(responsibilities ? { responsibilities } : {}) } })
  return panel.draw()
}

beforeEach(() => {
  panel.reset()
  useDiagram.setState(createInitialState(), true)
  useUi.setState({ viewOnly: false, toasts: [] })
})
afterEach(() => {
  panel.dispose()
  useUi.setState({ viewOnly: false })
})

describe('who is responsible, on the page of the diagram', () => {
  it('shows every entry, two for one aspect too, as text', () => {
    const html = drawWith([SECURITY, { ...SECURITY, responsible: '<b>Asha</b>' }])
    expect(html).toContain('Responsible for security: Platform team')
    expect(html).toContain('Responsible for security: &lt;b&gt;Asha&lt;/b&gt;')
  })

  it('adds an entry with a suggested aspect in one undo step', () => {
    drawWith()
    panel.click('Who is responsible')
    panel.click('Add who is responsible')
    panel.click('security')
    type('responsible', ' Platform team ')
    panel.click('Add')
    expect(listed()).toEqual([SECURITY])
    useDiagram.getState().undo()
    expect(listed()).toBeUndefined()
  })

  it('takes an aspect the team names itself, and changes one entry where it stands', () => {
    drawWith([SECURITY, COST])
    panel.click('Change: Responsible for security: Platform team')
    type('aspect', 'privacy')
    panel.click('Save')
    expect(listed()).toEqual([{ ...SECURITY, aspect: 'privacy' }, COST])
  })

  it('removes one of two entries for one aspect, and leaves the other', () => {
    drawWith([SECURITY, { ...SECURITY, responsible: 'Asha' }])
    panel.click('Remove: Responsible for security: Platform team')
    expect(listed()).toEqual([{ ...SECURITY, responsible: 'Asha' }])
  })

  it.each([
    ['aspect', '', 'Platform team', 'Name the aspect, or choose one.'],
    ['name', 'security', ' ', 'Name a person or a team.'],
    ['longer aspect', 'x'.repeat(81), 'Asha', 'Keep the aspect to 80 characters.'],
    ['longer name', 'security', 'x'.repeat(81), 'Keep the name to 80 characters.'],
  ])('asks again for a missing or a %s, and saves and guesses nothing', (_what, aspect, responsible, problem) => {
    drawWith([COST])
    panel.click('Add who is responsible')
    type('aspect', aspect)
    type('responsible', responsible)
    const html = panel.click('Add')
    expect(html).toContain(problem)
    expect(html).toContain('aria-invalid="true"')
    expect(listed()).toEqual([COST])
    expect(useDiagram.getState().history.past).toHaveLength(0)
  })

  it('shows the list and offers no change while the diagram is only looked at', () => {
    useUi.setState({ viewOnly: true })
    const html = drawWith([SECURITY])
    expect(html).toContain('Responsible for security: Platform team')
    expect(html).not.toMatch(/text-input|Change:|Remove:|Add who/)
  })

  it('offers no more once the list is full', () => {
    const html = drawWith(Array.from({ length: RESPONSIBILITY_LIMIT }, (_, at) => ({ aspect: `aspect ${at}`, responsible: 'Asha' })))
    expect(html).not.toContain('Add who is responsible')
    expect(html).toContain(`${RESPONSIBILITY_LIMIT} is the most`)
  })

  it('says that it is information only', () => {
    expect(drawWith([SECURITY])).toContain('It is information only')
  })
})
