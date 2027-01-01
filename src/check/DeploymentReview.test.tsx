import { renderToStaticMarkup } from 'react-dom/server'
import type { ComponentProps } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createInitialState, useDiagram } from '../state/store.ts'
import { edge, model, node } from '../testing/fixtures.ts'

// Nothing here has a view.
vi.mock('@xyflow/react', async (original) => ({ ...(await original<typeof import('@xyflow/react')>()), useReactFlow: () => ({}) }))
// It is drawn once, the way a server draws a page, so the store is read as it is now (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

import { DeploymentReview } from './DeploymentReview.tsx'

/** The finding the check made of a file: what depends on mongo, along web → backend → mongo. */
const imported = {
  target: { id: 'mongo', name: 'mongo' },
  steps: [
    { diagramId: 'check', blockId: 'web', name: 'web', edgeId: 'e1' },
    { diagramId: 'check', blockId: 'backend', name: 'backend', edgeId: 'e2' },
    { diagramId: 'check', blockId: 'mongo', name: 'mongo', edgeId: undefined },
  ],
  labels: ['http', 'writes'],
} as ComponentProps<typeof DeploymentReview>

/** The same path as it is drawn once the file is opened in Sruja. The words of a connection sit on the edge itself. */
const drawn = (backendName = 'backend') =>
  model(
    [node('web', 'service'), { ...node('backend', 'service'), name: backendName }, node('mongo', 'database')],
    [{ ...edge('web', 'backend', {}, 'e1'), label: 'http' }, { ...edge('backend', 'mongo', {}, 'e2'), label: 'writes' }],
  )

describe('the Architecture Check finding in Review', () => {
  beforeEach(() => useDiagram.setState(createInitialState(), true))

  it('stands over the questions while the drawing still shows the path it was found on', () => {
    useDiagram.setState({ model: drawn() })
    const html = renderToStaticMarkup(<DeploymentReview {...imported} />)
    expect(html).toContain('class="deployment-review"')
    expect(html).toContain('Show on diagram')
  })

  // Renaming a block on the path used to make the finding vanish without a word.
  it('says when the drawing no longer shows the path it was found on', () => {
    useDiagram.setState({ model: drawn('api') })
    const html = renderToStaticMarkup(<DeploymentReview {...imported} />)
    expect(html).not.toContain('class="deployment-review"')
    expect(html).toMatch(/role="status"/)
    expect(html).toContain('no longer matches this drawing')
  })
})
