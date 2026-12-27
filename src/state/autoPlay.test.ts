import { beforeEach, describe, expect, it } from 'vitest'
import { edge, model, node } from '../testing/fixtures.ts'
import type { Flow } from '../model/types.ts'
import { present, stepPresentation } from './playback.ts'
import { setAutoPlaying, toggleAutoPlay } from './autoPlay.ts'
import { createInitialState, useDiagram } from './store.ts'
import { useUi } from './ui.ts'

/* Play and pause: whether the talk advances by itself. The timer that does the advancing is useAutoPlay's, below. */

/** A talk of two steps: the customer orders, then the API saves the order. */
const ORDER: Flow = {
  id: 'f1',
  name: 'Save an order',
  steps: [
    { id: 's1', type: 'process', caption: 'The customer places an order.', nodes: ['svc'] },
    { id: 's2', type: 'message', caption: 'The API saves the order in the database.', edge: 'svc->db' },
  ],
}

/** Puts the order system on the diagram and clears the screen state, as before a talk begins. */
function scene(): void {
  useDiagram.setState(createInitialState(), true)
  useDiagram.setState({ model: { ...model([node('svc', 'service'), node('db', 'database')], [edge('svc', 'db')]), flows: [ORDER] } })
  useUi.setState(useUi.getInitialState(), true)
}

beforeEach(scene)

describe('playing', () => {
  it('Play sets playing on the talk; Play again clears it', () => {
    useUi.setState({ presenting: { flowId: 'f1', index: 0, away: null } })
    toggleAutoPlay()
    expect(useUi.getState().presenting).toMatchObject({ playing: true })
    toggleAutoPlay()
    expect(useUi.getState().presenting).toMatchObject({ playing: false })
  })

  it('Play at the end starts again from the first step, playing', () => {
    useUi.setState({ presenting: { flowId: 'f1', index: 2, away: null } })
    toggleAutoPlay()
    expect(useUi.getState().presenting).toMatchObject({ index: 0, playing: true })
  })

  it('a manual step pauses the talk', async () => {
    useUi.setState({ presenting: { flowId: 'f1', index: 0, away: null, playing: true } })
    await stepPresentation('next')
    expect(useUi.getState().presenting).toMatchObject({ index: 1, playing: false })
  })

  it("the talk's own step keeps playing", async () => {
    useUi.setState({ presenting: { flowId: 'f1', index: 0, away: null, playing: true } })
    await stepPresentation('next', { keepPlaying: true })
    expect(useUi.getState().presenting).toMatchObject({ index: 1, playing: true })
  })

  it('a talk starts paused', () => {
    present('f1')
    expect(useUi.getState().presenting?.playing).toBeUndefined()
  })

  it('pausing a talk that is not on leaves nothing changed', () => {
    setAutoPlaying(false)
    expect(useUi.getState().presenting).toBeNull()
  })
})
