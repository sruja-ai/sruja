import { useEffect, useMemo, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { requestRemoveBlockType } from '../canvas/remove.ts'
import { blockShapeValue, shapeOf } from '../model/blockShapes.ts'
import type { PaletteEntry } from '../packs/types.ts'
import { iconOf, isKindOf, paletteEntry } from '../packs/resolve.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { BlockLibrarySection } from './BlockLibrarySection.tsx'
import {
  changeIdOf,
  draftOf,
  entryOf,
  fieldIdOf,
  freshDraft,
  removeIdOf,
  sameDraft,
  SHEET_IDS,
} from './customBlockDraft.ts'
import type { BlockDraft, DraftContext, KindChoice } from './customBlockDraft.ts'
import { CustomBlockEditor } from './CustomBlockEditor.tsx'
import { CustomBlockList } from './CustomBlockList.tsx'
import { EXTENDABLE_KINDS } from './customBlocks.ts'
import { heldValuesOf } from '../model/customTypeValues.ts'
import { Dialog } from './Dialog.tsx'
import './custom-blocks.css'

/**
 * The block types this drawing defines (spec 10), and the sheet to define them: a name, the core kind of block it
 * is, an icon, one of the colours, where it sits in the panel, and properties of its own, up to eight. The rules
 * read a type as they read the kind it extends, so nothing new is needed for the review to ask about it. One undo
 * step for defining, changing or taking one away; a change keeps the type's id, so the blocks drawn with it keep
 * their type and their values.
 */

/** What the sheet shows: the list of types, one being written, or the question put to one being left unsaved. */
type Screen =
  | { at: 'list' }
  | { at: 'edit'; draft: BlockDraft; opened: BlockDraft; tried: boolean }
  | { at: 'leave'; draft: BlockDraft; opened: BlockDraft; tried: boolean; to: 'list' | 'close' }

type Editing = { draft: BlockDraft; opened: BlockDraft; tried: boolean }

const NO_PROBLEMS: Readonly<Record<string, string>> = {}

/** The list read when the drawing defines no types of its own. Standing still, it is the same answer at every read, where a list made at each read would be a new one each time and have the sheet drawn again without end. */
const NO_BLOCKS: readonly PaletteEntry[] = []

export function CustomBlocksSheet() {
  const open = useUi((state) => state.customBlocks)
  if (!open) return null
  return <CustomBlocksDialog />
}

function CustomBlocksDialog() {
  const model = useDiagram((state) => state.model)
  const packs = useDiagram((state) => state.packs)
  const defined = useDiagram((state) => state.model.blocks ?? NO_BLOCKS)
  const { defineBlockType, redefineBlockType } = useDiagram.getState()
  const [screen, setScreen] = useState<Screen>({ at: 'list' })
  // The type whose removal is being asked about.
  const [asking, setAsking] = useState<string | null>(null)
  const [trouble, setTrouble] = useState<string | null>(null)
  const [removeTrouble, setRemoveTrouble] = useState<string | null>(null)
  // The control that takes the focus once what was asked for is drawn, so the focus never falls to the page.
  const [focusOn, setFocusOn] = useState<{ id: string } | null>(null)
  const context = useMemo<DraftContext>(
    () => ({ defined, packs, nodes: model.nodes }),
    [defined, packs, model.nodes],
  )

  const close = () => useUi.getState().setCustomBlocks(false)

  useEffect(() => {
    // The sheet opens on its list: the focus goes to its first type as it stands then, or to the way to add one.
    const first = useDiagram.getState().model.blocks?.at(0)
    document.getElementById(first === undefined ? SHEET_IDS.add : changeIdOf(first.type))?.focus()
  }, [])

  useEffect(() => {
    if (focusOn === null) return
    const element = document.getElementById(focusOn.id)
    // A group of tiles is not a control of its own: the focus goes to its first radio.
    const target = element?.matches('input, select, textarea, button') ? element : element?.querySelector<HTMLElement>('input, select, textarea, button')
    target?.focus()
  }, [focusOn])

  const openEditor = (draft: BlockDraft) => {
    setTrouble(null)
    setRemoveTrouble(null)
    setScreen({ at: 'edit', draft, opened: structuredClone(draft), tried: false })
    setFocusOn({ id: fieldIdOf('label') })
  }

  const save = (editing: Editing) => {
    const result = entryOf(editing.draft, context)
    if (!result.ok) {
      setScreen({ ...editing, at: 'edit', tried: true })
      setFocusOn({ id: fieldIdOf(Object.keys(result.problems)[0] ?? '') })
      return
    }
    // A type not saved yet is added; one that is saved is changed in its place. Only adding can be refused, at the limit.
    const shape = editing.draft.shape === undefined ? 'card' : editing.draft.shape
    if (editing.draft.type === '') {
      const warnings = defineBlockType(result.entry, shape)
      if (warnings.length > 0) {
        setTrouble(warnings[0] ?? null)
        return
      }
    } else redefineBlockType(result.entry, shape)
    setTrouble(null)
    setAsking(null)
    setScreen({ at: 'list' })
    setFocusOn({ id: changeIdOf(result.entry.type) })
  }

  /** Leaves the editor for the list, the focus going to the button that opened it. */
  const backToList = (opened: BlockDraft) => {
    setScreen({ at: 'list' })
    setFocusOn({ id: opened.type === '' ? SHEET_IDS.add : changeIdOf(opened.type) })
  }

  /** Cancel or Escape in the editor. What was written and not saved is asked about before it is left. */
  const leaveEditor = (editing: Editing) => {
    if (sameDraft(editing.draft, editing.opened)) return backToList(editing.opened)
    setScreen({ ...editing, at: 'leave', to: 'list' })
    setFocusOn({ id: SHEET_IDS.keepEditing })
  }

  /** Close, or Escape on the card. A half-written type is kept, and the person is asked. */
  const requestClose = () => {
    if (screen.at === 'list' || sameDraft(screen.draft, screen.opened)) return close()
    setScreen({ ...screen, at: 'leave', to: 'close' })
    setFocusOn({ id: SHEET_IDS.keepEditing })
  }

  const keepEditing = () => {
    if (screen.at === 'list') return
    setScreen({ at: 'edit', draft: screen.draft, opened: screen.opened, tried: screen.tried })
    setFocusOn({ id: fieldIdOf('label') })
  }

  const askRemove = (entry: PaletteEntry) => {
    setRemoveTrouble(null)
    // In use: a block on the canvas of this type, or of a type defined after it that extends it.
    if (!model.nodes.some((node) => node.type === entry.type || isKindOf(packs, node.type, entry.type))) {
      requestRemoveBlockType(entry.type, 'plain')
      setFocusOn({ id: SHEET_IDS.add })
      return
    }
    setAsking(entry.type)
  }

  const removeWith = (type: string, withBlocks: 'plain' | 'blocks') => {
    const refusal = requestRemoveBlockType(type, withBlocks)
    if (refusal !== null) {
      setRemoveTrouble(refusal)
      return
    }
    setRemoveTrouble(null)
    setAsking(null)
    setFocusOn({ id: SHEET_IDS.add })
  }

  const keepType = () => {
    setRemoveTrouble(null)
    setFocusOn({ id: removeIdOf(asking ?? '') })
    setAsking(null)
  }

  if (screen.at === 'list') {
    return (
      <Dialog title="Custom blocks" onClose={requestClose}>
        <CustomBlockList
          defined={defined}
          model={model}
          packs={packs}
          asking={asking}
          removeTrouble={removeTrouble}
          onAdd={() => openEditor(freshDraft())}
          onChange={(entry) => openEditor(draftOf(entry, blockShapeValue(model.blockShapes, entry.type)))}
          onRemove={askRemove}
          onKeep={keepType}
          onRemoveWith={removeWith}
        />
        <BlockLibrarySection />
      </Dialog>
    )
  }

  if (screen.at === 'leave') {
    return (
      <Dialog title="Custom blocks" onClose={requestClose}>
        <LeaveQuestion
          onKeep={keepEditing}
          onDiscard={() => (screen.to === 'close' ? close() : backToList(screen.opened))}
        />
      </Dialog>
    )
  }

  // A saved type may be a kind of something that is not one of the ten. That kind stays on the list, so saving keeps it.
  const foreign = !EXTENDABLE_KINDS.some((one) => one.type === screen.opened.extends) ? screen.opened.extends : null
  const kind = foreign === null ? undefined : paletteEntry(packs, foreign)
  const kinds: readonly KindChoice[] = foreign === null ? EXTENDABLE_KINDS : [...EXTENDABLE_KINDS, { type: foreign, label: kind?.label ?? foreign, category: kind?.category ?? '' }]
  const result = screen.tried ? entryOf(screen.draft, context) : null
  return (
    <Dialog title="Custom blocks" onClose={requestClose}>
      <CustomBlockEditor
        heading={screen.draft.type === '' ? 'Add a block type' : `Change ${screen.opened.label}`}
        draft={screen.draft}
        problems={result !== null && !result.ok ? result.problems : NO_PROBLEMS}
        held={heldValuesOf(model, packs, defined.find((one) => one.type === screen.draft.type))}
        kinds={kinds}
        kindIcon={iconOf(packs, screen.draft.extends)}
        kindShape={shapeOf(model, screen.draft.extends)}
        trouble={trouble}
        onChange={(draft) => setScreen({ ...screen, draft })}
        onSave={() => save(screen)}
        onCancel={() => leaveEditor(screen)}
      />
    </Dialog>
  )
}

/**
 * The question put to a type that was written and not saved. Keep editing is the way out that loses nothing, so
 * it takes the focus and is what Escape chooses; the sheet stays open until one of the two is chosen.
 */
function LeaveQuestion({ onKeep, onDiscard }: { onKeep: () => void; onDiscard: () => void }) {
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    onKeep()
  }
  return (
    <div className="custom-block-leave" role="alert" onKeyDown={onKeyDown}>
      <p className="dialog__text">This block type has changes that are not saved.</p>
      <div className="custom-block-leave__actions">
        <button type="button" id={SHEET_IDS.keepEditing} className="button button--primary" onClick={onKeep}>
          Keep editing
        </button>
        <button type="button" id={SHEET_IDS.discard} className="button" onClick={onDiscard}>
          Discard changes
        </button>
      </div>
    </div>
  )
}
