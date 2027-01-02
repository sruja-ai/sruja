import { beforeEach, describe, expect, it } from 'vitest'
import { useUi } from './ui.ts'

beforeEach(() => {
  useUi.setState({ selected: { nodes: [], edges: [] }, tab: 'review', toasts: [] })
})

const now = () => useUi.getState()

describe('a diagram blocks are moved to', () => {
  it('is remembered from the blocks it is started for, until it has a name', () => {
    now().setDetail({ kind: 'move', blocks: ['svc1'] })
    expect(now().detail).toEqual({ kind: 'move', blocks: ['svc1'] })

    now().setDetail({ kind: 'move', blocks: ['svc1', 'db1'] })
    expect(now().detail).toEqual({ kind: 'move', blocks: ['svc1', 'db1'] })

    now().setDetail(null)
    expect(now().detail).toBeNull()
  })
})

describe('the inbox sheet', () => {
  it('opens and closes', () => {
    expect(now().inbox).toBe(false)
    now().setInbox(true)
    expect(now().inbox).toBe(true)
    now().setInbox(false)
    expect(now().inbox).toBe(false)
  })
})

describe('the panel state', () => {
  it.each([
    ['following a finding', () => now().select({ edges: ['e1'] }, { keepTab: true })],
    ['opening properties', () => now().setTab('properties')],
    ['picking a block', () => now().setSelected('nodes', 'svc1', true)],
    ['pressing a badge', () => now().showQuestions({ node: 'svc1' }, [])],
  ] as const)('dismisses only the example confirmation when %s', (_, inspect) => {
    now().toast('success', 'Example opened', { dismissOnInspect: true })
    now().toast('error', 'Save failed')
    now().toast('success', 'Question dismissed', { action: { label: 'Undo', run: () => undefined } })
    now().select({})
    expect(now().toasts).toHaveLength(3)
    inspect()
    expect(now().toasts.map((toast) => toast.message)).toEqual(['Save failed', 'Question dismissed'])
  })

  it('opens the properties of what is picked on the canvas, as it starts on the questions', () => {
    expect(now().tab).toBe('review')

    now().setSelected('nodes', 'svc1', true)
    expect(now().selected).toEqual({ nodes: ['svc1'], edges: [] })
    expect(now().tab).toBe('properties')

    useUi.setState({ selected: { nodes: [], edges: [] } })
    now().setSelected('edges', 'e1', true)
    expect(now().selected).toEqual({ nodes: [], edges: ['e1'] })
    expect(now().tab).toBe('properties')
  })

  it('leaves the tab alone when something is put out of selection', () => {
    now().setSelected('nodes', 'svc1', true)
    useUi.setState({ tab: 'review' })

    now().setSelected('nodes', 'svc1', false)
    expect(now().selected).toEqual({ nodes: [], edges: [] })
    expect(now().tab).toBe('review')
  })

  // Drawing and reviewing are separate concerns over one drawing: going from one to the other puts
  // nothing of the drawing or of what was picked away (the diagramming review, P1.1).
  it('opening the review, and putting it away again, keeps what was picked', () => {
    now().setSelected('nodes', 'svc1', true)
    useUi.setState({ selected: { nodes: [], edges: ['e1'] } })

    now().showReview()
    expect(now().selected).toEqual({ nodes: [], edges: ['e1'] })
    expect(now().tab).toBe('review')

    now().togglePanel()
    expect(now().selected).toEqual({ nodes: [], edges: ['e1'] })
    expect(now().tab).toBe('review')
  })

  it('opens the properties of a block that was just added from the palette', () => {
    now().select({ nodes: ['svc1'] })
    expect(now().tab).toBe('properties')
  })

  it('keeps the tab that is open when asked to, and when the selection is only cleared', () => {
    now().select({ edges: ['e1'] }, { keepTab: true })
    expect(now().selected).toEqual({ nodes: [], edges: ['e1'] })
    expect(now().tab).toBe('review')

    useUi.setState({ tab: 'properties' })
    now().select({})
    expect(now().selected).toEqual({ nodes: [], edges: [] })
    expect(now().tab).toBe('properties')
  })

  it('hides both side panels for a clean canvas, and brings back the ones that were open', () => {
    useUi.setState({ paletteOpen: true, panelOpen: true })

    now().toggleAllPanels()
    expect([now().paletteOpen, now().panelOpen]).toEqual([false, false])
    now().toggleAllPanels()
    expect([now().paletteOpen, now().panelOpen]).toEqual([true, true])

    useUi.setState({ paletteOpen: false, panelOpen: true })
    now().toggleAllPanels()
    now().toggleAllPanels()
    expect([now().paletteOpen, now().panelOpen]).toEqual([false, true])
  })

  it('takes as the person\u2019s own each panel they show or hide by hand, and only then', () => {
    useUi.setState({ paletteOpen: false, panelOpen: false, panelsChosen: { palette: false, panel: false } })

    now().togglePalette()
    expect([now().paletteOpen, now().panelsChosen]).toEqual([true, { palette: true, panel: false }])

    now().toggleAllPanels()
    now().toggleAllPanels()
    expect([now().paletteOpen, now().panelsChosen]).toEqual([true, { palette: true, panel: true }])
  })

  it('puts away, in a window too narrow for them, a panel the person has said nothing about, and shows it again in a wide one', () => {
    useUi.setState({ paletteOpen: true, panelOpen: true, panelsChosen: { palette: false, panel: false } })

    now().followWindow(true)
    expect([now().paletteOpen, now().panelOpen]).toEqual([false, false])

    now().followWindow(false)
    expect([now().paletteOpen, now().panelOpen]).toEqual([false, true])

    // One shown by hand stays shown, whatever the window is. The other goes on following it.
    now().togglePalette()
    now().followWindow(false)
    expect([now().paletteOpen, now().panelOpen]).toEqual([true, true])
    now().followWindow(true)
    expect([now().paletteOpen, now().panelOpen]).toEqual([true, false])
  })

  it('shows the review on its questions from somewhere else, and takes it from then on as the person\u2019s own', () => {
    useUi.setState({ paletteOpen: false, panelOpen: false, tab: 'properties', panelsChosen: { palette: false, panel: false } })

    now().showReview()
    expect([now().panelOpen, now().tab, now().panelsChosen]).toEqual([true, 'review', { palette: false, panel: true }])

    // Shown by hand now, so it stays when the window is too narrow for it.
    now().followWindow(true)
    expect([now().paletteOpen, now().panelOpen]).toEqual([false, true])
  })

  it('only turns a review panel that is already on show to its questions, which is no decision to keep it shown', () => {
    useUi.setState({ paletteOpen: true, panelOpen: true, tab: 'properties', panelsChosen: { palette: false, panel: false } })

    now().showReview()
    expect([now().panelOpen, now().tab, now().panelsChosen]).toEqual([true, 'review', { palette: false, panel: false }])

    now().followWindow(true)
    expect([now().paletteOpen, now().panelOpen]).toEqual([false, false])
  })

  it('starts with the blocks panel following the window, and holds the names asked for in a window that folds it away', () => {
    expect(now().paletteNamesByHand).toBe(false)

    now().setPaletteNamesByHand(true)
    expect(now().paletteNamesByHand).toBe(true)

    now().setPaletteNamesByHand(false)
    expect(now().paletteNamesByHand).toBe(false)
  })

  describe('the right-hand workspace', () => {
    beforeEach(() => {
      useUi.setState({ panelOpen: true, drawingChat: 'closed', askAi: 'closed', panelsChosen: { palette: false, panel: true } })
    })

    it('shows one right panel at a time and keeps the others minimized', () => {
      now().showChat('drawingChat')
      expect([now().panelOpen, now().drawingChat, now().askAi]).toEqual([false, 'visible', 'closed'])

      now().showReview()
      expect([now().panelOpen, now().drawingChat, now().askAi]).toEqual([true, 'minimized', 'closed'])

      now().showChat('askAi')
      expect([now().panelOpen, now().drawingChat, now().askAi]).toEqual([false, 'minimized', 'visible'])

      now().togglePanel()
      expect([now().panelOpen, now().drawingChat, now().askAi]).toEqual([true, 'minimized', 'minimized'])
    })

    it('puts the chat away when a question badge opens Review', () => {
      now().showChat('askAi')
      now().showQuestions({ node: 'api' }, ['missing-timeout'])
      expect(now().panelOpen).toBe(true)
      expect(now().askAi).toBe('minimized')
    })

    it('does not reopen the review over a visible drawing chat or Ask AI when the window changes', () => {
      useUi.setState({ panelOpen: false, panelsChosen: { palette: false, panel: false }, drawingChat: 'visible' })
      now().followWindow(false)
      expect(now().panelOpen).toBe(false)

      useUi.setState({ drawingChat: 'minimized', askAi: 'visible' })
      now().followWindow(false)
      expect(now().panelOpen).toBe(false)
    })
  })

  it('starts with the map following the window, and holds the whole map asked for in a window that keeps it a rail', () => {
    expect(now().mapByHand).toBe(false)

    now().setMapByHand(true)
    expect(now().mapByHand).toBe(true)

    now().setMapByHand(false)
    expect(now().mapByHand).toBe(false)
  })

  it('remembers the blocks used lately, most recent first, and only a handful of them', () => {
    for (const type of ['queue', 'database', 'service', 'cache', 'queue', 'externalSystem', 'loadBalancer', 'database', 'cache']) now().noteUsed(type)

    expect(now().recent).toEqual(['cache', 'database', 'loadBalancer', 'externalSystem', 'queue', 'service'])
  })

  describe('a badge on the canvas', () => {
    const badge = { isConnected: true } as Element

    beforeEach(() => {
      useUi.setState({ paletteOpen: true, panelOpen: false, tab: 'properties', panelsChosen: { palette: false, panel: false }, selected: { nodes: ['other'], edges: [] }, reviewOpen: [], reviewFocus: null, questionTip: null })
    })

    it('shows the review at what it is about, as the way to the review from the status line does, and picks out the block or connection it is on', () => {
      now().showQuestions({ node: 'svc1' }, [])

      expect([now().panelOpen, now().tab, now().panelsChosen]).toEqual([true, 'review', { palette: false, panel: true }])
      expect(now().selected).toEqual({ nodes: ['svc1'], edges: [] })

      // Already on show by hand, so showing it again is no decision to keep it shown.
      useUi.setState({ panelOpen: true, panelsChosen: { palette: false, panel: false }, tab: 'flows' })
      now().showQuestions({ edge: 'svc1->db1' }, [])

      expect([now().panelOpen, now().tab, now().panelsChosen]).toEqual([true, 'review', { palette: false, panel: false }])
      expect(now().selected).toEqual({ nodes: [], edges: ['svc1->db1'] })
    })

    it('opens the cards it stands for, and keeps the ones already open', () => {
      useUi.setState({ reviewOpen: ['kept'] })

      now().showQuestions({ node: 'svc1' }, ['one', 'kept'])
      expect(now().reviewOpen).toEqual(['kept', 'one'])

      now().showQuestions({ node: 'svc1' }, ['two'])
      expect(now().reviewOpen).toEqual(['kept', 'one', 'two'])
    })

    it('is remembered with its cards, and with whether the keys pressed it, until the mark goes', () => {
      now().showQuestions({ node: 'svc1' }, ['one', 'two'])
      expect(now().reviewFocus).toEqual({ target: 'svc1', keys: ['one', 'two'], byKeys: false, at: expect.any(Number) })

      now().showQuestions({ node: 'svc1' }, ['one'], true)
      expect(now().reviewFocus).toMatchObject({ target: 'svc1', keys: ['one'], byKeys: true })

      now().setReviewFocus(null)
      expect(now().reviewFocus).toBeNull()
    })

    it('is remembered while the pointer rests on it or the keys hold it, for the list of its questions beside it', () => {
      const held = { isConnected: true } as Element

      now().restOnBadge('svc1', badge)
      expect(now().questionTip).toEqual({ target: 'svc1', anchor: badge })

      // The pointer leaves one badge while the keys hold another: the list of the one held stays.
      now().restOnBadge('db1', held)
      now().leaveBadge('svc1')
      expect(now().questionTip).toEqual({ target: 'db1', anchor: held })

      now().leaveBadge('db1')
      expect(now().questionTip).toBeNull()
    })
  })

  it('follows the computer\'s own setting until another theme is chosen', () => {
    expect(now().theme).toBe('system')

    now().setTheme('projector')
    expect(now().theme).toBe('projector')
  })

  it('has the view follow the whole diagram from the start, until it is moved by hand, and again from the next fit of it', () => {
    expect(now().viewFollows).toBe(true)

    now().setViewFollows(false)
    expect(now().viewFollows).toBe(false)

    now().setViewFollows(true)
    expect(now().viewFollows).toBe(true)
  })

  it('defaults to view-friendly mode on a phone, and holds whatever the person chooses by hand', () => {
    expect(now().viewOnly).toBe(false)

    now().followPhone(true)
    expect(now().viewOnly).toBe(true)

    now().followPhone(false)
    expect(now().viewOnly).toBe(false)

    // Once toggled by hand, resizing the window leaves the person's choice alone.
    now().followPhone(true)
    now().toggleViewOnly()
    expect(now().viewOnly).toBe(false)
    now().followPhone(true)
    expect(now().viewOnly).toBe(false)
  })
})

