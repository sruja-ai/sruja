import { useLayoutEffect, useRef, type FocusEvent } from 'react'
import { groupFindings } from '../rules/engine.ts'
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
    if (!saved || saved.control.isConnected) return
    previous.current = null
    if (document.activeElement !== document.body) return
    const cards = saved.root.querySelectorAll<HTMLElement>(selector)
    cards[Math.min(saved.index, cards.length - 1)]?.focus()
  }, [sections])
  return ({ currentTarget: root, target: control }: FocusEvent<HTMLDivElement>) => {
    const main = control.closest('.finding')?.querySelector<HTMLElement>('.finding__main')
    const index = main ? Array.from(root.querySelectorAll<HTMLElement>(selector)).indexOf(main) : -1
    previous.current = index < 0 ? null : { root, control, index }
  }
}
