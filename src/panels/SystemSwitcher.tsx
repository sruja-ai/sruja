import { ChevronDown } from 'lucide-react'
import { plural } from '../model/summary.ts'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent, RefObject } from 'react'
import { UNTITLED_SYSTEM } from '../io/diagrams.ts'
import { formatCheckedDate } from '../model/checked.ts'
import { initialsOf } from '../io/mapTree.ts'
import { factsOf } from '../io/systemMap.ts'
import { packsOf } from '../state/peek.ts'
import { systemSummaries } from './systemSummaries.ts'
import { currentSystemId, diagramsKept, systemsKept, useDiagrams } from '../state/diagrams.ts'
import { usePacksReady } from '../state/packsReady.ts'
import { visitSystem } from '../state/overviewNavigation.ts'
import { useUi } from '../state/ui.ts'

/*
 * The switcher above the map: the one system the visitor is in, named on a button, and the menu
 * that moves between the systems kept in this browser. A row of the menu says what a system holds
 * and what is still asked of it, and opens its overview; beneath the rows, new and
 * rename take a name in place. All plain reading of the kept diagrams: no drawing.
 */


/** What the menu is busy naming: a system to come, or the one the visitor is in. */
type Asking = 'new' | 'rename' | null

/**
 * The button that names the system the visitor is in, and the menu that opens under it. With
 * `compact`, the button carries the system's initials instead of its whole name (the rail's map
 * header says the name beside it); `initiallyOpen` starts with the menu showing, for the tests.
 * `focusAfterRemoval` takes the focus where a rename or a deletion makes the parent stop showing the switcher.
 */
export function SystemSwitcher({
  compact = false,
  initiallyOpen = false,
  focusAfterRemoval,
}: { compact?: boolean; initiallyOpen?: boolean; focusAfterRemoval?: RefObject<HTMLButtonElement | null> } = {}) {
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
  // The packs being all here is worth saying the counts again (the PR #135 review).
  usePacksReady()
  const summaries = open ? systemSummaries(systemsKept().systems, diagramsKept(), (diagram) => factsOf(diagram, packsOf).questions) : []
  // The one diagram of a system that holds exactly one, when the menu is on: what the move offers.
  const singleDiagramId =
    nameless || !open
      ? null
      : (summaries.find((summary) => summary.id === current?.id)?.diagrams === 1
          ? diagramsKept().find((diagram) => diagram.systemId === current?.id)?.id
          : undefined) ?? null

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
    const giveBack = () => (trigger.current ?? focusAfterRemoval?.current)?.focus()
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

  /** Puts the menu away and opens a dialog in its place. The button takes the focus first, at once: the dialog gives the
   *  focus back to whatever held it before, and a later hand-back would take it from the dialog. */
  const openInstead = (openDialog: () => void) => {
    setAsking(null)
    setOpen(false)
    trigger.current?.focus()
    openDialog()
  }

  // Deleting a system can take the button away after the dialog has given it the focus. The cleanup runs while the button
  // is still in the page, so it can tell that the focus was there.
  const focusFallback = useCallback(() => focusAfterRemoval?.current?.focus(), [focusAfterRemoval])
  useLayoutEffect(() => {
    const button = trigger.current
    return () => {
      if (button !== null && document.activeElement === button) focusFallback()
    }
  }, [focusFallback])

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

  const shown = nameless ? (compact ? initialsOf('Systems') : 'Systems') : compact ? initialsOf(current.name) : current.name
  const triggerLabel = nameless
    ? compact
      ? `Systems (${shown})`
      : 'Systems'
    : compact
      ? `System: ${current.name} (${shown})`
      : `System: ${current.name}`

  return (
    <div ref={wrap} className="system-switcher">
      <button
        type="button"
        ref={trigger}
        className={compact ? 'system-switcher__trigger is-compact' : 'system-switcher__trigger'}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={triggerLabel}
        title={compact && !nameless ? current.name : undefined}
        onClick={() => {
          setAsking(null)
          setOpen((was) => !was)
        }}
      >
        {compact ? shown : <><span className="system-switcher__name">{shown}</span><ChevronDown size={16} aria-hidden="true" /></>}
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
                void visitSystem(one.id)
              }}
            >
              <span className="system-switcher__name">{one.name}</span>
              <span className="system-switcher__meta">
                {plural(one.diagrams, 'diagram')}
                {one.questions > 0 && ` · ${plural(one.questions, 'open question')}`}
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
          {/* A system that holds one diagram can join another: the move is the same choosing the
              report offers, and it opens over the page (the systems change, phase 5B). */}
          {singleDiagramId !== null && (
            <button
              type="button"
              role="menuitem"
              className="system-switcher__item"
              onClick={() => openInstead(() => useUi.getState().setMovingInto({ childId: singleDiagramId }))}
            >
              Move into a system…
            </button>
          )}
          {!nameless && <div role="separator" className="system-switcher__divider" />}
          {!nameless && (
            <button
              type="button"
              role="menuitem"
              className="system-switcher__item system-switcher__item--danger"
              onClick={() => {
                // The ask carries the name and the count, and wants the name typed before anything goes.
                const diagrams = diagramsKept().filter((diagram) => diagram.systemId === current.id).length
                openInstead(() => useUi.getState().setDeleting({ kind: 'system', systemId: current.id, name: current.name, diagrams }))
              }}
            >
              Delete system
            </button>
          )}
        </div>
      )}
    </div>
  )
}
