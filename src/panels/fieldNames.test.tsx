import type { MouseEvent, ReactElement } from 'react'
import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { JsonValue } from '../model/types.ts'
import type { PropField } from '../packs/types.ts'
import { PropertyField, TextField } from './fields.tsx'
import type { FieldState } from './fields.tsx'

vi.mock('react/jsx-dev-runtime', { spy: true })

const options = ['Gold', 'Silver', 'Tin'].map((label) => ({ value: label.toLowerCase(), label }))
/** One field of every type a property can have, each with a value it could hold. */
const FIELDS: [kind: string, field: PropField, value: JsonValue][] = [
  ['text', { key: 'p', label: 'Tier', type: 'text' }, 'gold'],
  ['number', { key: 'p', label: 'Tier', type: 'number', nullable: true }, 4],
  ['yes or no', { key: 'p', label: 'Tier', type: 'boolean' }, true],
  ['choice of two', { key: 'p', label: 'Tier', type: 'enum', options: options.slice(0, 2) }, 'gold'],
  ['choice of three', { key: 'p', label: 'Tier', type: 'enum', options }, 'gold'],
  ['list', { key: 'p', label: 'Tier', type: 'multienum', options }, ['gold']],
]
const STATES: [string, FieldState][] = [
  ['with a value', { onReset: () => {} }],
  ['at its default', { automatic: true }],
  ['with mixed values', { mixed: true }],
]

type Drawn = { id?: string; htmlFor?: string; className?: string; children?: unknown; onClick?: (event: Partial<MouseEvent<Element>>) => void }

function draw(element: ReactElement) {
  vi.mocked(jsxDEV).mockClear()
  const html = renderToStaticMarkup(element)
  const parts = vi.mocked(jsxDEV).mock.calls.flatMap(([type, props]) => (typeof type === 'string' ? [{ type, props: props as Drawn }] : []))
  return { html, parts }
}

/** The text an id stands on, tags left out. */
const textOf = (html: string, id: string) => new RegExp(`id="${id}"[^>]*>([^<]*)<`).exec(html)?.[1]

it.each(FIELDS.flatMap(([kind, field, value]) => STATES.map(([state, given]) => [kind, state, field, value, given] as const)))(
  'names a %s property %s for the property alone',
  (_kind, _state, field, value, state) => {
    const { html } = draw(<PropertyField field={{ ...field, hint: 'What it costs' }} value={value} onChange={() => {}} state={state} />)
    // A label belongs to the first control inside it, so no button may stand in one.
    expect(html).not.toMatch(/<label(?:(?!<\/label>).)*<button/)
    const group = /<fieldset[^>]*aria-labelledby="([^"]+)"/.exec(html)?.[1]
    if (html.includes('<fieldset')) expect(textOf(html, group ?? 'none')).toBe('Tier')
    else {
      const [, named, label] = /<label[^>]*for="([^"]+)"[^>]*>([^<]*)<\/label>/.exec(html) ?? []
      expect(label).toBe('Tier')
      expect(html).toMatch(new RegExp(`<(?:input|select|button)[^>]*id="${named}"`))
    }
    // The hint, and whether the value is only the default, describe the field and are no part of its name.
    const described = /aria-describedby="([^"]+)"/.exec(html)?.[1]?.split(' ').map((id) => textOf(html, id))
    expect(described).toEqual([...(state.mixed ? ['Mixed'] : state.automatic ? ['default'] : []), 'What it costs'])
  },
)

it.each(FIELDS)('puts the focus in a %s property when its name is clicked, and changes nothing', (_kind, field, value) => {
  const onChange = vi.fn()
  const onReset = vi.fn()
  const { parts } = draw(<PropertyField field={field} value={value} onChange={onChange} state={{ onReset }} />)
  const name = parts.find(({ props }) => props.className === 'field__label' && props.children === 'Tier')
  const control = { focus: vi.fn() }
  const preventDefault = vi.fn()
  const currentTarget = { closest: () => ({ querySelector: () => control }) } as unknown as Element
  name?.props.onClick?.({ currentTarget, preventDefault })
  expect(control.focus).toHaveBeenCalledOnce()
  // A label that is clicked clicks its control, which would turn a switch over.
  expect(preventDefault).toHaveBeenCalledOnce()
  expect(onChange).not.toHaveBeenCalled()
  expect(onReset).not.toHaveBeenCalled()
})

it('names a line of text by its label, and not by its hint or its placeholder', () => {
  const { html } = draw(<TextField label="Owner" value="Ada" placeholder="Not set" hint="A team or a person" onChange={() => {}} state={{ onReset: () => {} }} />)
  expect(html).toMatch(/<label class="field__label" for="([^"]+)">Owner<\/label><button[^>]*>Reset<\/button><\/span><input id="\1"/)
})
