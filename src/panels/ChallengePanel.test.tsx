import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { checkGoals } from '../challenges/goals.ts'
import { CHALLENGES } from '../challenges/levels.ts'
import { solutions } from '../challenges/solutions.testing.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'

// The panel opens challenges on the canvas. Nothing here has a view to move.
vi.mock('@xyflow/react', async (original) => ({ ...(await original<typeof import('@xyflow/react')>()), useReactFlow: () => ({}) }))

// The panel is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

import { ChallengePanel } from './ChallengePanel.tsx'
import { noteCleared } from './challengeProgress.ts'
import { Inspector } from './Inspector.tsx'

/** How many times words are said in the markup. */
const times = (html: string, words: string) => html.split(words).length - 1

beforeEach(async () => {
  useDiagram.setState(createInitialState(), true)
  await useDiagram.getState().open(CHALLENGES[0]!.start())
  useUi.setState({ toasts: [], panelOpen: true, tab: 'challenge' })
})

describe('the Challenge tab', () => {
  it('shows the brief and each goal, with none of them met at the start', () => {
    const html = renderToStaticMarkup(<ChallengePanel />)

    expect(html).toContain(CHALLENGES[0]!.brief)
    for (const goal of CHALLENGES[0]!.goals) expect(html).toContain(goal.label)
    expect(html).not.toContain('Challenge cleared')
    expect(times(html, 'Not yet')).toBe(3)
  })

  it('says the challenge is cleared, with the debrief and the next one, when every goal is met', async () => {
    await useDiagram.getState().open(solutions['one-of-everything']!(CHALLENGES[0]!.start()))
    const html = renderToStaticMarkup(<ChallengePanel />)

    expect(html).toContain('Challenge cleared')
    expect(html).toContain(CHALLENGES[0]!.debrief)
    expect(html).toContain('Next: Ten times the reads')
    expect(times(html, 'Not yet')).toBe(0)
  })

  it('draws nothing for a challenge this version does not know', async () => {
    const unknown = { ...CHALLENGES[0]!.start(), challenge: 'from-the-future' }
    await useDiagram.getState().open(unknown)

    expect(renderToStaticMarkup(<ChallengePanel />)).toBe('')
    expect(renderToStaticMarkup(<Inspector />)).not.toContain('tab-challenge')
  })
})

describe('the Inspector', () => {
  it('lists the Challenge tab first, with the goals left to meet as its badge', () => {
    const html = renderToStaticMarkup(<Inspector />)
    const [first] = [...html.matchAll(/<button\b[^>]*role="tab"[\s\S]*?<\/button>/g)].map((match) => match[0])
    const left = checkGoals(CHALLENGES[0]!, CHALLENGES[0]!.start(), [core]).filter((state) => !state.met).length

    expect(first).toContain('id="tab-challenge"')
    expect(first).toContain(`tab__badge">${left}<`)
    expect(left).toBe(3)
  })
})

describe('a challenge that is cleared', () => {
  it('is remembered and said so once, at the moment its goals are met', () => {
    const challenge = CHALLENGES[0]!
    useUi.setState({ cleared: [], toasts: [] })

    noteCleared(challenge, checkGoals(challenge, challenge.start(), [core]))
    expect(useUi.getState().toasts).toEqual([])
    expect(useUi.getState().cleared).toEqual([])

    const states = checkGoals(challenge, solutions['one-of-everything']!(challenge.start()), [core])
    noteCleared(challenge, states)
    noteCleared(challenge, states)

    expect(useUi.getState().toasts.map((toast) => toast.message)).toEqual(['Challenge cleared: One of everything.'])
    expect(useUi.getState().cleared).toEqual(['one-of-everything'])
    useUi.setState({ cleared: [], toasts: [] })
  })
})
