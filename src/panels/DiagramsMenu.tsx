import { Check, ChevronDown, Copy, FileOutput, FolderOpen, ImageDown, Layers, Pencil, Plus, Save, Trash } from 'lucide-react'
import { useReactFlow } from '@xyflow/react'
import { Fragment, useEffect, useRef, useState } from 'react'
import { openSample } from '../canvas/focus.ts'
import { warmDrive } from '../io/files/driveProvider.ts'
import { availableProviders, providerOf } from '../io/files/providers.ts'
import { sharingOn } from '../io/share.ts'
import { bundledExamples, bundledExamplesIfReady } from '../state/examples.ts'
import type { Sample } from '../state/examples.ts'
import type { DiagramSummary } from '../io/storage.ts'
import { diagramsKept } from '../state/diagrams.ts'
import { LEVEL_LABEL } from '../model/levels.ts'
import { formatChecked, isCheckedStale } from '../model/checked.ts'
import { systemsOf } from '../io/systemMap.ts'
import { useDiagram } from '../state/store.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useUi } from '../state/ui.ts'
import { DriveSaveDialog } from './DriveSaveDialog.tsx'
import { SampleList } from './SampleList.tsx'
import { IconButton } from './IconButton.tsx'
import { CMD, whereKept } from './more.ts'
import { usePopover } from './popover.ts'

/** The name of the open diagram, and under it the diagrams kept in this browser. */
export function DiagramsMenu() {
  const popover = usePopover()
  const name = useDiagrams((state) => state.name)
  const level = useDiagram((state) => state.model.level)
  const checked = useDiagram((state) => state.model.checked)
  const author = useUi((state) => state.author)
  const listing = useDiagrams((state) => state.listing)
  const openId = useDiagrams((state) => state.id)
  const linkedFile = useDiagrams((state) => state.file)
  const fileInput = useRef<HTMLInputElement>(null)
  const flow = useReactFlow()
  const { create, duplicate, importFile, openRemote, saveAs, saveRemoteAs } = useDiagrams.getState()
  const providers = availableProviders()
  const hasLocal = providers.some((provider) => provider.id === 'local')
  const hasDrive = providers.some((provider) => provider.id === 'drive')
  const remoteProviders = providers.filter((provider) => provider.id !== 'local')
  const linked = linkedFile ? { name: linkedFile.name, label: providerOf(linkedFile.provider)?.label ?? linkedFile.provider } : null
  const [driveSaveOpen, setDriveSaveOpen] = useState(false)
  // The examples, once the bundled packs have been read: read already, drawn at once; still being read, drawn by the
  // effect below the moment they arrive.
  const [samples, setSamples] = useState<Sample[] | null>(() => bundledExamplesIfReady() ?? null)
  useEffect(() => {
    if (!popover.open) return
    if (hasDrive) warmDrive()
    void bundledExamples().then(setSamples)
  }, [popover.open, hasDrive])

  // Every action here is the last thing the menu does.
  const then = (action: () => void | Promise<unknown>) => {
    void action()
    popover.close()
  }

  return (
    <div className={popover.open ? 'popover-anchor is-open' : 'popover-anchor'} ref={popover.root}>
      <button type="button" className="topbar__diagram" aria-haspopup="dialog" aria-expanded={popover.open} aria-label="Diagrams" onClick={popover.toggle}>
        <span className="topbar__diagram-name">{name}</span>
        {/* The level the diagram is drawn at, from C4 (spec 12), when it is at one. */}
        {level !== undefined && <span className="topbar__level">{LEVEL_LABEL[level]}</span>}
        <ChevronDown size={14} aria-hidden="true" />
      </button>

      {popover.open && (
        <div className="popover popover--left popover--diagrams" role="dialog" aria-label="Diagrams">
          <h2 className="popover__title">Diagrams</h2>
          <p className={isCheckedStale(checked) ? 'popover__checked is-stale' : 'popover__checked'}>
            <span>{checked ? formatChecked(checked) : 'Not checked yet'}</span>
            <button
              type="button"
              className="link-button"
              onClick={() => useDiagram.getState().markChecked(author.trim() || 'Someone')}
            >
              Mark as checked
            </button>
          </p>
          <p className="popover__text">{whereKept(sharingOn())}</p>

          <ul className="diagrams">
            {(() => {
              // Grouped by system, with the top of each first (spec 19, N.2).
              const groups = systemsOf(diagramsKept())
              const grouped = new Set(groups.flatMap((group) => group.members.map((one) => one.id)))
              const rows: { diagram: (typeof listing)[number]; system?: string }[] = groups.flatMap((group) =>
                group.members.map((one, index) => ({
                  diagram: listing.find((item) => item.id === one.id) ?? { id: one.id, name: one.name, savedAt: one.savedAt },
                  system: index === 0 ? group.top.name : undefined,
                })),
              )
              for (const diagram of listing) if (!grouped.has(diagram.id)) rows.push({ diagram })
              return rows.map(({ diagram, system }) => (
                <Fragment key={diagram.id}>
                  {system !== undefined && <li className="diagrams__system">{system}</li>}
                  <DiagramRow diagram={diagram} current={diagram.id === openId} onDone={popover.close} />
                </Fragment>
              ))
            })()}
          </ul>

          {/* The actions stand above the examples on purpose. The examples are read while the menu is open, and the
              block they make is drawn in late: under the actions, a late block moved every action down the moment it
              arrived, and a click aimed at Duplicate landed on the sample that had just taken its place. Above them,
              a late block moves nothing a click may be aimed at. */}
          <div className="diagrams__actions">
            <button type="button" className="diagrams__action" title="A new diagram starts with core alone" onClick={() => then(() => create())}>
              <Plus size={16} aria-hidden="true" />
              New diagram
            </button>
            <button type="button" className="diagrams__action" onClick={() => then(duplicate)}>
              <Copy size={16} aria-hidden="true" />
              Duplicate
            </button>
            {/* Its name is too long for half the width, so it takes a row of its own. */}
            <button type="button" className="diagrams__action diagrams__action--wide" title="For the new diagram, switches on the packs this one has" onClick={() => then(() => create(undefined, true))}>
              <Layers size={16} aria-hidden="true" />
              New with the same packs
            </button>
            <button type="button" className="diagrams__action" onClick={() => (hasLocal ? then(() => openRemote('local')) : fileInput.current?.click())}>
              <FolderOpen size={16} aria-hidden="true" />
              Open a file…
            </button>
            {hasLocal && (
              <button type="button" className="diagrams__action" onClick={() => then(() => saveRemoteAs('local'))}>
                <Save size={16} aria-hidden="true" />
                Save to a file…
              </button>
            )}
            <button type="button" className="diagrams__action" onClick={() => then(saveAs)}>
              <FileOutput size={16} aria-hidden="true" />
              Download
            </button>
            <button type="button" className="diagrams__action" onClick={() => then(() => useUi.getState().setExporting(true))}>
              <ImageDown size={16} aria-hidden="true" />
              Export…
            </button>
            {remoteProviders.map((provider) => (
              <Fragment key={provider.id}>
                <button type="button" className="diagrams__action diagrams__action--wide" onClick={() => then(() => openRemote(provider.id))}>
                  <FolderOpen size={16} aria-hidden="true" />
                  Open from {provider.label}…
                </button>
                <button
                  type="button"
                  className="diagrams__action diagrams__action--wide"
                  onClick={() => {
                    if (provider.id === 'drive') {
                      popover.close()
                      setDriveSaveOpen(true)
                    } else {
                      then(() => saveRemoteAs(provider.id))
                    }
                  }}
                >
                  <Save size={16} aria-hidden="true" />
                  Save to {provider.label}…
                </button>
              </Fragment>
            ))}
          </div>

          {samples && samples.length > 0 && (
            <>
              <h3 className="diagrams__heading">Examples</h3>
              <SampleList
                samples={samples}
                onOpen={(sample) => {
                  openSample(sample, flow)
                  popover.close()
                }}
              />
            </>
          )}

          <p className="popover__foot">
            {linked ? `${CMD}+S saves to "${linked.name}" on ${linked.label}.` : 'A diagram file dropped anywhere on the page opens as a new diagram.'}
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
      )}

      {driveSaveOpen && <DriveSaveDialog onClose={() => setDriveSaveOpen(false)} />}
    </div>
  )
}

