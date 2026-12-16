import { Pencil, Trash } from 'lucide-react'
import { useState } from 'react'
import type { PackManifest } from '../packs/types.ts'
import type { PaletteEntry, PropField } from '../packs/types.ts'
import type { Model } from '../model/types.ts'
import { icons } from '../canvas/iconSet.ts'
import { isKindOf } from '../packs/resolve.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { typeIdOf } from './customBlocks.ts'
import { Dialog } from './Dialog.tsx'
import { IconButton } from './IconButton.tsx'
import { TextField } from './fields.tsx'

/**
 * The block types this drawing defines (spec 10), and the sheet to define them: a name, the core
 * kind of block it is, an icon, one of the colours, where it sits in the panel, and properties of
 * its own, up to eight. The rules read it as they read the kind it extends, so nothing new is needed
 * for the review to ask about it. One undo step for defining, changing or taking one away.
 */

/** The twelve colours the blocks use, in the order the panel paints them. */
const COLOURS = ['#4F6BED', '#0E9F8A', '#E08A00', '#7A5AF8', '#0E8BD6', '#2E9E5B', '#7A8B2D', '#D2557B', '#A21CAF', '#64748B', '#D4A72C', '#5F6878']

/** The kinds a custom block can be, with the categories they start in. */
const KINDS: readonly { type: string; label: string; category: string; colour: string }[] = [
  { type: 'service', label: 'Service', category: 'Compute', colour: '#4F6BED' },
  { type: 'job', label: 'Job', category: 'Compute', colour: '#A21CAF' },
  { type: 'database', label: 'Database', category: 'Data', colour: '#0E9F8A' },
  { type: 'fileStore', label: 'File store', category: 'Data', colour: '#E08A00' },
  { type: 'cache', label: 'Cache', category: 'Data', colour: '#0E9F8A' },
  { type: 'queue', label: 'Queue', category: 'Messaging', colour: '#7A5AF8' },
  { type: 'loadBalancer', label: 'Load balancer', category: 'Traffic', colour: '#0E8BD6' },
  { type: 'user', label: 'User', category: 'People', colour: '#2E9E5B' },
  { type: 'client', label: 'Client app', category: 'Clients', colour: '#7A8B2D' },
  { type: 'externalSystem', label: 'External system', category: 'External', colour: '#D2557B' },
]

/** The packs a model reads: the file's own, with one made up for the block types it defines, as the store does. */
function customPacksOf(model: Model): PackManifest[] {
  const customPack: PackManifest | null = model.blocks !== undefined && model.blocks.length > 0 ? { id: 'custom', name: 'Custom blocks', version: '1.0.0', description: '', palette: model.blocks } : null
  return customPack ? [customPack] : []
}

/** The list read when the drawing defines no types of its own. Standing still, it is the same answer at every read, where a list made at each read would be a new one each time and have the sheet drawn again without end. */
const NO_BLOCKS: readonly PaletteEntry[] = []

export function CustomBlocksSheet() {
  const open = useUi((state) => state.customBlocks)
  if (!open) return null
  return <CustomBlocksForm />
}

