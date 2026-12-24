import { jsxDEV } from 'react/jsx-dev-runtime'
import { vi } from 'vitest'

/** Presses the dimmed area around the dialog that was drawn last. The test has to spy on `react/jsx-dev-runtime`. */
export function pressBesideDialog(): void {
  const around = vi.mocked(jsxDEV).mock.calls.findLast(([tag, props]) => tag === 'div' && (props as { className?: string }).className === 'dialog')
  if (!around) throw new Error('Missing dialog')
  const { onPointerDown, onClick } = around[1] as Record<'onPointerDown' | 'onClick', (event: object) => void>
  const beside = {}
  onPointerDown({ target: beside, currentTarget: beside })
  onClick({ target: beside, currentTarget: beside })
}
