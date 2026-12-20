import type { DependencyList, EffectCallback, ReactNode } from 'react'
import { jsxDEV } from 'react/jsx-dev-runtime'
import { expect, vi } from 'vitest'
import { hookSlots } from './hookSlots.ts'

export type Control = {
  children?: ReactNode
  'aria-label'?: string
  disabled?: boolean
  onClick: () => void
}

export function label(children: ReactNode, separator = ''): string {
  if (typeof children === 'string' || typeof children === 'number') return String(children)
  if (Array.isArray(children)) return children.map((child) => label(child, separator)).join(separator)
  if (children && typeof children === 'object' && 'props' in children) {
    return label((children.props as { children?: ReactNode }).children, separator)
  }
  return ''
}

export function panelReactHooks(
  slots: () => ReturnType<typeof hookSlots>,
  { ref = false, callback = false } = {},
) {
  return {
    useState: (initial: unknown) => slots().state(initial),
    useEffect: (effect: EffectCallback, deps?: DependencyList) => slots().effect(effect, deps),
    ...(ref && { useRef: (initial: unknown) => slots().slot(() => ({ current: initial })) }),
    ...(callback && { useCallback: (fn: unknown, deps: DependencyList) => slots().memo(fn, deps) }),
  }
}

export function panelTest(
  render: () => string,
  { nameOf = (props: Control) => label(props.children).trim(), beforeEffects = () => {} } = {},
) {
  let slots: ReturnType<typeof hookSlots>

  function draw() {
    slots.reset()
    vi.mocked(jsxDEV).mockClear()
    const html = render()
    beforeEffects()
    slots.commit()
    return html
  }

  function button(name: string | RegExp) {
    const control = vi.mocked(jsxDEV).mock.calls
      .filter(([tag]) => tag === 'button')
      .map(([, props]) => props as Control)
      .find((props) => {
        const text = props['aria-label'] ?? nameOf(props)
        return typeof name === 'string' ? text === name : name.test(text)
      })
    if (!control) throw new Error(`Missing button: ${name}`)
    return control
  }

  return {
    slots: () => slots,
    reset: () => { slots = hookSlots() },
    dispose: () => slots.dispose(),
    draw,
    button,
    click(name: string | RegExp) {
      const control = button(name)
      expect(control.disabled).not.toBe(true)
      control.onClick()
      return draw()
    },
  }
}
