import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useUi } from '../state/ui.ts'

// The messages are drawn once, the way a server draws a page, so the store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

import { Toasts } from './Toasts.tsx'

/** How many messages are on screen. */
const shown = (html: string) => html.split('class="toast is-').length - 1

describe('the messages at the foot of the screen', () => {
  beforeEach(() => {
    useUi.setState({ toasts: [], presenting: null })
  })

  it('are not on show while an audience is watching, and come back when the talk is over', () => {
    useUi.getState().toast('error', 'This could not be done.')
    useUi.getState().toast('info', 'It is done.')

    const before = renderToStaticMarkup(<Toasts />)
    useUi.setState({ presenting: { flowId: 'flow', index: 0, away: null } })
    const during = renderToStaticMarkup(<Toasts />)
    useUi.setState({ presenting: null })
    const after = renderToStaticMarkup(<Toasts />)

    expect(shown(before)).toBe(2)
    expect(shown(during)).toBe(0)
    // Nothing was taken away: what was unread is there to be read.
    expect(shown(after)).toBe(2)
    expect(useUi.getState().toasts).toHaveLength(2)
  })
})
