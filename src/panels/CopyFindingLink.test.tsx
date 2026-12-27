import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { copyText } from '../io/systemClipboard.ts'
import { useUi } from '../state/ui.ts'
import { CopyFindingLink } from './CopyFindingLink.tsx'

/*
 * The press puts the link on the clipboard and says what came of it where the press was. The handlers React would attach in
 * a browser are taken from a real draw and called, on the button alone.
 */

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('../io/systemClipboard.ts', () => ({ copyText: vi.fn() }))

type Shown = { tag?: unknown; className?: string; 'aria-label'?: string; onClick?: () => void }

function draw(label: string): Shown[] {
  const before = vi.mocked(jsxDEV).mock.calls.length
  renderToStaticMarkup(<CopyFindingLink link="https://app.sruja.ai/#s=abcdefghijklmnop&v=2&m=2026-12-20T10%3A00%3A00.000Z&r=core-no-timeout&t=db1" label={label} />)
  return vi.mocked(jsxDEV).mock.calls.slice(before).map(([tag, props]) => ({ tag, ...(props as Shown) }))
}

const button = (shown: Shown[], label: string) => {
  const hit = shown.find((one) => one['aria-label'] === label)
  if (!hit) throw new Error(`Nothing is drawn for ${label}`)
  return hit
}

const settled = async () => {
  for (let turn = 0; turn < 6; turn++) await Promise.resolve()
}

beforeEach(() => {
  vi.mocked(copyText).mockReset()
  vi.mocked(copyText).mockResolvedValue(true)
  useUi.setState({ toasts: [] })
})

describe('the link to one finding', () => {
  it('is one press that puts the link on the clipboard, exactly, and says so', async () => {
    button(draw('Copy link to this finding'), 'Copy link to this finding').onClick!()
    await settled()
    expect(vi.mocked(copyText)).toHaveBeenCalledTimes(1)
    expect(vi.mocked(copyText)).toHaveBeenCalledWith('https://app.sruja.ai/#s=abcdefghijklmnop&v=2&m=2026-12-20T10%3A00%3A00.000Z&r=core-no-timeout&t=db1')
    expect(useUi.getState().toasts.map((one) => [one.tone, one.message])).toEqual([['info', 'Link copied. Nothing was sent.']])
  })

  it('says the copy was refused, without throwing, where the browser would not allow it or the clipboard threw', async () => {
    vi.mocked(copyText).mockResolvedValue(false)
    expect(() => button(draw('Copy link to this finding'), 'Copy link to this finding').onClick!()).not.toThrow()
    await settled()
    expect(useUi.getState().toasts.map((one) => [one.tone, one.message])).toEqual([['error', 'Could not copy the link. Your browser did not allow the copy.']])
    useUi.setState({ toasts: [] })
    vi.mocked(copyText).mockRejectedValue(new Error('not allowed'))
    button(draw('Copy link to this finding'), 'Copy link to this finding').onClick!()
    await settled()
    expect(useUi.getState().toasts.map((one) => [one.tone, one.message])).toEqual([['error', 'Could not copy the link. Your browser did not allow the copy.']])
  })

  it('is drawn as an icon button with its own accessible name, which says what it is a link to', () => {
    const hit = button(draw('Copy link to the question about Ledger'), 'Copy link to the question about Ledger')
    expect(hit.tag).toBe('button')
    expect(hit.className).toBe('icon-button')
  })
})
