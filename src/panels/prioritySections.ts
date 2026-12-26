import { useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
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
    sections.unshift({ key: 'first', name: 'Start here', cards: first, notice: notices.map(s => s.name + ' — ' + s.notice).join(' ') })
  }
  return sections.filter(section => section.cards.length)
}

// A card can move between Start here and its pack without losing its explanation.
export function useCardReasons(diagram: string) {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  return (key: string) => {
    const id = JSON.stringify([diagram, key])
    return {
      open: expanded.has(id),
      setOpen: (open: boolean) => setExpanded(previous => {
        if (previous.has(id) === open) return previous
        const next = new Set(previous)
        if (open) next.add(id)
        else next.delete(id)
        return next
      }),
    }
  }
}

type Position = {
  root: HTMLElement
  control: HTMLElement
  index: number
  priorities: boolean
  key: string
  next: string | undefined
  before: string | undefined
  row: number
}

function openCards(root: HTMLElement) {
  return Array.from(root.querySelectorAll<HTMLElement>('.review__group [data-question]'))
}

/** Follow the next question in the original reading order, even when the last three regroup. */
export function useCardFocus(sections: ReturnType<typeof reviewSections>) {
  const previous = useRef<Position | null>(null)
  useLayoutEffect(() => {
    const saved = previous.current
    previous.current = null
    if (!saved || saved.control.isConnected || document.activeElement !== document.body) return
    const cards = openCards(saved.root)
    const find = (key?: string) => cards.find(card => card.dataset.question === key)
    const same = find(saved.key)
    const rows = same?.querySelectorAll<HTMLElement>('.finding__row-action')
    const row = rows?.[Math.min(saved.row, rows.length - 1)]
    // Keep the slot as long as the priority list stays. A different rule may
    // have moved into it ahead of the old neighbour.
    const slot = cards[Math.min(saved.index, cards.length - 1)]
    const regrouped = saved.priorities && sections[0]?.key !== 'first'
    const target = same ?? (regrouped ? find(saved.next) ?? find(saved.before) : undefined) ?? slot
    const button = row ?? target?.querySelector<HTMLElement>('.finding__main') ?? document.getElementById('tab-review')
    button?.focus()
  }, [sections])
  // Remember only a focused button being activated, never a position from an earlier visit.
  return ({ currentTarget: root, target }: MouseEvent<HTMLDivElement>) => {
    previous.current = null
    const control = target instanceof Element ? target.closest('button') : null
    if (!control || control !== document.activeElement) return
    const card = control.closest<HTMLElement>('.review__group [data-question]')
    const key = card?.dataset.question
    if (!card || !key) return
    const cards = openCards(root)
    const index = cards.indexOf(card)
    const row = Array.from(card.querySelectorAll<HTMLElement>('.finding__row-action')).indexOf(control)
    const saved = { root, control, key, index, row, priorities: sections[0]?.key === 'first', next: cards[index + 1]?.dataset.question, before: cards[index - 1]?.dataset.question }
    previous.current = saved
    requestAnimationFrame(() => {
      if (previous.current === saved) previous.current = null
    })
  }
}
