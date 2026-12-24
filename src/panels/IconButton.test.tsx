import type { ReactElement } from 'react'
import { expect, it } from 'vitest'
import appBar from '../styles/app-bar.css?raw'
import { IconButton } from './IconButton.tsx'

type Handler = (event: { key?: string; currentTarget: unknown }) => void

it('shows its tooltip on focus only where Tab brought the focus, until a key is pressed or the focus leaves', () => {
  // The style sheet shows it under the pointer whatever brought the focus, and on focus by this mark alone.
  expect(appBar).toMatch(/\.icon-button:hover::after,\s*\.icon-button\[data-tab-focus\]:focus-visible::after \{\s*opacity: 1;/)

  const { props } = IconButton({ label: 'More', onClick: () => {}, children: '…' }) as ReactElement<Record<'onKeyUp' | 'onKeyDown' | 'onBlur', Handler>>
  const marks = new Set<string>()
  const currentTarget = { toggleAttribute: (name: string, on: boolean) => (on ? marks.add(name) : marks.delete(name)) }
  const shown = () => marks.has('data-tab-focus')

  // Enter chose something in a sheet, or Escape closed it, and is released on the button the focus went back to.
  props.onKeyUp({ key: 'Escape', currentTarget })
  props.onKeyUp({ key: 'Enter', currentTarget })
  expect(shown()).toBe(false)
  props.onKeyUp({ key: 'Tab', currentTarget })
  // Shift+Tab lets go of Shift last.
  props.onKeyUp({ key: 'Shift', currentTarget })
  expect(shown()).toBe(true)
  props.onKeyDown({ key: 'Enter', currentTarget })
  expect(shown()).toBe(false)
  props.onKeyUp({ key: 'Tab', currentTarget })
  props.onBlur({ currentTarget })
  expect(shown()).toBe(false)
})
