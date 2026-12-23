import { isValidElement, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { Segmented } from './fields.tsx'

const MODES = [
  { value: 'batch', label: 'Batch' },
  { value: 'streaming', label: 'Streaming' },
] as const

type RadioProps = {
  role: string
  tabIndex: number
  'aria-checked': boolean
  onClick: () => void
  onKeyDown: (event: { key: string; preventDefault: () => void; currentTarget: HTMLButtonElement }) => void
}

function radiosOf(value: string, onChange = vi.fn()): ReactElement<RadioProps>[] {
  const tree = Segmented({ options: MODES, value, onChange, ariaLabel: 'Pattern' }) as ReactElement<{ children: ReactElement<RadioProps>[] }>
  expect(isValidElement(tree)).toBe(true)
  return tree.props.children
}

function fakeTarget(radios: readonly HTMLButtonElement[]): HTMLButtonElement {
  return { parentElement: { querySelectorAll: () => radios } } as unknown as HTMLButtonElement
}

describe('Segmented radio group keyboard access (#226 round 2)', () => {
  it('gives the first option a tab stop while keeping all options unchecked when value is unset', () => {
    const html = renderToStaticMarkup(<Segmented options={MODES} value="" onChange={() => {}} ariaLabel="Pattern" />)
    expect([...html.matchAll(/tabindex="([^"]+)"/g)].map((m) => m[1])).toEqual(['0', '-1'])
    expect([...html.matchAll(/aria-checked="([^"]+)"/g)].map((m) => m[1])).toEqual(['false', 'false'])
  })

  it('gives the first option a tab stop while keeping all options unchecked when value is mixed/unmatched', () => {
    const html = renderToStaticMarkup(<Segmented options={MODES} value="mixed" onChange={() => {}} ariaLabel="Dataflow mode" />)
    expect([...html.matchAll(/tabindex="([^"]+)"/g)].map((m) => m[1])).toEqual(['0', '-1'])
    expect([...html.matchAll(/aria-checked="([^"]+)"/g)].map((m) => m[1])).toEqual(['false', 'false'])
  })

  it('places the tab stop only on the matched option when a value is selected', () => {
    const html = renderToStaticMarkup(<Segmented options={MODES} value="streaming" onChange={() => {}} ariaLabel="Pattern" />)
    expect([...html.matchAll(/tabindex="([^"]+)"/g)].map((m) => m[1])).toEqual(['-1', '0'])
    expect([...html.matchAll(/aria-checked="([^"]+)"/g)].map((m) => m[1])).toEqual(['false', 'true'])
  })

  it('selects and focuses via Space/click and arrow/Home/End keys for unset, mixed, and selected values', () => {
    for (const initial of ['', 'mixed', 'batch', 'streaming']) {
      const onChange = vi.fn()
      const radios = radiosOf(initial, onChange)
      const focused: number[] = []
      const elements = radios.map((_, index) => ({ focus: () => focused.push(index) }) as unknown as HTMLButtonElement)
      const currentTarget = fakeTarget(elements)

      // Activating the first radio (as Space/Enter on a button does) selects Batch.
      radios[0]!.props.onClick()
      expect(onChange).toHaveBeenLastCalledWith('batch')

      const prevent = vi.fn()
      radios[0]!.props.onKeyDown({ key: 'ArrowRight', preventDefault: prevent, currentTarget })
      expect(prevent).toHaveBeenCalledTimes(1)
      expect(onChange).toHaveBeenLastCalledWith('streaming')
      expect(focused.at(-1)).toBe(1)

      radios[1]!.props.onKeyDown({ key: 'ArrowLeft', preventDefault: prevent, currentTarget })
      expect(onChange).toHaveBeenLastCalledWith('batch')
      expect(focused.at(-1)).toBe(0)

      radios[0]!.props.onKeyDown({ key: 'ArrowUp', preventDefault: prevent, currentTarget })
      expect(onChange).toHaveBeenLastCalledWith('streaming')
      expect(focused.at(-1)).toBe(1)

      radios[1]!.props.onKeyDown({ key: 'Home', preventDefault: prevent, currentTarget })
      expect(onChange).toHaveBeenLastCalledWith('batch')
      expect(focused.at(-1)).toBe(0)

      radios[0]!.props.onKeyDown({ key: 'End', preventDefault: prevent, currentTarget })
      expect(onChange).toHaveBeenLastCalledWith('streaming')
      expect(focused.at(-1)).toBe(1)
    }
  })
})
