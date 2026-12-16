import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { UNTITLED_SYSTEM } from '../io/diagrams.ts'
import { formatCheckedDate } from '../model/checked.ts'
import { initialsOf } from '../io/mapTree.ts'
import { factsOf } from '../io/systemMap.ts'
import type { StoredDiagram, SystemRecord } from '../io/storage.ts'
import type { Model } from '../model/types.ts'
import { packRegistry } from '../packs/registry.ts'
import { currentSystemId, diagramsKept, systemsKept, useDiagrams } from '../state/diagrams.ts'
import { useUi } from '../state/ui.ts'

/*
 * The switcher above the map: the one system the visitor is in, named on a button, and the menu
 * that moves between the systems kept in this browser. A row of the menu says what a system holds
 * and what is still asked of it, and turns to it where its visitor was; beneath the rows, new and
 * rename take a name in place. All plain reading of the kept diagrams: no drawing.
 */

/** What one system holds, as the menu's row says it: the counts, and when it was last visited. */
export type SystemSummary = { id: string; name: string; diagrams: number; questions: number; lastOpened: string }

/** The systems kept here, each with its counts: sorted by name, whatever the case of its letters. */
export function systemSummaries(
  systems: Record<string, SystemRecord>,
  diagrams: readonly StoredDiagram[],
  questionsOf: (diagram: StoredDiagram) => number,
): SystemSummary[] {
  const counted = new Map<string, { diagrams: number; questions: number }>()
  for (const diagram of diagrams) {
    const at = counted.get(diagram.systemId) ?? { diagrams: 0, questions: 0 }
    at.diagrams += 1
    at.questions += questionsOf(diagram)
    counted.set(diagram.systemId, at)
  }
  return Object.values(systems)
    .map((system) => ({
      id: system.id,
      name: system.name,
      diagrams: counted.get(system.id)?.diagrams ?? 0,
      questions: counted.get(system.id)?.questions ?? 0,
      lastOpened: system.updatedAt,
    }))
    .sort((one, other) => one.name.localeCompare(other.name, undefined, { sensitivity: 'base' }) || one.name.localeCompare(other.name))
}

