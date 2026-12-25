import { Check, Copy, Ellipsis, Pencil, Trash } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { DiagramSummary } from '../io/storage.ts'
import { focusStays, selectOnOpen } from '../canvas/focusedItem.ts'
import { indentOf } from '../io/mapTree.ts'
import { diagramsKept, useDiagrams } from '../state/diagrams.ts'
import { IconButton } from './IconButton.tsx'
import { usePopover } from './popover.ts'
import { commitRenameDraft, createRenameDraft, restoreNameOnEscape } from './renameDraft.ts'

/*
 * One row of the Library's kept diagrams: opening it, and its actions in one menu. Deleting asks
 * first, because it cannot be undone. `depth` says how far the row hangs under its parent, and the
 * row keeps that set-in while its name is being typed or its delete is being asked.
 */

export function DiagramRow({ row, current, context, depth, onDone }: { row: DiagramSummary; current: boolean; context: string | undefined; depth: number; onDone: () => void }) {
  const [renaming, setRenaming] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const renameFinished = useRef(false)
  // Tracks the opening name and the actual stored name so Escape restores the opening name after a
  // tab switch saved an edit, unless another tab changed the diagram since.
  const renameDraft = useRef(createRenameDraft(row.name))
  const restoreActionsFocus = useRef(false)
  const menu = usePopover()
  const { open, rename, remove, duplicate, duplicateSystem } = useDiagrams.getState()

  // Closing the box gives up a name that could not be stored.
  useEffect(() => (renaming ? () => useDiagrams.setState({ refusedRename: null }) : undefined), [renaming])

  // Move focus back to this row's Actions button after Enter saves or Escape cancels a rename.
  useEffect(() => {
    if (renaming || !restoreActionsFocus.current) return
    restoreActionsFocus.current = false
    menu.root.current?.querySelector<HTMLButtonElement>('.icon-button')?.focus()
  }, [renaming, menu.root])

  const renameTo = (rawValue: string) => {
    commitRenameDraft(renameDraft.current, row.id, row.name, rawValue, (name) => name === null || rename(name, row.id))
  }
  const finishRename = (rawValue: string, save: boolean, restoreFocus: boolean) => {
    if (renameFinished.current) return
    renameFinished.current = true
    if (save) {
      renameTo(rawValue)
    } else {
      const previous = restoreNameOnEscape(renameDraft.current, row.id)
      if (previous !== null) rename(previous, row.id)
    }
    if (restoreFocus) restoreActionsFocus.current = true
    setRenaming(false)
  }
  // A system's top is copied whole, new ids throughout — a bare copy of it would hang in no system
  // with its insides still opening the original's children — and a child is never duplicated alone
  // (the change, edge cases). The row's place in the tree picks the copy the menu offers.
  const own = diagramsKept().find((one) => one.id === row.id)
  const copyRow = () => (own !== undefined && own.parent === null && own.systemId !== '' ? duplicateSystem(row.id) : duplicate(row.id))

  // A child of a kept parent stands set in under it, a step for each level, as the map's tree does;
  // the class says so for the sheets, the indent carries it where the eye is.
  const rowClass = ['library__row', depth > 0 && 'is-nested', current && 'is-current'].filter(Boolean).join(' ')
  const indent = depth > 0 ? { paddingInlineStart: indentOf(depth) } : undefined

  if (renaming) {
    return (
      <li className={rowClass} style={indent}>
        <input
          id={`library-rename-${row.id}`}
          className="text-input library__rename"
          autoFocus
          defaultValue={row.name}
          aria-label={`New name for ${row.name}`}
          ref={selectOnOpen}
          // Told that the focus left because the page is going away or out of sight, the name is written and the box stays.
          onBlur={(event) => (focusStays(event) ? renameTo(event.target.value) : finishRename(event.target.value, true, false))}
          onKeyDown={(event) => {
            // Enter and Escape are this box's alone: the sheet stays open either way. Calling
            // preventDefault keeps Enter from triggering a synthetic click on the Library opener.
            if (event.key !== 'Enter' && event.key !== 'Escape') return
            event.preventDefault()
            event.stopPropagation()
            if (event.key === 'Enter') finishRename(event.currentTarget.value, true, true)
            if (event.key === 'Escape') finishRename(event.currentTarget.value, false, true)
          }}
        />
      </li>
    )
  }

  if (confirming) {
    return (
      <li className={`${rowClass} is-confirming`} style={indent}>
        <span className="library__ask">Delete “{row.name}”? There is no way to undo that.</span>
        <button
          type="button"
          className="button is-danger"
          onClick={() => {
            void remove(row.id)
            onDone()
          }}
        >
          <Trash size={14} aria-hidden="true" />
          Delete
        </button>
        <button type="button" className="button" onClick={() => setConfirming(false)}>
          <Check size={14} aria-hidden="true" />
          Keep
        </button>
      </li>
    )
  }

  // The row's actions, in one place: opening is the row itself, so the menu holds the rest.
  const act = (action: () => void | Promise<unknown>) => {
    menu.close()
    void action()
    onDone()
  }

  return (
    <li className={rowClass} style={indent}>
      <div
        className="popover-anchor"
        ref={menu.root}
        onKeyDown={(event) => {
          // Escape is the menu's way back first: it closes the menu and is not let on to the sheet,
          // which the next Escape closes, as a sheet's Escape does.
          if (menu.open && event.key === 'Escape') {
            event.stopPropagation()
            menu.close()
          }
        }}
      >
        <button
          type="button"
          className="library__open"
          disabled={current}
          aria-current={current ? 'true' : undefined}
          title={current ? 'This is the open diagram' : `Open ${row.name}`}
          onClick={() => act(() => open(row.id))}
        >
          <span className="library__name">{row.name}</span>
          <span className="library__when">
            {current ? 'Open now' : `Saved ${when(row.savedAt)}`}
            {context !== undefined && ` · part of ${context}`}
          </span>
        </button>
        <IconButton label={`Actions for ${row.name}`} onClick={menu.toggle} hasPopup="menu" expanded={menu.open}>
          <Ellipsis size={14} />
        </IconButton>
        {menu.open && (
          <ul className="menu library__menu" role="menu" aria-label={`Actions for ${row.name}`}>
            <li role="none">
              <button type="button" role="menuitem" className="menu__option" disabled={current} onClick={() => act(() => open(row.id))}>
                <span className="menu__label">Open</span>
              </button>
            </li>
            <li role="none">
              <button
                type="button"
                role="menuitem"
                className="menu__option"
                onClick={() => {
                  renameFinished.current = false
                  renameDraft.current = createRenameDraft(row.name)
                  menu.close()
                  setRenaming(true)
                }}
              >
                <span className="menu__label">
                  <Pencil size={14} aria-hidden="true" /> Rename
                </span>
              </button>
            </li>
            <li role="none">
              <button type="button" role="menuitem" className="menu__option" onClick={() => act(() => copyRow())}>
                <span className="menu__label">
                  <Copy size={14} aria-hidden="true" /> {own !== undefined && own.parent === null && own.systemId !== '' ? 'Duplicate system' : 'Duplicate'}
                </span>
              </button>
            </li>
            <li role="none">
              <button
                type="button"
                role="menuitem"
                className="menu__option"
                onClick={() => {
                  menu.close()
                  setConfirming(true)
                }}
              >
                <span className="menu__label">
                  <Trash size={14} aria-hidden="true" /> Delete
                </span>
              </button>
            </li>
          </ul>
        )}
      </div>
    </li>
  )
}

/** When a diagram was saved, shortly: "Dec 5, 14:03". */
function when(stamp: number): string {
  return new Date(stamp).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}
