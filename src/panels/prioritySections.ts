import type { Model } from '../model/types.ts'
import type { Finding } from '../rules/types.ts'
import { reviewRecords } from '../model/retryReview.ts'
import { useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import type { groupFindings } from '../rules/engine.ts'
import { toggled } from './reviewWords.ts'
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
  const [expanded, setExpanded] = useState<readonly string[]>([])
  return (key: string) => {
    const id = JSON.stringify([diagram, key])
    return {
      open: expanded.includes(id),
      setOpen: (open: boolean) => setExpanded(keys => keys.includes(id) === open ? keys : toggled(keys, id)),
    }
  }
}

type Position = {
  root: HTMLElement
  control: HTMLElement
  index: number
  key: string
  neighbour?: string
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
    const target = same ?? (sections[0]?.key === 'first' ? slot : find(saved.neighbour)) ?? slot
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
    const neighbour = (cards[index + 1] ?? cards[index - 1])?.dataset.question
    const saved = { root, control, key, index, row, neighbour }
    previous.current = saved
    requestAnimationFrame(() => {
      if (previous.current === saved) previous.current = null
    })
  }
}

export function openInvestigations(model: Model, included: readonly Finding[]) {
  return included.filter(finding => finding.ruleId === 'core-unconfirmed-evidence' && finding.propertyKey).flatMap(finding => {
    const target = model.nodes.find(node => node.id === finding.targetId) ?? model.edges.find(edge => edge.id === finding.targetId)
    const entry = target?.evidence?.[finding.propertyKey!]
    if (!target || !entry?.certainty) return []
    const name = (id: string) => model.nodes.find(node => node.id === id)?.name ?? id
    const label = 'from' in target ? name(target.from) + ' → ' + name(target.to) : target.name
    const note = reviewRecords(entry)[0]?.note ?? (finding.propertyKey === 'retries' ? 'Check retry count' : 'Design question')
    return [{ finding, label, note }]
  })
}
