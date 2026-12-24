import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { outlineKinds } from '../model/fromOutline.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { model } from '../testing/fixtures.ts'
import { hookSlots } from '../testing/hookSlots.ts'

// The sheet is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('react/jsx-dev-runtime', { spy: true })

// Where a sheet drawn again and again keeps its state between draws (testing/hookSlots.ts); nothing, when a test draws it once.
let active: ReturnType<typeof hookSlots> | undefined
vi.mock('react', async (original) => {
  const react = await original<typeof import('react')>()
  return { ...react, useState: (initial: unknown) => (active ? active.state(initial) : react.useState(initial)) }
})

import { DescribePreview, DescribeSheet, OutlineConnections } from './DescribeSheet.tsx'
import { holdsSentence, submitDescribed, withKindAt } from './describeKinds.ts'

/** The sentence of issue #700, which was drawn as one block named after the whole of it. */
const SENTENCE = 'A field worker visits a village, records blood pressure on a tablet, and the clinic doctor reviews the results the next day.'

describe('the sheet for describing a system', () => {
  beforeEach(() => {
    useDiagram.setState(createInitialState(), true)
    useDiagram.setState({ model: model([]) })
    useUi.setState({ tool: 'select', selected: { nodes: [], edges: [] }, linkFrom: null, saved: 'idle', toasts: [] })
  })

  it('is not on show until it is asked for', () => {
    useUi.setState({ describing: false })

    expect(renderToStaticMarkup(<DescribeSheet />)).toBe('')
  })

  it('offers the outline to write, and names the first press for what it shows', () => {
    useUi.setState({ describing: true })

    const said = renderToStaticMarkup(<DescribeSheet />)

    expect(said).toContain('Describe your system')
    expect(said).toContain('Show types and connections')
    expect(said).not.toContain('Draw it')
    expect(said).not.toContain('flowchart in')
    expect(said).toContain('one thing a line')
    expect(said).toContain('deeper line')
  })

  it('asks what the drawing is called, and says the kinds are shown first', () => {
    useUi.setState({ describing: true })

    const said = renderToStaticMarkup(<DescribeSheet />)

    expect(said).toContain('Described system')
    expect(said).toContain('Name')
    expect(said).toContain('shown before anything is drawn')
  })

  it('takes the words of an outline or a flowchart pasted in Mermaid', () => {
    useUi.setState({ describing: true })

    const said = renderToStaticMarkup(<DescribeSheet />)

    expect(said).toContain('Outline')
    expect(said).toContain('Paste Mermaid')
  })
})

describe('the kinds shown before anything is drawn', () => {
  const lines = outlineKinds(['API gateway', '  Payments service', '    Stripe'].join('\n'))

  it('grows to reach the line the person answered, even past what was said so far', () => {
    // The first kind said may be of the last line: the lines before it were read and left as guessed.
    expect(withKindAt([], 2, 'queue')).toEqual(['', '', 'queue'])
    expect(withKindAt(['service'], 0, 'database')).toEqual(['database'])
    expect(withKindAt(['service'], 1, 'database')).toEqual(['service', 'database'])
  })

  it('lists each thing of the outline with its name and a kind to change', () => {
    const said = renderToStaticMarkup(<DescribePreview lines={lines} overrides={[]} onKind={() => {}} />)

    expect(said).toContain('API gateway')
    expect(said).toContain('· Payments service')
    expect(said).toContain('· · Stripe')
    expect(said).toContain('Kind of API gateway')
    expect(said).toContain('Kind of Payments service')
    expect(said).toContain('Kind of Stripe')
  })

  it('stands each kind where the person put it, and offers every kind of the core', () => {
    const said = renderToStaticMarkup(<DescribePreview lines={lines} overrides={['', 'database', 'queue']} onKind={() => {}} />)

    expect(said).toContain('<option value="" selected="">API gateway (guessed)</option>')
    expect(said).toContain('<option value="unclassified">Decide later</option>')
    expect(said).toMatch(/<option[^>]*value="database"[^>]*selected|<option[^>]*selected[^>]*value="database"/)
    expect(said).toMatch(/<option[^>]*value="queue"[^>]*selected|<option[^>]*selected[^>]*value="queue"/)
    expect(said).toContain('Search index')
    expect(said).toContain('Identity provider')
    expect(said).toContain('CDN')
    expect(said).toContain('Event log')
  })

  it('keeps the describe dialog open when persistence is refused', async () => {
    const { createDiagramsState, useDiagrams, useDiagramStorage } = await import('../state/diagrams.ts')
    const { node } = await import('../testing/fixtures.ts')
    const entries = new Map<string, string>()
    const okStorage = {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => void entries.set(key, value),
      removeItem: (key: string) => void entries.delete(key),
    }
    useDiagrams.setState(createDiagramsState(), true)
    useDiagramStorage(okStorage)
    await useDiagrams.getState().importModel(model([node('orig', 'service')]), 'Existing')
    useDiagramStorage({
      ...okStorage,
      setItem: () => {
        throw new Error('full')
      },
    })
    useUi.setState({ describing: true })

    expect(await submitDescribed('outline', 'API gateway\n  Orders service', '', '', '', [], 'My system')).toBe(false)
    expect(useUi.getState().describing).toBe(true)
  })
})

