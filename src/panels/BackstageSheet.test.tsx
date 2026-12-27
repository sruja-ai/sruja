import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MAX_RESOURCE_FILE_BYTES } from '../io/resources/resourceFile.ts'
import { useUi } from '../state/ui.ts'
import { model, node } from '../testing/fixtures.ts'
import { hookSlots } from '../testing/hookSlots.ts'
import { readBackstageCatalog, collectSelections } from '../io/backstage.ts'

// The sheet is drawn once, the way a server draws a page (testing/drawnOnce.ts); the preview is plain props, so a file read is not needed to test it.
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('react/jsx-dev-runtime', { spy: true })
let active: ReturnType<typeof hookSlots> | undefined
vi.mock('react', async (original) => {
  const react = await original<typeof import('react')>()
  return { ...react, useState: (initial: unknown) => (active ? active.state(initial) : react.useState(initial)) }
})

import { BackstagePreview, BackstageSheet } from './BackstageSheet.tsx'

const catalog = `
apiVersion: backstage.io/v1alpha1
kind: Component
metadata:
  name: orders-api
  annotations:
    github.com/project-slug: acme/orders-api
  links:
    - url: https://wiki.example.com/orders
      title: Runbook
spec:
  owner: team-payments
`
const blocks = () =>
  model([
    { ...node('svc1', 'service'), name: 'Orders API' },
    { ...node('other', 'service'), name: 'Billing API', about: { owner: 'Billing team' } },
  ])

describe('the Backstage import preview (roadmap #178)', () => {
  it('names the component, the block it maps to, and where each value would come from', () => {
    const result = readBackstageCatalog(catalog)
    if (!result.ok) throw new Error(result.error)

    const said = renderToStaticMarkup(
      <BackstagePreview result={result} model={blocks()} chosen={{}} onTick={() => {}} selections={collectSelections(result, blocks(), {})} onApply={() => {}} />,
    )

    expect(said).toContain('orders-api')
    expect(said).toContain('Orders API')
    expect(said).toContain('team-payments')
    expect(said).toContain('from Backstage')
    expect(said).toContain('https://github.com/acme/orders-api')
    expect(said).toContain('Fill About')
  })

  it('marks a conflict with what the block carries, and does not offer to overwrite it by default', () => {
    const result = readBackstageCatalog(catalog)
    if (!result.ok) throw new Error(result.error)
    const renamed = { ...result.components[0]!, name: 'billing-api', owner: 'team-other' }

    const said = renderToStaticMarkup(
      <BackstagePreview result={{ ok: true, components: [renamed] }} model={blocks()} chosen={{}} onTick={() => {}} selections={collectSelections({ ok: true, components: [renamed] }, blocks(), {})} onApply={() => {}} />,
    )

    expect(said).toContain('Billing API')
    expect(said).toContain('conflict')
    expect(said).toContain('Billing team')
  })

  it('says when a component maps to no block here', () => {
    const result = readBackstageCatalog(catalog)
    if (!result.ok) throw new Error(result.error)
    const stranger = { ...result.components[0]!, name: 'search-service' }

    const said = renderToStaticMarkup(
      <BackstagePreview result={{ ok: true, components: [stranger] }} model={blocks()} chosen={{}} onTick={() => {}} selections={[]} onApply={() => {}} />,
    )

    expect(said).toContain('no block')
  })
})

describe('the preview state and its button (PR-200 review)', () => {
  it('a new catalog resets the confirmations, and the button derives from the same selections that apply makes', () => {
    const [source] = Object.values(import.meta.glob<string>('./BackstageSheet.tsx', { eager: true, query: '?raw', import: 'default' }))

    // Reading a file resets what was confirmed for the last one.
    expect(source).toMatch(/setChosen\(\{\}\)/)
    // The button and the submission draw from the one selection array.
    expect(source).toMatch(/collectSelections\(result, model, chosen\)/)
    expect(source).toMatch(/disabled=\{selections\.length === 0\}/)
    expect(source).toMatch(/onApply\(\{ ...state, \[key\]: ticked \}\)|onApply\(selections\)/)
  })
})

afterEach(() => {
  useUi.setState({ backstage: false, toasts: [] })
  vi.clearAllMocks()
})

describe('the Backstage sheet file size bound', () => {
  type FileInput = { id?: string; onChange?: (event: { target: { value: string; files?: File[] } }) => void }

  it('refuses a catalog over 5 MiB before calling text() and stays usable for a smaller file', async () => {
    useUi.setState({ backstage: true, toasts: [] })
    const hooks = hookSlots()
    const draw = () => {
      hooks.reset()
      vi.mocked(jsxDEV).mockClear()
      active = hooks
      try {
        return renderToStaticMarkup(<BackstageSheet />)
      } finally {
        active = undefined
      }
    }
    const choose = (file: File) => {
      const input = vi.mocked(jsxDEV).mock.calls
        .flatMap(([type, props]) => (type === 'input' ? [props as FileInput] : []))
        .find((props) => props.id === 'backstage-file')
      if (!input?.onChange) throw new Error('Missing input backstage-file')
      const target = { value: file.name, files: [file] }
      input.onChange({ target })
      expect(target.value).toBe('')
    }

    draw()
    const huge = new File([new Uint8Array(MAX_RESOURCE_FILE_BYTES + 1)], 'catalog-info.yaml', { type: 'text/yaml' })
    const read = vi.spyOn(huge, 'text')
    choose(huge)

    await vi.waitFor(() => {
      const html = draw()
      expect(html).toContain('role="status"')
      expect(html).toContain('&quot;catalog-info.yaml&quot; is larger than 5 MiB.')
      expect(html).toContain('Open a smaller file.')
    }, { interval: 5 })
    expect(read).not.toHaveBeenCalled()
    expect(useUi.getState().backstage).toBe(true)
    expect(useUi.getState().toasts).toEqual([])

    choose(new File([catalog], 'small-catalog.yaml', { type: 'text/yaml' }))
    await vi.waitFor(() => {
      const html = draw()
      expect(html).toContain('orders-api')
      expect(html).not.toContain('is larger than 5 MiB.')
    }, { interval: 5 })
  })
})
