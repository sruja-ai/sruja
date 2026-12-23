import { Check, ChevronDown, ChevronUp, Copy, Ellipsis, FolderOpen, Pencil, Plus, Trash } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { availableProviders, providerOf } from '../io/files/providers.ts'
import { linkTo } from '../io/share.ts'
import { copyText } from '../io/systemClipboard.ts'
import type { MyShare } from '../io/share.ts'
import { sharingOn } from '../io/share.ts'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { bundledExamples, bundledExamplesIfReady, openExample } from '../state/examples.ts'
import type { Sample } from '../state/examples.ts'
import type { DiagramSummary } from '../io/storage.ts'
import { diagramsKept, recentDiagrams, useDiagrams, useDiagramsKept } from '../state/diagrams.ts'
import { systemsOf } from '../io/systemMap.ts'
import { indentOf } from '../io/mapTree.ts'
import { useUi } from '../state/ui.ts'
import { Dialog } from './Dialog.tsx'
import { MyLinks } from './MyLinks.tsx'
import { SampleList } from './SampleList.tsx'
import { IconButton } from './IconButton.tsx'
import { CMD } from './more.ts'
import { usePopover } from './popover.ts'
import { useWhereItLives } from './whereItLives.ts'

/*
 * The Library: the one list of every diagram, opened from the name on the bar. Starting and opening
 * live at the head — New, Open a file, Drive — and the sections follow: the diagrams kept on this
 * device, most recently used first; My links and Watching, moved here from Share; the examples.
 * Saving and exporting the open diagram are More's to offer, and marking one as checked is the
 * diagram's Properties: none of them are copied here.
 */

/** The Library sheet. App draws it, as it draws the other sheets. */
export function Library() {
  const open = useUi((state) => state.library)
  if (!open) return null
  return <LibrarySheet />
}

function LibrarySheet() {
  const close = () => useUi.getState().setLibrary(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const linkedFile = useDiagrams((state) => state.file)
  const providers = availableProviders()
  const hasLocal = providers.some((provider) => provider.id === 'local')
  const remoteProviders = providers.filter((provider) => provider.id !== 'local')
  const { create, importFile, openRemote } = useDiagrams.getState()
  // The examples, once the bundled packs have been read: read already, drawn at once; still being read, drawn by the
  // effect below the moment they arrive.
  const [samples, setSamples] = useState<Sample[] | null>(() => bundledExamplesIfReady() ?? null)
  useEffect(() => {
    void bundledExamples().then(setSamples)
  }, [])

  // Every action here is the last thing the sheet does.
  const then = (action: () => void | Promise<unknown>) => {
    void action()
    close()
  }

  return (
    <Dialog title="Library" onClose={close}>
      <div className="library">
        <div className="library__head">
          <NewActions create={create} />
          <div className="library__opens">
            <button type="button" className="library__action button" onClick={() => (hasLocal ? then(() => openRemote('local')) : fileInput.current?.click())}>
              <FolderOpen size={14} aria-hidden="true" />
              Open a file…
            </button>
            {remoteProviders.map((provider) => (
              <button type="button" className="library__action button" key={provider.id} onClick={() => then(() => openRemote(provider.id))}>
                <FolderOpen size={14} aria-hidden="true" />
                Open from {provider.label}…
              </button>
            ))}
          </div>
        </div>

        <OnThisDevice onDone={close} />

        {sharingOn() && firebaseAuth().available && (
          <section className="library__section">
            <h3 className="help__heading">My links</h3>
            <MyLinks
              onOpen={(one: MyShare) => {
                // A team link opens by its id, so its link can be copied from a row. An anonymous one
                // opens by its key, which only the browser that made it has: its settings stand in.
                if (one.mode === 'team') void copyText(linkTo(window.location.href, { id: one.id, key: null }))
                else useUi.getState().setLinkSettings({ id: one.id, mode: one.mode, title: one.title || one.id, expiresAt: one.expiresAt })
              }}
            />
          </section>
        )}

        {samples && samples.length > 0 && (
          <section className="library__section">
            <h3 className="help__heading">Examples</h3>
            <SampleList
              samples={samples}
              onOpen={(sample) => {
                void openExample(sample)
                close()
              }}
            />
          </section>
        )}

        <p className="popover__foot">
          {linkedFile
            ? `${CMD}+S saves to "${linkedFile.name}" on ${providerOf(linkedFile.provider)?.label ?? linkedFile.provider}.`
            : 'A diagram file dropped anywhere on the page opens as a new diagram.'}
        </p>
        <input
          id="diagram-file"
          ref={fileInput}
          type="file"
          accept=".json,application/json"
          className="visually-hidden"
          aria-hidden="true"
          tabIndex={-1}
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) then(() => importFile(file))
            event.target.value = ''
          }}
        />
      </div>
    </Dialog>
  )
}

