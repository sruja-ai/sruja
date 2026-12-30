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

type Shown = { tag?: unknown; className?: string; 'aria-label'?: string; title?: string; onClick?: (event: unknown) => void }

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

/*
 * In a review card the action has a word beside its icon, since there a square with two overlapping sheets is taken for
 * copying the question or making a duplicate (#977). The block and scenario panels keep the icon alone.
 */
describe('the copy context for an agent, in words', () => {
  it('is drawn as a row action of a finding card: the icon, a short word, and the whole of what it does on hover and for a screen reader', () => {
    const shown = draw(<CopyAgentContext gather={async () => null} words="Copy context" />)
    const hit = button(shown, 'Copy context for an agent')
    expect(hit.tag).toBe('button')
    expect(hit.className).toBe('finding__action')
    expect(hit.title).toBe('Copy context for an agent')
    // The word stands on the page after the icon, and the name a screen reader gives begins with it.
    expect(renderToStaticMarkup(<CopyAgentContext gather={async () => null} words="Copy context" />)).toMatch(/^<button[^>]*><svg[^>]*lucide-copy[^>]*>[\s\S]*<\/svg>Copy context<\/button>$/)
  })

  it('is the press it was: one press gathers, and puts what was gathered on the clipboard', async () => {
    const gathered: string[] = []
    const shown = draw(<CopyAgentContext gather={async () => (gathered.push('the facts'), 'the facts')} words="Copy context" />)
    button(shown, 'Copy context for an agent').onClick!({})
    await Promise.resolve()
    await Promise.resolve()
    expect(gathered).toEqual(['the facts'])
    expect(vi.mocked(copyText)).toHaveBeenCalledWith('the facts')
  })

  it('is the icon alone where no word is given, as the block and scenario panels have it', () => {
    const shown = draw(<CopyAgentContext gather={async () => null} />)
    expect(button(shown, 'Copy context for an agent').className).toBe('icon-button')
  })
})
