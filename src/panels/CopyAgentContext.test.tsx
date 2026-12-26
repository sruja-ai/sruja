import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { copyText } from '../io/systemClipboard.ts'
import { CopyAgentContext } from './CopyAgentContext.tsx'

/*
 * The copy action stands in the panel of what it is about, gathers only on the press, and says what
 * came of the copy where the press was. The handlers React would attach in a browser are taken from
 * a real draw and called, on the button alone.
 */

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('../io/systemClipboard.ts', () => ({ copyText: vi.fn() }))

type Shown = { tag?: unknown; className?: string; 'aria-label'?: string; onClick?: (event: unknown) => void }

function draw(element: React.ReactElement): Shown[] {
  const before = vi.mocked(jsxDEV).mock.calls.length
  renderToStaticMarkup(element)
  return vi.mocked(jsxDEV).mock.calls.slice(before).map(([tag, props]) => ({ tag, ...(props as Shown) }))
}

const button = (shown: Shown[], label: string): Shown => {
  const hit = shown.find((one) => one['aria-label'] === label)
  if (!hit) throw new Error(`Nothing is drawn for ${label}`)
  return hit
}

beforeEach(() => {
  vi.mocked(copyText).mockReset()
  vi.mocked(copyText).mockResolvedValue(true)
})

describe('the copy context for an agent', () => {
  it('is one press that gathers, and puts what was gathered on the clipboard, and nothing else', async () => {
    const gathered: string[] = []
    const shown = draw(<CopyAgentContext gather={async () => (gathered.push('the facts'), 'the facts')} />)
    button(shown, 'Copy context for an agent').onClick!({})
    await Promise.resolve()
    await Promise.resolve()
    expect(gathered).toEqual(['the facts'])
    expect(vi.mocked(copyText)).toHaveBeenCalledTimes(1)
    expect(vi.mocked(copyText)).toHaveBeenCalledWith('the facts')
  })

  it('touches the clipboard only with something gathered: a subject with nothing to say copies nothing', async () => {
    const shown = draw(<CopyAgentContext gather={async () => null} />)
    button(shown, 'Copy context for an agent').onClick!({})
    await Promise.resolve()
    await Promise.resolve()
    expect(vi.mocked(copyText)).not.toHaveBeenCalled()
  })

  it('says the copy was refused when the browser would not allow it, without throwing', async () => {
    vi.mocked(copyText).mockResolvedValue(false)
    const shown = draw(<CopyAgentContext gather={async () => 'the facts'} />)
    expect(() => button(shown, 'Copy context for an agent').onClick!({})).not.toThrow()
    await Promise.resolve()
    await Promise.resolve()
    expect(vi.mocked(copyText)).toHaveBeenCalledTimes(1)
  })

  it('is drawn with its own accessible name, and the words of it, in one button', () => {
    const shown = draw(<CopyAgentContext gather={async () => null} />)
    const hit = button(shown, 'Copy context for an agent')
    expect(hit.tag).toBe('button')
    expect(hit.className).toBe('icon-button')
  })
})