describe('messages', () => {
  const messages = () => now().toasts.map((toast) => toast.message)

  it('show the same message once, however many times it comes', () => {
    now().toast('error', 'The picture could not be made.')
    now().toast('error', 'The picture could not be made.')
    now().toast('error', 'The picture could not be made.')

    expect(messages()).toEqual(['The picture could not be made.'])
  })

  it('keep apart two messages whose second line differs', () => {
    now().toast('error', 'This file could not be opened.', { detail: 'The first problem' })
    now().toast('error', 'This file could not be opened.', { detail: 'The second problem' })

    expect(now().toasts.map((toast) => toast.detail)).toEqual(['The first problem', 'The second problem'])
  })

  it('keep the same words at two strengths apart', () => {
    now().toast('info', 'It is done.')
    now().toast('success', 'It is done.')

    expect(now().toasts.map((toast) => toast.tone)).toEqual(['info', 'success'])
  })

  it('give a message that comes again the action that came with it the second time', () => {
    const ran: number[] = []
    now().toast('info', 'Question put aside.', { action: { label: 'Undo', run: () => void ran.push(1) } })
    now().toast('info', 'Question put aside.', { action: { label: 'Undo', run: () => void ran.push(2) } })

    now().toasts[0]?.action?.run()

    expect(ran).toEqual([2])
    expect(now().toasts).toHaveLength(1)
  })

  it('go when another diagram goes on screen, all but what is about the browser itself', () => {
    now().toast('error', 'This diagram could not be read.')
    now().toast('info', 'Question put aside.')
    now().toast('error', 'This browser could not keep the diagrams.', { stays: true })

    now().clearToasts()

    expect(messages()).toEqual(['This browser could not keep the diagrams.'])
  })
})

describe('the card on a marker', () => {
  it('shows one at a time: a later marker takes it, and closing one leaves another marker alone', () => {
    now().restOnMarker('svc1')
    expect(now().peekBlock).toBe('svc1')

    // A rest of the pointer on another marker, or Space with its block selected: the later one has the card.
    now().restOnMarker('db1')
    expect(now().peekBlock).toBe('db1')

    // Moving away from the first marker, or Esc on its card, is not the second's closing.
    now().leaveMarker('svc1')
    expect(now().peekBlock).toBe('db1')

    now().leaveMarker('db1')
    expect(now().peekBlock).toBeNull()
  })
})