/** One diagram in the list: open it, or rename or delete it. Deleting asks first, because it cannot be undone. */
function DiagramRow({ diagram, current, onDone }: { diagram: DiagramSummary; current: boolean; onDone: () => void }) {
  const [renaming, setRenaming] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const cancelled = useRef(false)
  const { open, rename, remove } = useDiagrams.getState()

  if (renaming) {
    return (
      <li className="diagrams__row">
        <input
          id={`diagram-rename-${diagram.id}`}
          className="text-input diagrams__rename"
          autoFocus
          defaultValue={diagram.name}
          aria-label={`New name for ${diagram.name}`}
          // The whole name is selected, so typing replaces it.
          onFocus={(event) => event.currentTarget.select()}
          onBlur={(event) => {
            const name = event.target.value.trim()
            if (!cancelled.current && name !== '' && name !== diagram.name) rename(name, diagram.id)
            onDone()
          }}
          onKeyDown={(event) => {
            // Escape puts the old name back, and is for this box alone: the menu stays open.
            event.stopPropagation()
            if (event.key === 'Enter') event.currentTarget.blur()
            if (event.key === 'Escape') {
              cancelled.current = true
              setRenaming(false)
            }
          }}
        />
      </li>
    )
  }

  if (confirming) {
    return (
      <li className="diagrams__row is-confirming">
        <span className="diagrams__ask">
          Delete “{diagram.name}”? There is no way to undo that.
        </span>
        <button
          type="button"
          className="diagrams__choice is-danger"
          onClick={() => {
            void remove(diagram.id)
            onDone()
          }}
        >
          <Trash size={14} aria-hidden="true" />
          Delete
        </button>
        <button type="button" className="diagrams__choice" onClick={() => setConfirming(false)}>
          <Check size={14} aria-hidden="true" />
          Keep
        </button>
      </li>
    )
  }

  return (
    <li className={current ? 'diagrams__row is-current' : 'diagrams__row'}>
      <button
        type="button"
        className="diagrams__open"
        disabled={current}
        aria-current={current ? 'true' : undefined}
        title={current ? 'This is the open diagram' : `Open ${diagram.name}`}
        onClick={() => {
          void open(diagram.id)
          onDone()
        }}
      >
        <span className="diagrams__name">{diagram.name}</span>
        <span className="diagrams__when">{current ? 'Open now' : `Saved ${when(diagram.savedAt)}`}</span>
      </button>
      <IconButton
        label={`Rename ${diagram.name}`}
        onClick={() => {
          cancelled.current = false
          setRenaming(true)
        }}
      >
        <Pencil size={14} />
      </IconButton>
      <IconButton label={`Delete ${diagram.name}`} onClick={() => setConfirming(true)}>
        <Trash size={14} />
      </IconButton>
    </li>
  )
}

/** When a diagram was saved, shortly: "Dec 5, 14:03". */
function when(stamp: number): string {
  return new Date(stamp).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}