describe('a line that reads as a sentence', () => {
  it('is known by the words a sentence leans on after its first word', () => {
    expect(holdsSentence(SENTENCE)).toBe(true)
    expect(holdsSentence(`Load balancer\n  Orders API\n    ${SENTENCE}`)).toBe(true)
    expect(holdsSentence(`- Orders API\n  - A nurse records the reading, and the doctor sees it.`)).toBe(true)
    expect(holdsSentence('Data isn’t stored, it’s sent on.')).toBe(true)
    expect(holdsSentence("Data isn't stored, it's sent on.")).toBe(true)
  })

  it('is not a name, however long, with commas or full stops, or written in lower case', () => {
    const names = [
      'Load balancer', 'Orders API', 'Node.js API', 'Node.js', 'St. Mary’s Hospital', 'Acme Inc.', 'Tata Consultancy Services Ltd.',
      'Orders DB, the primary', 'Stripe, Twilio, SendGrid', 'European Centre for Disease Prevention and Control',
      'Centers for Disease Control and Prevention', 'Secretary of State for Health and Social Care',
      'Ministry of Health, Community Development, Gender, Elderly and Children', 'National Institute for Health and Care Excellence',
      'search and discovery', 'point to point', 'auth as a service', 'it support', 'state of the art', 'the front of the house',
      'One serving cell (there are many around the world)', 'A Star Is Born', 'The Guardian', 'The Girl with the Dragon Tattoo',
      'Patients who have tested positive', 'Load balancer for the web tier.', 'Database for the orders.',
    ]
    for (const name of names) {
      for (const line of [name, `  ${name}`, `    ${name}`, `- ${name}`, `  - ${name}`]) expect(holdsSentence(line), line).toBe(false)
    }
    expect(holdsSentence(['Load balancer', '  Orders API', '    Orders DB', '    Session cache', '    Order events', '      Email provider'].join('\n'))).toBe(false)
  })

  it('is a short sentence written as one, and not the same words without the closing mark', () => {
    expect(holdsSentence('A nurse records blood pressure on a tablet.')).toBe(true)
    expect(holdsSentence('The run takes four hours on a normal night.')).toBe(true)
    expect(holdsSentence('A nurse records blood pressure on a tablet')).toBe(false)
    expect(holdsSentence('A Nurse Records Blood Pressure On A Tablet.')).toBe(false)
    expect(holdsSentence('The Ministry of the Interior.')).toBe(false)
  })

  it('hears words in lower case only, and nothing in a script without capitals', () => {
    expect(holdsSentence('THE DOCTOR REVIEWS THE RESULTS THE NEXT DAY.')).toBe(false)
    expect(holdsSentence('IT Helpdesk Is The First Port Of Call.')).toBe(false)
    expect(holdsSentence('现场工作人员访问村庄，在平板上记录血压，诊所医生第二天查看结果。')).toBe(false)
    expect(holdsSentence('フィールドワーカーが村を訪問し、タブレットで血圧を記録し、診療所の医師が翌日結果を確認します。')).toBe(false)
    expect(holdsSentence('एक क्षेत्रीय कार्यकर्ता गाँव का दौरा करता है, टैबलेट पर रक्तचाप रिकॉर्ड करता है।')).toBe(false)
    expect(holdsSentence('   \n\n')).toBe(false)
  })
})

// The sheet drawn again after each change, the way a page answers a key press: the controls are the ones the last draw gave out.
type Control = {
  name?: string
  children?: unknown
  'aria-label'?: string
  disabled?: boolean
  value?: string
  onClick: () => void
  onChange: (event: { target: { value: string } }) => void
}

function sheet() {
  const hooks = hookSlots()
  const draw = () => {
    hooks.reset()
    vi.mocked(jsxDEV).mockClear()
    active = hooks
    try {
      return renderToStaticMarkup(<DescribeSheet />)
    } finally {
      active = undefined
    }
  }
  const control = (tag: string, name: string) => {
    const found = vi
      .mocked(jsxDEV)
      .mock.calls.flatMap(([type, props]) => (type === tag ? [props as Control] : []))
      .find((props) => props.name === name || props['aria-label'] === name || props.children === name)
    if (!found) throw new Error(`Missing ${tag} “${name}”`)
    return found
  }
  draw()
  return {
    draw,
    control,
    write: (value: string) => {
      control('textarea', 'outline').onChange({ target: { value } })
      return draw()
    },
    press: (name: string) => {
      control('button', name).onClick()
      return draw()
    },
  }
}

// What the sheet says aloud: the words of its one status line, or the empty string where it says nothing.
const said = (html: string) => html.match(/<p[^>]*role="status"[^>]*>([^<]*)<\/p>/)?.[1] ?? undefined

