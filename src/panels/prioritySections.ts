import { useLayoutEffect, useRef, type MouseEvent } from 'react'
import type { groupFindings } from '../rules/engine.ts'
import { startHere } from '../rules/startHere.ts'

export function reviewSections(groups: ReturnType<typeof groupFindings>) {
  const first = startHere(groups.flatMap(([, cards]) => cards))
  const selected = new Set(first)
  const sections = groups.map(([pack, cards]) => ({
    key: 'pack-' + pack.id, name: pack.name, notice: pack.notice, cards: cards.filter(card => !selected.has(card)),
  }))
  if (first.length) {
    const notices = sections.filter(section => !section.cards.length && section.notice)
    sections.unshift({ key: 'first', name: 'Start here', cards: first, notice: notices.map(s => s.notice).join(' ') })
  }
  return sections.filter(section => section.cards.length)
}

/** When a focused question leaves the open list, keep the keyboard at its position. */
export function useCardFocus(sections: ReturnType<typeof reviewSections>) {
  const previous = useRef<{ root: HTMLElement; control: HTMLElement; index: number } | null>(null)
  const selector = '.review__group .finding__main'
  useLayoutEffect(() => {
    const saved = previous.current
    previous.current = null
    if (!saved || saved.control.isConnected || document.activeElement !== document.body) return
    const cards = saved.root.querySelectorAll<HTMLElement>(selector)
    cards[Math.min(saved.index, cards.length - 1)]?.focus()
  }, [sections])
  // Remember only a focused button being activated, never a position from an earlier visit.
  return ({ currentTarget: root, target }: MouseEvent<HTMLDivElement>) => {
    previous.current = null
    const control = target instanceof Element ? target.closest('button') : null
    if (!control || control !== document.activeElement) return
    const main = control.closest('.finding')?.querySelector<HTMLElement>('.finding__main')
    const index = main ? Array.from(root.querySelectorAll<HTMLElement>(selector)).indexOf(main) : -1
    if (index < 0) return
    const saved = { root, control, index }
    previous.current = saved
    requestAnimationFrame(() => {
      if (previous.current === saved) previous.current = null
    })
  }
}
