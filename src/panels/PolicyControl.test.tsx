import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { presentationKey } from '../rules/engine.ts'
import type { Question } from '../rules/engine.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { panelReactHooks, panelTest } from '../testing/panelTest.ts'
import { draftOf } from './policyDraft.ts'
import { FindingCard } from './FindingCard.tsx'
import { PolicyCheckEditor } from './PolicyCheckEditor.tsx'
import { PolicyControl } from './PolicyControl.tsx'
import { PolicyControlEditor } from './PolicyControlEditor.tsx'
import type { CheckControl } from '../rules/policyControl.ts'

/*
 * Where a policy question comes from, whom it belongs to and what would answer it, drawn the same way in the review and in
 * the policy sheet, and written for each check in the editor. It says where a question comes from and nothing more: a
 * source stays text, nothing is fetched, and no question stands or falls by it.
 */

const row = (label: string, text: string) => `<div class="policy-control__row"><dt>${label}</dt><dd>${text}</dd></div>`

describe('where a policy question comes from', () => {
  afterEach(() => vi.useRealTimers())

  it('is closed until it is asked for, and names each field it has, in the order of the file, and only those', () => {
    const html = renderToStaticMarkup(<PolicyControl control={{ source: 'Internal access standard', owner: 'Security team', reviewBy: '2999-01-01' }} />)

    expect(html).toBe(
      `<details class="policy-control"><summary>Where this comes from</summary><dl class="policy-control__fields">${row('Source', 'Internal access standard')}${row('Owner', 'Security team')}${row('Review by', '2999-01-01')}</dl></details>`,
    )
    expect(html).not.toMatch(/<details[^>]*\sopen/)
  })

  it('names all six, each for what it holds', () => {
    const control: CheckControl = { source: 'a', sourceVersion: 'b', scope: 'c', owner: 'd', evidence: 'e', reviewBy: '2999-02-28' }

    expect(renderToStaticMarkup(<PolicyControl control={control} />)).toContain(
      row('Source', 'a') + row('Source version', 'b') + row('Scope', 'c') + row('Owner', 'd') + row('Evidence', 'e') + row('Review by', '2999-02-28'),
    )
  })

  // The day is read from the browser's own calendar: a date is due once the day it names is over there, not by the clock of UTC.
  it('says a date gone by as due for review, and one still to come as the date alone', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const said = (reviewBy: string) => renderToStaticMarkup(<PolicyControl control={{ reviewBy }} />).match(/<dd>[^<]*<\/dd>/)?.[0]

    vi.setSystemTime(new Date(2026, 11, 24, 0, 5))
    expect(said('2026-12-23')).toBe('<dd>Was due for review on 2026-12-23</dd>')
    expect(said('2026-12-24')).toBe('<dd>2026-12-24</dd>')
    expect(said('2026-12-25')).toBe('<dd>2026-12-25</dd>')

    vi.setSystemTime(new Date(2026, 11, 25, 0, 5))
    expect(said('2026-12-24')).toBe('<dd>Was due for review on 2026-12-24</dd>')
  })

  it('keeps a source as text, wherever it points, and fetches nothing', () => {
    const fetchNothing = vi.fn()
    vi.stubGlobal('fetch', fetchNothing)
    const html = renderToStaticMarkup(<PolicyControl control={{ source: 'https://example.test/standard <b>4</b>' }} />)

    expect(html).toContain(row('Source', 'https://example.test/standard &lt;b&gt;4&lt;/b&gt;'))
    expect(html).not.toContain('<a')
    expect(html).not.toContain('href')
    expect(fetchNothing).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
})

const asked = { ruleId: 'access/who-reads', packId: 'policy/access', severity: 'warn' as const, question: 'Who can read this store?', why: 'Access nobody named is access nobody checks.' }
const questionOf = (control?: CheckControl): Question => ({ ...asked, ...(control ? { control } : {}), findings: [{ ...asked, targetId: 'db1' }] })
let question = questionOf()

/** The card on its own, as the review draws it among the others. */
function Card() {
  return <FindingCard open={false} onToggle={() => useUi.getState().setReviewOpen([presentationKey(question)])} question={question} about="db1" nameOf={(id) => id} leave={() => undefined} />
}

// The review moves the view to what a card is about. Nothing here has a view to move.
vi.mock('@xyflow/react', async (original) => ({ ...(await original<typeof import('@xyflow/react')>()), useReactFlow: () => ({}) }))

// The stores are read as they are now, and the card's own state is kept between draws, so that a press on one of its controls
// can be followed to what it draws next.
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('react/jsx-dev-runtime', { spy: true })

const panel = panelTest(() => renderToStaticMarkup(<Card />))
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  ...panelReactHooks(() => panel.slots(), { ref: true }),
}))

beforeEach(async () => {
  panel.reset()
  question = questionOf()
  useDiagram.setState(createInitialState(), true)
  await useDiagram.getState().open(model([node('svc', 'service'), node('db1', 'database')], [edge('svc', 'db1')]))
  useUi.setState({ panelOpen: true, tab: 'review', selected: { nodes: [], edges: [] }, toasts: [], reviewOpen: [], reviewFocus: null, reviewReturn: null, reviewAccount: null, reviewDrafts: {} })
})

afterEach(() => {
  panel.dispose()
  vi.unstubAllGlobals()
})