/** A count said the way counts are said here: one on its own, the rest with the s. */
const saidCount = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`

/** What one diagram is asked: its open questions, read the same way the map's rows read theirs. */
const packsOf = (model: Model) => packRegistry.activeFor(model.packs).packs

/** What the menu is busy naming: a system to come, or the one the visitor is in. */
type Asking = 'new' | 'rename' | null

/**
 * The button that names the system the visitor is in, and the menu that opens under it. With
 * `compact`, the button carries the system's initials instead of its whole name (the rail's map
 * header says the name beside it); `initiallyOpen` starts with the menu showing, for the tests.
 */
export function SystemSwitcher({ compact = false, initiallyOpen = false }: { compact?: boolean; initiallyOpen?: boolean } = {}) {
  // The listing changes whenever a system is made, named or turned to, and the switcher reads what
  // is kept again for it: the counts of the open menu, and the name on the button.
  const listing = useDiagrams((state) => state.listing)
  void listing

  const currentId = currentSystemId()
  const current = currentId === null ? undefined : systemsKept().systems[currentId]
  // Nothing is in, so there is nothing to name: the button says what it is for, plainly, and the
  // menu it opens offers the systems kept and a new one, with none of them checked — there is no
  // current one to check — and no rename, for there is nothing here to name anew.
  const nameless = current === undefined || currentId === null
  const [open, setOpen] = useState(initiallyOpen)
  const [asking, setAsking] = useState<Asking>(null)
  const wrap = useRef<HTMLDivElement | null>(null)
  const trigger = useRef<HTMLButtonElement | null>(null)

  // The counts are the open menu's own work, asked for while it stands open and left alone while
  // it is shut: a closed switcher computes nothing of the questions.
  const summaries = open ? systemSummaries(systemsKept().systems, diagramsKept(), (diagram) => factsOf(diagram, packsOf).questions) : []

  /** The rows and naming items of the open menu, in the order they stand. */
  const menuItems = () => Array.from(wrap.current?.querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemradio"]') ?? [])

  // A press anywhere else puts the menu away, as the canvas's menu does.
  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !wrap.current?.contains(event.target)) {
        setAsking(null)
        setOpen(false)
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [open])

  // The menu's first item takes the focus as soon as the menu opens, the way the canvas's menu
  // starts; a naming box put away hands the keys back there too.
  useEffect(() => {
    if (!open || asking !== null) return
    menuItems()[0]?.focus()
  }, [open, asking])

  /** Puts the menu away and gives the keys back to the button that opened it. The keys come back
   *  only once the key that closed the menu has been let go: an Enter held while a name was
   *  confirmed would land its keyup on the button, and the button would take it as a press, opening
   *  the menu the confirm had just closed. A pointer put it away with no key held, so the keys come
   *  back when the page has nothing else of theirs. */
  const putAway = () => {
    setAsking(null)
    setOpen(false)
    const giveBack = () => trigger.current?.focus()
    const letGo = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Enter') return
      window.removeEventListener('keyup', letGo)
      giveBack()
    }
    window.addEventListener('keyup', letGo)
    window.setTimeout(() => {
      window.removeEventListener('keyup', letGo)
      if (document.activeElement === document.body) giveBack()
    }, 0)
  }

  const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // The keys are for the menu alone, so nothing behind it reads them: the tree's arrows, the
    // filter's Escape, the page's own chords.
    event.stopPropagation()
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault()
      putAway()
      return
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const items = menuItems()
    const here = items.findIndex((one) => one === document.activeElement)
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (here + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
    items[next]?.focus()
  }

  // The name typed is confirmed: the menu goes first, then the store is told to make the system or
  // name the one the visitor is in. The store trims the name and gives an empty one its own word.
  // The rename is reached only from its item, which stands in the menu when there is a system here
  // to name, so the asking is left alone when there is none.
  const confirmName = (value: string) => {
    putAway()
    if (asking === 'new') void useDiagrams.getState().create(value)
    else if (currentId !== null) void useDiagrams.getState().renameSystem(currentId, value)
  }

  const onNameKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // The keys are for the box alone, so the menu does not read the letters as its own.
    event.stopPropagation()
    if (event.key === 'Enter') {
      confirmName(event.currentTarget.value)
      return
    }
    if (event.key === 'Escape') setAsking(null)
  }

  return (
    <div ref={wrap} className="system-switcher">
      <button
        type="button"
        ref={trigger}
        className={compact ? 'system-switcher__trigger is-compact' : 'system-switcher__trigger'}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={nameless ? 'Systems' : `System: ${current.name}`}
        title={compact && !nameless ? current.name : undefined}
        onClick={() => {
          setAsking(null)
          setOpen((was) => !was)
        }}
      >
        {nameless ? (compact ? initialsOf('Systems') : 'Systems') : compact ? initialsOf(current.name) : current.name}
      </button>
      {open && (
        <div className="system-switcher__menu" role="menu" aria-label="Systems" onKeyDown={onMenuKeyDown}>
          {summaries.map((one) => (
            <button
              type="button"
              key={one.id}
              role={nameless ? 'menuitem' : 'menuitemradio'}
              data-id={one.id}
              className="system-switcher__item"
              aria-checked={nameless ? undefined : one.id === currentId}
              onClick={() => {
                putAway()
                void useDiagrams.getState().openSystem(one.id)
              }}
            >
              <span className="system-switcher__name">{one.name}</span>
              <span className="system-switcher__meta">
                {saidCount(one.diagrams, 'diagram')}
                {one.questions > 0 && ` · ${saidCount(one.questions, 'open question')}`}
                {` · opened ${formatCheckedDate(one.lastOpened)}`}
              </span>
            </button>
          ))}
          {asking === 'new' ? (
            <input
              id="system-new-name"
              type="text"
              className="system-switcher__input text-input"
              autoFocus
              defaultValue={UNTITLED_SYSTEM}
              aria-label="Name of the new system"
              onFocus={(event) => event.currentTarget.select()}
              onKeyDown={onNameKeyDown}
            />
          ) : (
            <button type="button" role="menuitem" className="system-switcher__item" onClick={() => setAsking('new')}>
              New system
            </button>
          )}
          {!nameless && (
            <button
              type="button"
              role="menuitem"
              className="system-switcher__item system-switcher__item--danger"
              onClick={() => {
                putAway()
                // The ask carries the name and the count, and wants the name typed before anything goes.
                const diagrams = diagramsKept().filter((diagram) => diagram.systemId === current.id).length
                useUi.getState().setDeleting({ kind: 'system', systemId: current.id, name: current.name, diagrams })
              }}
            >
              Delete system
            </button>
          )}
          {!nameless && (asking === 'rename' ? (
            <input
              id="system-rename-name"
              type="text"
              className="system-switcher__input text-input"
              autoFocus
              defaultValue={current.name}
              aria-label={`New name for ${current.name}`}
              onFocus={(event) => event.currentTarget.select()}
              onKeyDown={onNameKeyDown}
            />
          ) : (
            <button type="button" role="menuitem" className="system-switcher__item" onClick={() => setAsking('rename')}>
              Rename system
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