function CustomBlocksForm() {
  const defined = useDiagram((state) => state.model.blocks ?? NO_BLOCKS)
  const model = useDiagram((state) => state.model)
  const { defineBlockType, removeBlockType } = useDiagram.getState()
  // What is being written: nothing, or the entry of a new block, or the entry of one being changed.
  const [draft, setDraft] = useState<PaletteEntry | null>(null)
  const [asking, setAsking] = useState<string | null>(null)
  const [trouble, setTrouble] = useState<string | null>(null)

  const save = () => {
    if (!draft) return
    const warnings = defineBlockType(draft)
    if (warnings.length > 0) {
      setTrouble(warnings[0] ?? null)
      return
    }
    setTrouble(null)
    setDraft(null)
  }

  const askTakeAway = (entry: PaletteEntry) => {
    // In use: a block on the canvas of this type, or of a type defined after it that extends it. For
    // the sheet's question, a block of the type itself is the case that matters.
    const inUse = model.nodes.some((node) => node.type === entry.type || isKindOf(customPacksOf(model), node.type, entry.type))
    if (!inUse) {
      removeBlockType(entry.type, 'plain')
      return
    }
    setAsking(entry.type)
  }

  // What the form writes into when it is open with nothing to edit yet: a fresh entry, shaped by the
  // kind it starts as.
  const shown: PaletteEntry = draft ?? { type: '', label: '', colour: KINDS[0]!.colour, category: '', extends: KINDS[0]!.type }
  const setShown = (next: PaletteEntry) => setDraft(next)

  return (
    <Dialog title="Custom blocks" onClose={() => useUi.getState().setCustomBlocks(false)}>
      <div className="custom-blocks">
        {defined.length > 0 && (
          <ul className="custom-blocks__list">
            {defined.map((entry) => (
              <li key={entry.type} className="custom-blocks__row">
                <span className="custom-blocks__swatch" style={{ background: entry.colour }} aria-hidden="true" />
                <span className="custom-blocks__name">{entry.label}</span>
                <span className="custom-blocks__kind">a kind of {entry.extends}</span>
                <span className="custom-blocks__actions">
                  <IconButton label={`Change ${entry.label}`} onClick={() => setDraft(entry)}>
                    <Pencil size={14} />
                  </IconButton>
                  <IconButton label={`Take ${entry.label} away`} onClick={() => askTakeAway(entry)}>
                    <Trash size={14} />
                  </IconButton>
                </span>
                {asking === entry.type && (
                  <span className="custom-blocks__ask" role="status">
                    {model.nodes.filter((node) => node.type === entry.type).length} blocks on the canvas are of this kind.
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => {
                        removeBlockType(entry.type, 'blocks')
                        setAsking(null)
                      }}
                    >
                      Take them away with it
                    </button>
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => {
                        removeBlockType(entry.type, 'plain')
                        setAsking(null)
                      }}
                    >
                      Leave them as plain blocks
                    </button>
                    <button type="button" className="link-button" onClick={() => setAsking(null)}>
                      Keep the type
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        {/* Nothing defined yet: the form is what the sheet is for. */}
        {draft === null && defined.length > 0 && (
          <button type="button" className="button" onClick={() => setDraft({ type: '', label: '', colour: COLOURS[0]!, category: '', extends: 'service' })}>
            New block
          </button>
        )}
        {(draft !== null || defined.length === 0) && (
          <div className="custom-blocks__form">
            <TextField label="Name" value={shown.label} placeholder="What it is called, up to 40 characters" onChange={(label) => setShown({ ...shown, label, type: typeIdOf(label) })} />
            <label className="field">
              <span className="field__label">Is a kind of</span>
              <select name="kind" className="text-input" value={shown.extends} onChange={(event) => {
                const kind = KINDS.find((one) => one.type === event.target.value)!
                setShown({ ...shown, extends: kind.type, category: shown.category === '' ? kind.category : shown.category, colour: shown.colour === '' ? kind.colour : shown.colour })
              }}>
                {KINDS.map((kind) => (
                  <option key={kind.type} value={kind.type}>
                    {kind.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field__label">Icon</span>
              <select name="icon" className="text-input" value={shown.icon ?? ''} onChange={(event) => setShown({ ...shown, icon: event.target.value === '' ? undefined : event.target.value })}>
                <option value="">The icon of the kind it extends</option>
                {Object.keys(icons).map((key) => (
                  <option key={key} value={key}>
                    {key}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field__label">Colour</span>
              <select name="colour" className="text-input" value={shown.colour} onChange={(event) => setShown({ ...shown, colour: event.target.value })}>
                {COLOURS.map((colour) => (
                  <option key={colour} value={colour}>
                    {colour}
                  </option>
                ))}
              </select>
            </label>
            <TextField label="Category" value={shown.category} placeholder="Where it sits in the blocks panel" onChange={(category) => setShown({ ...shown, category })} />
            <p className="dialog__text">Properties of its own, up to eight, are named here and carried in the file:</p>
            {(shown.props ?? []).map((prop, at) => (
              <div key={at} className="custom-blocks__prop">
                <TextField label={`Property ${at + 1}`} value={prop.label} onChange={(label) => setShown({ ...shown, props: (shown.props ?? []).map((one, at2) => (at2 === at ? { ...one, label, key: typeIdOf(label) } : one)) })} />
                <button type="button" className="link-button" onClick={() => setShown({ ...shown, props: (shown.props ?? []).filter((_, at2) => at2 !== at) })}>
                  Take it away
                </button>
              </div>
            ))}
            {(shown.props ?? []).length < 8 && (
              <button
                type="button"
                className="link-button"
                onClick={() => setShown({ ...shown, props: [...(shown.props ?? []), { key: '', label: '', type: 'boolean' } as PropField] })}
              >
                Add a property
              </button>
            )}
            {trouble && (
              <p className="form__notice is-warning" role="status">
                {trouble}
              </p>
            )}
            <div className="custom-blocks__save">
              <button type="button" className="button" disabled={shown.label.trim() === ''} onClick={save}>
                {defined.some((one) => one.type === shown.type) ? 'Keep these words' : 'Define the block'}
              </button>
              <button type="button" className="link-button" onClick={() => setDraft(null)}>
                Leave it
              </button>
            </div>
          </div>
        )}
      </div>
    </Dialog>
  )
}