/** Starting a diagram: New, with the same packs to be had under its small arrow. */
function NewActions({ create }: { create: (name?: string, samePacks?: boolean) => Promise<void> }) {
  const [moreAsked, setMoreAsked] = useState(false)
  const close = () => useUi.getState().setLibrary(false)
  const then = (action: () => void | Promise<unknown>) => {
    void action()
    close()
  }

  return (
    <div className="library__new">
      <button type="button" className="library__action button button--primary" onClick={() => then(() => create())}>
        <Plus size={14} aria-hidden="true" />
        New
      </button>
      <button
        type="button"
        className="library__action button library__arrow"
        title="For the new diagram, switches on the packs this one has"
        aria-label="New with the same packs"
        aria-expanded={moreAsked}
        onClick={() => setMoreAsked((asked) => !asked)}
      >
        {moreAsked ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
      </button>
      {moreAsked && (
        <button type="button" className="library__action library__same-packs" onClick={() => then(() => create(undefined, true))}>
          New with the same packs
        </button>
      )}
    </div>
  )
}

/** The diagrams kept in this browser: the open one first, then the recent order, then the rest. */
function OnThisDevice({ onDone }: { onDone: () => void }) {
  const listing = useDiagrams((state) => state.listing)
  const openId = useDiagrams((state) => state.id)
  const viewOnly = useUi((state) => state.viewOnly)
  const { said } = useWhereItLives()

  const diagrams = useDiagramsKept()
  const contextOf = useMemo(() => {
    // Only children need a system label. If a child belongs to two systems, show the first.
    const context = new Map<string, string>()
    for (const group of systemsOf(diagrams)) {
      for (const member of group.members) {
        if (member.id !== group.top.id && !context.has(member.id)) context.set(member.id, group.top.name)
      }
    }
    return context
  }, [diagrams])

  const recent = recentDiagrams()
  const rank = (id: string) => {
    if (id === openId) return -1
    const at = recent.indexOf(id)
    return at === -1 ? Number.MAX_SAFE_INTEGER : at
  }
  const rows = [...listing].sort((one, other) => rank(one.id) - rank(other.id) || other.savedAt - one.savedAt)

  // A child of a kept parent hangs under it, the recent order kept within a family; one whose parent
  // is not kept here stands at the top, with only its words to say where it belongs. The set-in is
  // the map tree's, so the two lists read alike.
  const byId = new Map(diagrams.map((diagram) => [diagram.id, diagram]))
  const childrenOf = new Map<string, DiagramSummary[]>()
  const tops: DiagramSummary[] = []
  for (const row of rows) {
    const parentId = byId.get(row.id)?.parent?.diagramId ?? null
    if (parentId !== null && byId.has(parentId)) {
      const family = childrenOf.get(parentId)
      if (family === undefined) childrenOf.set(parentId, [row])
      else family.push(row)
    } else tops.push(row)
  }
  const placed: { row: DiagramSummary; depth: number }[] = []
  const hang = (row: DiagramSummary, depth: number) => {
    placed.push({ row, depth })
    for (const child of childrenOf.get(row.id) ?? []) hang(child, depth + 1)
  }
  for (const top of tops) hang(top, 0)
  // A kept tree has no circle, the checker refusing one, but a listing come round anyway is still
  // shown: what the walk above did not reach stands at the top, in the order it was listed in.
  const seen = new Set(placed.map(({ row }) => row.id))
  for (const row of rows) if (!seen.has(row.id)) placed.push({ row, depth: 0 })

  return (
    <section className="library__section">
      <h3 className="help__heading">On this device</h3>
      {/* While only looking, a window under 600 wide hides the bar's line, and this sheet is where
          such a visit is sent — so the sentence stands here, plain words, with no button: its own
          action ('library') would open the sheet it already stands in. */}
      {viewOnly && <p className="library__where">{said.words}</p>}
      {rows.length === 0 ? (
        <p className="share__note">No diagrams kept here yet. New, or an example below, begins one.</p>
      ) : (
        <ul className="library__diagrams">
          {placed.map(({ row, depth }) => (
            <DiagramRow key={row.id} row={row} current={row.id === openId} context={contextOf.get(row.id)} depth={depth} onDone={onDone} />
          ))}
        </ul>
      )}
    </section>
  )
}

/** One diagram kept here: opening it, and its actions in one menu. Deleting asks first, because it cannot be undone. */
function DiagramRow({ row, current, context, depth, onDone }: { row: DiagramSummary; current: boolean; context: string | undefined; depth: number; onDone: () => void }) {
  const [renaming, setRenaming] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const renameFinished = useRef(false)
  const restoreActionsFocus = useRef(false)
  const menu = usePopover()
  const { open, rename, remove, duplicate, duplicateSystem } = useDiagrams.getState()

  // Move focus back to this row's Actions button after Enter saves or Escape cancels a rename.
  useEffect(() => {
    if (renaming || !restoreActionsFocus.current) return
    restoreActionsFocus.current = false
    menu.root.current?.querySelector<HTMLButtonElement>('.icon-button')?.focus()
  }, [renaming, menu.root])

  const finishRename = (rawValue: string, save: boolean, restoreFocus: boolean) => {
    if (renameFinished.current) return
    renameFinished.current = true
    const name = rawValue.trim()
    if (save && name !== '' && name !== row.name) rename(name, row.id)
    if (restoreFocus) restoreActionsFocus.current = true
    setRenaming(false)
  }
  // A system's top is copied whole, new ids throughout — a bare copy of it would hang in no system
  // with its insides still opening the original's children — and a child is never duplicated alone
  // (the change, edge cases). The row's place in the tree picks the copy the menu offers.
  const own = diagramsKept().find((one) => one.id === row.id)
  const copyRow = () => (own !== undefined && own.parent === null && own.systemId !== '' ? duplicateSystem(row.id) : duplicate(row.id))

  // A child of a kept parent stands set in under it, a step for each level, as the map's tree does;
  // the class says so for the sheets, the indent carries it where the eye is. The row keeps both
  // while its name is being typed or its delete is being asked, so it does not jump as it changes.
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
          // The whole name is selected, so typing replaces it.
          onFocus={(event) => event.currentTarget.select()}
          onBlur={(event) => finishRename(event.target.value, true, false)}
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
