import { ArrowDown, ArrowUp, Columns3, Eye, Layers, Plus, Rows3, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { layersOf, ORIENTATION_LABEL } from '../model/layers.ts'
import { offeredLayers } from '../packs/resolve.ts'
import type { Layer } from '../model/types.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { IconButton } from './IconButton.tsx'
import { Switch } from './fields.tsx'

/** The Layers tab: the bands behind the diagram, their names, order and direction, and which one is highlighted. */
export function LayersPanel() {
  const model = useDiagram((state) => state.model)
  const layers = useMemo(() => layersOf(model), [model])
  const shown = useUi((state) => state.layersShown)
  const focus = useUi((state) => state.layerFocus)
  const packs = useDiagram((state) => state.packs)
  // What the active packs offer that the diagram does not have yet, one group for each pack.
  const offered = useMemo(() => {
    const have = new Set(layers.map((layer) => layer.id))
    const byPack = new Map<string, { name: string; layers: Layer[] }>()
    for (const { packId, ...layer } of offeredLayers(packs)) {
      if (have.has(layer.id)) continue
      const entry = byPack.get(packId) ?? { name: packs.find((pack) => pack.id === packId)?.name ?? packId, layers: [] }
      entry.layers.push(layer)
      byPack.set(packId, entry)
    }
    return [...byPack.values()]
  }, [layers, packs])

  const add = () => {
    useDiagram.getState().addLayer()
    // A new layer is seen at once: the bands are shown if they were hidden.
    useUi.getState().setLayersShown(true)
  }
  const addOffered = (fresh: readonly Layer[]) => {
    useDiagram.getState().addLayers(fresh)
    useUi.getState().setLayersShown(true)
  }

  return (
    <div className="layers">
      <label className="field field--switch">
        <span className="field__text">
          <span className="field__label">Show bands</span>
          <span className="field__hint">Each layer is a band behind its blocks. Drag a block onto a band to put it in that layer.</span>
        </span>
        <Switch checked={shown} onChange={setShown} label="Show layer bands" />
      </label>

      {layers.length === 0 ? (
        <div className="empty-state">
          <h2 className="empty-state__title">No layers yet</h2>
          <p className="empty-state__text">A layer is a stage or a concern, such as ingestion, storage or processing. It is drawn as a band behind the diagram, and it can cross groups.</p>
          <button type="button" className="button" onClick={add}>
            <Plus size={14} aria-hidden="true" />
            Add a layer
          </button>
          <OfferedLayers offered={offered} onAdd={addOffered} />
        </div>
      ) : (
        <>
          <ul className="layers__list">
            {layers.map((layer, index) => (
              <LayerRow
                key={layer.id}
                layer={layer}
                blocks={model.nodes.filter((node) => node.layer === layer.id).length}
                first={index === 0}
                last={index === layers.length - 1}
                highlighted={focus === layer.id}
              />
            ))}
          </ul>
          <button type="button" className="button layers__add" onClick={add}>
            <Plus size={14} aria-hidden="true" />
            Add a layer
          </button>
          <OfferedLayers offered={offered} onAdd={addOffered} />
        </>
      )}
    </div>
  )
}

/** The layers the active packs offer, ready-made: one button for each pack. */
function OfferedLayers({ offered, onAdd }: { offered: readonly { name: string; layers: readonly Layer[] }[]; onAdd: (layers: readonly Layer[]) => void }) {
  return offered.map(({ name, layers }) => (
    <button key={name} type="button" className="button layers__add" onClick={() => onAdd(layers)}>
      <Layers size={14} aria-hidden="true" />
      Add {layers.length} {layers.length === 1 ? 'layer' : 'layers'} from {name}
    </button>
  ))
}

function setShown(on: boolean): void {
  useUi.getState().setLayersShown(on)
}

/** One layer: its name, then how many blocks are in it and what can be done with it. */
function LayerRow({ layer, blocks, first, last, highlighted }: { layer: Layer; blocks: number; first: boolean; last: boolean; highlighted: boolean }) {
  // The name is typed here and saved when the typing is done, so one renaming is one undo step.
  const [draft, setDraft] = useState(layer.name)
  const [followed, setFollowed] = useState(layer.name)
  // The name changed from elsewhere, such as an undo: the draft follows it.
  if (followed !== layer.name) {
    setFollowed(layer.name)
    setDraft(layer.name)
  }
  const { updateLayer, moveLayer, removeLayer } = useDiagram.getState()

  const save = () => {
    const next = draft.trim()
    if (next !== '' && next !== layer.name) updateLayer(layer.id, { name: next })
    else setDraft(layer.name)
  }
  const across = layer.orientation === 'row'

  return (
    <li className={highlighted ? 'layers__row is-highlighted' : 'layers__row'}>
      <div className="layers__line">
        <input
          id={`layer-name-${layer.id}`}
          className="text-input layers__name"
          value={draft}
          aria-label={`Name of ${layer.name}`}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={save}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur()
            if (event.key === 'Escape') setDraft(layer.name)
          }}
        />
        <IconButton
          label={highlighted ? 'Stop highlighting this layer' : 'Highlight this layer: everything else is dimmed'}
          pressed={highlighted}
          onClick={() => useUi.getState().setLayerFocus(highlighted ? null : layer.id)}
        >
          <Eye size={16} />
        </IconButton>
      </div>
      <div className="layers__line layers__line--details">
        <span className="layers__detail">
          {blocks} {blocks === 1 ? 'block' : 'blocks'} · {ORIENTATION_LABEL[layer.orientation]}
        </span>
        <span className="layers__tools">
          <IconButton
            label={across ? 'The band runs across the canvas. Click to make it run down.' : 'The band runs down the canvas. Click to make it run across.'}
            onClick={() => updateLayer(layer.id, { orientation: across ? 'column' : 'row' })}
          >
            {across ? <Rows3 size={16} /> : <Columns3 size={16} />}
          </IconButton>
          <IconButton label="Move the layer earlier" disabled={first} onClick={() => moveLayer(layer.id, -1)}>
            <ArrowUp size={16} />
          </IconButton>
          <IconButton label="Move the layer later" disabled={last} onClick={() => moveLayer(layer.id, 1)}>
            <ArrowDown size={16} />
          </IconButton>
          <IconButton label="Delete this layer. The blocks in it stay, in no layer." onClick={() => removeLayer(layer.id)}>
            <Trash2 size={16} />
          </IconButton>
        </span>
      </div>
    </li>
  )
}
