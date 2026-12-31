import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_RESOURCE_FILE_BYTES } from '../io/resources/resourceFile.ts'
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

import { DescribePreview } from './DescribePreview.tsx'
import { DescribeSheet, OutlineConnections } from './DescribeSheet.tsx'
import { afterPause, holdsSentence, SENTENCE_PAUSE, submitDescribed, watchOutlineInput, withKindAt } from './describeKinds.ts'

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

  it('is one stop for Tab in its row of tabs, and says which panel they fill', () => {
    useUi.setState({ describing: true })

    const said = renderToStaticMarkup(<DescribeSheet />)
    const tabs = [...said.matchAll(/role="tab" [^>]*/g)].map(([tab]) => [/tabindex="(-?\d)"/i.exec(tab)?.[1], tab.includes('aria-controls="describe-tab-panel"')])

    expect(tabs).toEqual([['0', true], ['-1', true], ['-1', true]])
    expect(said).toContain('role="tabpanel" id="describe-tab-panel" aria-labelledby="describe-tab-outline"')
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
  const saidByTheReview = 'A nurse opens the app. The doctor sees the results on a screen.'

  it('is known by signs a name does not have, and only when the line ends as a sentence does', () => {
    for (const line of [
      SENTENCE,
      saidByTheReview,
      `Every week, ${SENTENCE}`,
      `${SENTENCE} The nurse uses an Android tablet.`,
      'Payment is taken and an email is sent.',
      'Is the pharmacy open?',
      'A customer places an order and the order is sent to the warehouse.',
      'The system doesn’t share the address with the lab.',
      "The system doesn't share the address with the lab.",
      'We send an invoice, but the customer has not paid.',
      'Field workers visit villages and they record readings.',
      `${SENTENCE} The nurse`,
      `${SENTENCE} The nurse calls the patient if the pressure is high.`,
      'Payment is taken. An email ',
      'Is the lab open? The nurse ',
    ]) {
      expect(holdsSentence(line), line).toBe(true)
    }
    expect(holdsSentence(`Load balancer\n  Orders API\n    ${SENTENCE}`)).toBe(true)
    expect(holdsSentence(`- Orders API\n  - ${saidByTheReview}`)).toBe(true)
  })

  it('is not known by articles and joining words alone, nor without a closing mark', () => {
    for (const line of [
      'The doctor reviews the results the next day.',
      'Payment is taken and an email is sent',
      'A nurse records blood pressure on a tablet.',
      'Records for our U.S. clinics',
      "Tablets our St. John's nurses use",
      'IS Dept. database',
      'Know your customer, etc.',
      'Consent that must be signed.',
      'Have I Been Pwned?',
      'Front of the app',
      'Front of the a',
      'Users who have not paid',
      'Orders that are late and have not shipped',
    ]) {
      expect(holdsSentence(line), line).toBe(false)
    }
    expect(holdsSentence(['Load balancer', '  Orders API', '    Orders DB', '    Session cache', '    Order events', '      Email provider'].join('\n'))).toBe(false)
  })

  it('is not a name, however long or official, with commas or full stops, or in lower case', () => {
    const names = [
      'Load balancer', 'Orders API', 'Node.js API', 'Node.js', 'St. Mary’s Hospital', 'Acme Inc.', 'Tata Consultancy Services Ltd.',
      'Orders DB, the primary', 'Stripe, Twilio, SendGrid', 'European Centre for Disease Prevention and Control',
      'Centers for Disease Control and Prevention', 'Secretary of State for Health and Social Care',
      'Ministry of Health, Community Development, Gender, Elderly and Children', 'National Institute for Health and Care Excellence',
      'search and discovery', 'point to point', 'auth as a service', 'it support', 'state of the art', 'the front of the house',
      'One serving cell (there are many around the world)', 'A Star Is Born', 'The Guardian', 'The Girl with the Dragon Tattoo',
      'Patients who have tested positive', 'Load balancer for the web tier.', 'Database for the orders.',
      'Department of Health of the Republic of the Philippines',
      'Executive Office of the President of the United States',
      'Office of the Secretary of the Navy',
      'Queue between the API and the worker',
      'Sync with the EHR of the hospital',
      'Ministry of Health of the Republic of the Union of Myanmar',
      'department of health of the republic of the philippines',
      'office of the secretary of the navy',
      'queue between the api and the worker',
      'Serviço a cliente a distância', 'Servizio di assistenza a domicilio', 'My Health Record', 'Yahoo!',
    ]
    for (const name of names) {
      for (const line of [name, `${name}.`, `  ${name}.`, `- ${name}.`, `    - ${name}.`]) expect(holdsSentence(line), line).toBe(false)
    }
  })

  it('is not started by a full stop inside a name, with or without more words after it', () => {
    const names = [
      'St. John’s Hospital', 'Dr. Smith’s clinic', 'No. 4 Main Street', 'Node.js API', 'Acme Inc. Billing of the North',
      'St. John’s Hospital for the children of the north', 'Dr. Smith’s clinic at the corner of the high street',
      'No. 4 Main Street, the north entrance', 'Node.js API for the orders of the clinic', 'Acme Inc. Billing of the North and the East',
      'U.S. Department of State', 'Mr. and Mrs. Smith', 'Version 2.0 of the API', 'Example 3.5 percent of the total',
    ]
    for (const name of names) {
      for (const line of [name, `${name}.`, `  ${name}.`, `- ${name}.`]) expect(holdsSentence(line), line).toBe(false)
    }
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

describe('the pause before the outline is read again', () => {
  it('reads the pending sentence on the next key after a lost pointer release', () => {
    vi.useFakeTimers()
    const target = new EventTarget()
    const read = vi.fn()
    const pause = afterPause(read)
    const stop = watchOutlineInput(target, pause)
    try {
      pause.typed(SENTENCE)
      target.dispatchEvent(new Event('pointerdown'))
      vi.advanceTimersByTime(SENTENCE_PAUSE)
      expect(read).not.toHaveBeenCalled()
      target.dispatchEvent(new Event('keydown'))
      vi.advanceTimersByTime(1)
      expect(read.mock.calls).toEqual([[SENTENCE]])
    } finally {
      stop()
      vi.useRealTimers()
    }
  })

  it('reads nothing while a pointer is down, and what was due once it is up, in a moment and not under the press', () => {
    vi.useFakeTimers()
    try {
      const read = vi.fn()
      const pause = afterPause(read)
      pause.typed('A field')
      pause.hold()
      vi.advanceTimersByTime(SENTENCE_PAUSE * 2)
      expect(read).not.toHaveBeenCalled()
      pause.release()
      expect(read).not.toHaveBeenCalled()
      vi.advanceTimersByTime(1)
      expect(read.mock.calls).toEqual([['A field']])
      pause.typed('A field worker')
      pause.hold()
      pause.release()
      vi.advanceTimersByTime(SENTENCE_PAUSE)
      expect(read.mock.calls).toEqual([['A field'], ['A field worker']])
    } finally {
      vi.useRealTimers()
    }
  })

  it('waits for a pause in typing that starts again with each key, and reads at once when the box is left or switched', () => {
    vi.useFakeTimers()
    try {
      const read = vi.fn()
      const pause = afterPause(read)
      pause.typed('A')
      vi.advanceTimersByTime(SENTENCE_PAUSE - 1)
      pause.typed('A f')
      vi.advanceTimersByTime(SENTENCE_PAUSE - 1)
      expect(read).not.toHaveBeenCalled()
      vi.advanceTimersByTime(1)
      expect(read.mock.calls).toEqual([['A f']])
      pause.typed('A fi')
      pause.now('A field')
      expect(read.mock.calls).toEqual([['A f'], ['A field']])
      vi.advanceTimersByTime(SENTENCE_PAUSE)
      expect(read).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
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
  onBlur: () => void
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
  const write = (value: string) => {
    control('textarea', 'outline').onChange({ target: { value } })
    return draw()
  }
  draw()
  return {
    draw,
    control,
    write,
    // Each key of the text, one change a key.
    keys: (text: string) => {
      for (let at = 1; at <= text.length; at++) write(text.slice(0, at))
      return draw()
    },
    press: (name: string) => {
      control('button', name).onClick()
      return draw()
    },
    leave: () => {
      control('textarea', 'outline').onBlur()
      return draw()
    },
    box: () => control('textarea', 'outline').value,
  }
}

// What the sheet says aloud: the words of its one status line, or the empty string where it says nothing.
const said = (html: string) => html.match(/<p[^>]*role="status"[^>]*>([^<]*)<\/p>/)?.[1] ?? undefined

describe('the hint for a sentence in the outline', () => {
  const example = 'Load balancer\n  Orders API\n    Orders DB'
  /** An outline built on the example, the way the hint invites. */
  const built = `${example}\n    Results cache\n  Clinic dashboard\nTablet app`
  const hint = 'One line reads like a sentence. Write one thing on each line.'
  const kept = 'The example is in the box. Your own text is kept in this sheet until you put it back.'
  const second = 'We then send the results to the lab, and they call our nurse.'
  const saidByTheReview = 'A nurse opens the app. The doctor sees the results on a screen.'

  beforeEach(() => {
    vi.useFakeTimers()
    useDiagram.setState(createInitialState(), true)
    useDiagram.setState({ model: model([]) })
    useUi.setState({ tool: 'select', selected: { nodes: [], edges: [] }, linkFrom: null, saved: 'idle', toasts: [], describing: true })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  // The pause after the last key goes by.
  const rest = (view: ReturnType<typeof sheet>) => {
    vi.advanceTimersByTime(SENTENCE_PAUSE)
    return view.draw()
  }

  it('is not there for the outline as it comes, or for a long name, and comes after a pause in typing', () => {
    const view = sheet()
    expect(said(view.draw())).toBe('')
    view.write('Load balancer\n  Orders API\n    Department of Health of the Republic of the Philippines')
    expect(said(rest(view))).toBe('')
    expect(view.draw()).not.toContain('Use the example')
    view.keys(SENTENCE)
    expect(said(view.draw())).toBe('')
    const shown = rest(view)
    expect(said(shown)).toBe(hint)
    expect(shown.match(/role="status"/g)).toHaveLength(1)
    expect(shown).toContain('Use the example')
    for (const line of ['Load balancer', '· Orders API', '· · Orders DB']) expect(shown).toContain(line)
  })

  it('once shown, stays while the text still reads as a sentence, and goes at the pause where it no longer does', () => {
    const view = sheet()
    view.keys(SENTENCE)
    rest(view)
    view.write(`${SENTENCE} The next week.`)
    expect(said(view.draw())).toBe(hint)
    expect(said(rest(view))).toBe(hint)
    view.write('Load balancer\n  Orders API')
    expect(said(view.draw())).toBe(hint)
    expect(said(rest(view))).toBe('')
  })

  it('is said once while a sentence is typed key by key, through a pause after its first full stop', () => {
    const view = sheet()
    view.keys(saidByTheReview.slice(0, 'A nurse opens the app.'.length))
    expect(said(view.draw())).toBe('')
    expect(said(rest(view))).toBe('')
    view.keys(saidByTheReview)
    expect(said(view.draw())).toBe('')
    expect(said(rest(view))).toBe(hint)
    view.write(`${saidByTheReview} The nurse is told.`)
    expect(said(rest(view))).toBe(hint)
  })

  it('is said once while more is typed on the same line after the finished sentence, with a pause after each part', () => {
    const view = sheet()
    const heard: (string | undefined)[] = []
    const after = (html: string) => {
      heard.push(said(html))
      return html
    }
    after(view.keys(SENTENCE))
    after(rest(view))
    after(view.write(`${SENTENCE} The nurse`))
    after(rest(view))
    after(view.write(`${SENTENCE} The nurse calls the patient if the pressure is high.`))
    after(rest(view))
    expect(heard).toEqual(['', hint, hint, hint, hint, hint])
  })

  it('says nothing for a name that grows an article on its way', () => {
    const view = sheet()
    for (const typed of ['Front of', 'Front of the a', 'Front of the app']) {
      view.keys(typed)
      expect(said(view.draw())).toBe('')
      expect(said(rest(view))).toBe('')
    }
    expect(view.draw()).not.toContain('Use the example')
  })

  it('is read after the pause when the box is left, and not in the moment of leaving it', () => {
    const view = sheet()
    view.keys(SENTENCE)
    expect(said(view.leave())).toBe('')
    expect(said(rest(view))).toBe(hint)
  })

  it('keeps the person’s own text and the example side by side, each with its latest words, however often the press is used', () => {
    const view = sheet()
    view.keys(SENTENCE)
    rest(view)
    view.press('Use the example')
    expect(view.box()).toBe(example)
    expect(said(view.draw())).toBe(kept)
    view.keys(second)
    expect(said(rest(view))).toBe(hint)
    view.press('Put back your text')
    expect(view.box()).toBe(SENTENCE)
    view.press('Use the example')
    expect(view.box()).toBe(second)
    view.press('Put back your text')
    expect(view.box()).toBe(SENTENCE)
    view.press('Use the example')
    expect(view.box()).toBe(second)
  })

  it('keeps an outline built on the example after the person’s own text is put back', () => {
    const view = sheet()
    view.keys(SENTENCE)
    rest(view)
    view.press('Use the example')
    view.write(built)
    view.press('Put back your text')
    expect(view.box()).toBe(SENTENCE)
    expect(said(view.draw())).toBe(hint)
    view.press('Use the example')
    expect(view.box()).toBe(built)
  })

  it('keeps the way back to the example side when the person’s own text no longer reads as a sentence', () => {
    const view = sheet()
    view.keys(SENTENCE)
    rest(view)
    view.press('Use the example')
    view.write(built)
    view.press('Put back your text')
    view.write('Load balancer\n  Orders API')
    expect(said(rest(view))).toBe('')
    view.press('Use the example')
    expect(view.box()).toBe(built)
  })

  it('keeps both through Paste Mermaid and the deployed file', () => {
    const view = sheet()
    view.keys(SENTENCE)
    rest(view)
    view.press('Use the example')
    view.write(built)
    view.press('Paste Mermaid')
    expect(said(view.draw())).toBeUndefined()
    view.press('From deployed file')
    expect(view.draw()).not.toContain('Put back your text')
    view.press('Outline')
    expect(view.box()).toBe(built)
    expect(said(view.draw())).toBe(kept)
    view.press('Put back your text')
    expect(view.box()).toBe(SENTENCE)
    view.press('Use the example')
    expect(view.box()).toBe(built)
  })

  it('still shows the types of what is in the box, with Draw it ready', () => {
    const view = sheet()
    view.keys(SENTENCE)
    rest(view)
    expect(view.control('button', 'Show types and connections').disabled).toBe(false)
    view.press('Show types and connections')
    expect(said(view.draw())).toBe(hint)
    expect(view.control('button', 'Draw it').disabled).toBe(false)
    expect(view.draw()).toContain(`Kind of ${SENTENCE}`)
  })

  it('draws the sentence as it was typed when the hint is left alone', async () => {
    const entries = new Map<string, string>()
    useDiagramStorage({
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => void entries.set(key, value),
      removeItem: (key: string) => void entries.delete(key),
    })
    useDiagrams.setState(createDiagramsState(), true)
    useDiagrams.setState({ id: 'current' })
    const view = sheet()
    view.keys(SENTENCE)
    rest(view)
    view.press('Show types and connections')
    view.press('Draw it')
    await vi.waitFor(() => expect(view.draw()).toBe(''))
    expect(useDiagram.getState().model.nodes.map(({ name }) => name)).toEqual([SENTENCE])
  })

  it('draws what is in the box, so an outline built on the example draws and not the sentence', async () => {
    const entries = new Map<string, string>()
    useDiagramStorage({
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => void entries.set(key, value),
      removeItem: (key: string) => void entries.delete(key),
    })
    useDiagrams.setState(createDiagramsState(), true)
    useDiagrams.setState({ id: 'current' })
    const view = sheet()
    view.keys(SENTENCE)
    rest(view)
    view.press('Use the example')
    view.write(built)
    view.press('Show types and connections')
    expect(view.draw()).toContain('Kind of Tablet app')
    view.press('Draw it')
    await vi.waitFor(() => expect(view.draw()).toBe(''))
    expect(useDiagram.getState().model.nodes.map(({ name }) => name)).toEqual(['Load balancer', 'Orders API', 'Orders DB', 'Results cache', 'Clinic dashboard', 'Tablet app'])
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

describe('the deployed file size bound in DescribeSheet', () => {
  type FileInput = { id?: string; onChange?: (event: { target: { value: string; files?: File[] } }) => void }

  beforeEach(() => {
    vi.stubGlobal('document', Object.assign(new EventTarget(), { getElementById: vi.fn(() => null), querySelector: vi.fn(() => null) }))
    useDiagram.setState(createInitialState(), true)
    useDiagram.setState({ model: model([]) })
    useUi.setState({ describing: true, toasts: [] })
  })

  afterEach(() => vi.unstubAllGlobals())

  it('refuses a deployed file over 5 MiB before calling text() and stays usable for a smaller file', async () => {
    const view = sheet()
    view.press('From deployed file')
    const choose = (file: File) => {
      const input = vi.mocked(jsxDEV).mock.calls
        .flatMap(([type, props]) => (type === 'input' ? [props as FileInput] : []))
        .find((props) => props.id === 'describe-deployed-file')
      if (!input?.onChange) throw new Error('Missing input describe-deployed-file')
      const target = { value: file.name, files: [file] }
      input.onChange({ target })
      expect(target.value).toBe('')
    }

    choose(new File(['services: {}'], 'alpha.yml'))
    await vi.waitFor(() => expect(view.draw()).toContain('Chosen: alpha.yml'))
    const huge = new File([new Uint8Array(MAX_RESOURCE_FILE_BYTES + 1)], 'huge-compose.yml')
    const read = vi.spyOn(huge, 'text')
    choose(huge)

    await vi.waitFor(() => {
      const html = view.draw()
      expect(html).toContain('role="status"')
      expect(html).toContain('&quot;huge-compose.yml&quot; is larger than 5 MiB.')
      expect(html).toContain('Open a smaller file.')
      expect(html).not.toContain('Chosen: alpha.yml')
      expect(view.control('button', 'Draw it').disabled).toBe(true)
    }, { interval: 5 })
    expect(read).not.toHaveBeenCalled()
    expect(useUi.getState().describing).toBe(true)

    choose(new File(['services:\n  web:\n    image: nginx\n'], 'web.yml'))
    await vi.waitFor(() => {
      const html = view.draw()
      expect(html).toContain('Chosen: web.yml (change…)')
      expect(html).toContain('value="web"')
      expect(html).toMatch(/<input[^>]*id="describe-deployed-file"[^>]*hidden=""/)
      expect(html).not.toContain('is larger than 5 MiB.')
    }, { interval: 5 })
  })
})