describe('the hint for a sentence in the outline', () => {
  const example = 'Load balancer\n  Orders API\n    Orders DB'
  const hint = 'A line of this reads as a sentence. An outline names one thing a line.'
  const kept = 'The example is in the box. Your text is kept until you put it back.'

  beforeEach(() => {
    useDiagram.setState(createInitialState(), true)
    useDiagram.setState({ model: model([]) })
    useUi.setState({ tool: 'select', selected: { nodes: [], edges: [] }, linkFrom: null, saved: 'idle', toasts: [], describing: true })
  })

  it('is not there for the outline as it comes, or for a long name, and comes with a sentence and stays the same while more is typed', () => {
    const view = sheet()
    expect(view.draw()).not.toContain('Use the example')
    view.write('Load balancer\n  Orders API\n    European Centre for Disease Prevention and Control')
    expect(said(view.draw())).toBe('')
    view.write(SENTENCE)
    const shown = view.draw()
    expect(said(shown)).toBe(hint)
    expect(shown.match(/role="status"/g)).toHaveLength(1)
    expect(shown).toContain('Use the example')
    for (const line of ['Load balancer', '· Orders API', '· · Orders DB']) expect(shown).toContain(line)
    view.write(`${SENTENCE} The next week.`)
    expect(said(view.draw())).toBe(hint)
    view.write('Load balancer\n  Orders API')
    expect(said(view.draw())).toBe('')
  })

  it('still shows the types of what was typed, with Draw it ready', () => {
    const view = sheet()
    view.write(SENTENCE)
    expect(view.control('button', 'Show types and connections').disabled).toBe(false)
    view.press('Show types and connections')
    expect(said(view.draw())).toBe(hint)
    expect(view.control('button', 'Draw it').disabled).toBe(false)
    expect(view.draw()).toContain(`Kind of ${SENTENCE}`)
  })

  it('puts the example in the box by one press, and the typed text back by another, also after a visit to Paste Mermaid', () => {
    const view = sheet()
    view.write(SENTENCE)
    view.press('Use the example')
    expect(view.control('textarea', 'outline').value).toBe(example)
    expect(said(view.draw())).toBe(kept)
    expect(view.draw()).not.toContain('Use the example')
    view.press('Paste Mermaid')
    expect(said(view.draw())).toBeUndefined()
    expect(view.draw()).not.toContain('Put back your text')
    view.press('Outline')
    expect(view.control('textarea', 'outline').value).toBe(example)
    expect(said(view.draw())).toBe(kept)
    view.press('Put back your text')
    expect(view.control('textarea', 'outline').value).toBe(SENTENCE)
    expect(said(view.draw())).toBe(hint)
    expect(view.draw()).toContain('Use the example')
    view.press('Use the example')
    expect(view.control('textarea', 'outline').value).toBe(example)
    view.press('Put back your text')
    expect(view.control('textarea', 'outline').value).toBe(SENTENCE)
  })

  it('keeps the text that was typed through a change made to the example, until it is put back', () => {
    const view = sheet()
    view.write(SENTENCE)
    view.press('Use the example')
    view.write(`${example}\n    Session cache`)
    expect(said(view.draw())).toBe(kept)
    view.press('Put back your text')
    expect(view.control('textarea', 'outline').value).toBe(SENTENCE)
  })

  it('draws what was typed when the hint is left alone', async () => {
    const entries = new Map<string, string>()
    useDiagramStorage({
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => void entries.set(key, value),
      removeItem: (key: string) => void entries.delete(key),
    })
    useDiagrams.setState(createDiagramsState(), true)
    useDiagrams.setState({ id: 'current' })
    const view = sheet()
    view.write(SENTENCE)
    view.press('Show types and connections')
    view.press('Draw it')
    await vi.waitFor(() => expect(view.draw()).toBe(''))
    expect(useDiagram.getState().model.nodes.map(({ name }) => name)).toEqual([SENTENCE])
  })
})

describe('outline connections', () => {
  const outline = 'Client app\n  Orders API\n    Real-time stream\n    Billing API'

  it('shows directed suggestions and native selects for keyboard editing', () => {
    const html = renderToStaticMarkup(<OutlineConnections outline={outline} overrides={[]} interactions={{}} onChange={() => {}} />)
    expect(html).toContain('Orders API → Real-time stream')
    expect(html).toContain('aria-label="Interaction from Orders API to Billing API"')
    expect(html).toContain('value="sends" selected=""')
    expect(html).toContain('value="call" selected=""')
    expect(html).toContain('value="unspecified"')
  })

  it('updates suggestions on type changes while retaining explicit choices', () => {
    const html = renderToStaticMarkup(<OutlineConnections outline={outline} overrides={['', '', 'cache', 'queue']} interactions={{ 3: 'unspecified' }} onChange={() => {}} />)
    expect(html).toContain('value="reads" selected=""')
    expect(html).toContain('value="unspecified" selected=""')
    expect(html).not.toContain('value="sends" selected=""')
  })
})