describe('where a question comes from, on its card', () => {
  it('waits under the why of the question, then says it, closed until it is asked for', () => {
    question = questionOf({ owner: 'Security team' })

    expect(panel.draw()).not.toContain('Where this comes from')
    const why = panel.click(/Why this question/)
    expect(why).toContain('<details class="policy-control"><summary>Where this comes from</summary>')
    expect(why).toContain(row('Owner', 'Security team'))
  })

  it('says nothing of it where the question has none', () => {
    expect(panel.draw()).not.toContain('Where this comes from')
    expect(panel.click(/Why this question/)).not.toContain('Where this comes from')
  })
})

describe('where a check comes from, in the editor', () => {
  const written = {
    schemaVersion: 1 as const, id: 'access', name: 'Access review', version: '1.0.0', maintainer: 'Security team', description: 'Who can reach what.',
    rules: [{ id: 'who-reads', question: 'Who can read this store?', why: 'Access nobody named is access nobody checks.', severity: 'warn' as const, appliesTo: ['database'], control: { internalId: 'c-1', owner: 'Security team', reviewBy: '2027-02-28' } }],
  }
  const drawn = (problems: Record<string, string> = {}) =>
    renderToStaticMarkup(<PolicyCheckEditor check={draftOf('access', written).rules[0]!} index={0} packs={[core]} problems={problems} change={() => undefined} remove={() => undefined} />)
  /** The part that is the control's, from its closed heading to the check ID after it. */
  const partOf = (html: string) => html.slice(html.indexOf('<details class="policy-editor__control">'), html.indexOf('Check ID</summary>'))

  it('is a closed part of each check, with the six fields, each named and showing what the policy wrote', () => {
    const part = partOf(drawn())

    expect(part).toMatch(/^<details class="policy-editor__control"><summary id="rules\[0\]\.control">Where this comes from<\/summary>/)
    expect(part).not.toMatch(/<details[^>]*\sopen/)
    expect([...part.matchAll(/<label class="field__label" for="(rules\[0\]\.control\.[a-zA-Z]+)">([^<]+)<\/label>/g)].map((match) => [match[1], match[2]])).toEqual([
      ['rules[0].control.source', 'Source'],
      ['rules[0].control.sourceVersion', 'Source version'],
      ['rules[0].control.scope', 'Scope'],
      ['rules[0].control.owner', 'Owner'],
      ['rules[0].control.evidence', 'Evidence'],
      ['rules[0].control.reviewBy', 'Review by'],
    ])
    expect(part).toMatch(/<textarea id="rules\[0\]\.control\.owner"[^>]*>Security team<\/textarea>/)
    expect(part).toMatch(/<input id="rules\[0\]\.control\.reviewBy"[^>]*value="2027-02-28"/)
    expect(part).toMatch(/<textarea id="rules\[0\]\.control\.source"[^>]*><\/textarea>/)
    // Each field says what it holds, and the date how to write one.
    expect(part).toContain('A calendar date, written YYYY-MM-DD, by which to look at this control again.')
    expect(part).toContain('What a reviewer should ask to see.')
    // What the editor does not show of the control is kept, and the part says so.
    expect(part).toContain('Other details are kept as they are: internalId.')
  })

  it('says a problem at its field, so that it is found from the control that was pressed', () => {
    const part = partOf(drawn({ 'rules[0].control.reviewBy': 'must be a calendar date written YYYY-MM-DD' }))

    expect(part).toMatch(/<input id="rules\[0\]\.control\.reviewBy"[^>]*aria-invalid="true"[^>]*aria-describedby="rules\[0\]\.control\.reviewBy-note"/)
    expect(part).toContain('<span id="rules[0].control.reviewBy-note" class="field__problem" role="alert">must be a calendar date written YYYY-MM-DD</span>')
  })

  const editorOf = (control: unknown, problems: Record<string, string>) => {
    const check = draftOf('access').rules[0]!
    check.rule = { ...check.rule, control } as typeof check.rule
    return renderToStaticMarkup(<PolicyControlEditor check={check} index={0} problems={problems} change={() => undefined} />)
  }

  it('shows a value that is not text as the file has it, with how to put it right', () => {
    const html = editorOf({ owner: 42, evidence: null }, { 'rules[0].control.owner': 'must be text', 'rules[0].control.evidence': 'must be text' })

    expect(html).toMatch(/<textarea id="rules\[0\]\.control\.owner"[^>]*>42<\/textarea>/)
    expect(html).toMatch(/<textarea id="rules\[0\]\.control\.evidence"[^>]*>null<\/textarea>/)
    expect(html).toContain('must be text: write it again, or clear the field')
  })

  it('writes each free text in a text area, which keeps the line breaks a policy wrote, and the date on one line', () => {
    const html = editorOf({ evidence: 'Access list\nApproval date' }, {})

    expect(html).toMatch(/<textarea id="rules\[0\]\.control\.evidence"[^>]*>Access list\nApproval date<\/textarea>/)
    expect(html.match(/<\/textarea>/g)).toHaveLength(5)
    expect(html).toMatch(/id="rules\[0\]\.control\.reviewBy"[^>]*type="text"/)
  })

  it('shows a control that is not an object at its heading, with a way to remove it, and no field to write over it', () => {
    const html = editorOf('none', { 'rules[0].control': 'must be an object' })

    expect(html).toContain('<summary id="rules[0].control" aria-invalid="true" aria-describedby="rules[0].control-note">Where this comes from</summary>')
    expect(html).toContain('This must be an object with the fields of a control. The policy has &quot;none&quot; here.')
    expect(html).toContain('Remove it and start again</button>')
    expect(html).not.toContain('field__label')
  })
})
