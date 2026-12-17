import { useUi } from './ui.ts'
import * as layers from '../model/layers.ts'
import type { LayerPatch } from '../model/layers.ts'
import type { Layer } from '../model/types.ts'
import type { DiagramCore } from './store.ts'

/*
 * The layers: the bands the diagram is read through, their order, and which block sits in which.
 * Taking a layer away also forgets the highlight in the interface store, which is the layer's own
 * state there.
 */

export type LayersSlice = {
  /** Adds a layer at the end of the order, and adds nothing to the file while there are none. */
  addLayer: () => void
  /** Adds the layers given that the diagram does not have yet, after its own. For the ones a pack offers. */
  addLayers: (offered: readonly Layer[]) => void
  updateLayer: (id: string, patch: LayerPatch) => void
  /** Takes a layer away. The blocks that were in it are in no layer after that. */
  removeLayer: (id: string) => void
  /** Moves a layer one place along the order. */
  moveLayer: (id: string, direction: -1 | 1) => void
  /** Puts a block in a layer, or in none. */
  setLayer: (nodeId: string, layerId: string | null) => void
}

export function createLayersSlice(core: DiagramCore): LayersSlice {
  return {
    addLayer: () => core.change((model) => layers.addLayer(model)),
    addLayers: (offered) => core.change((model) => layers.addLayers(model, offered)),
    updateLayer: (id, patch) => core.change((model) => layers.updateLayer(model, id, patch)),
    removeLayer: (id) => {
      core.change((model) => layers.removeLayer(model, id))
      // Nothing can be highlighted if it is no longer there.
      if (useUi.getState().layerFocus === id) useUi.getState().setLayerFocus(null)
    },
    moveLayer: (id, direction) => core.change((model) => layers.moveLayer(model, id, direction)),
    setLayer: (nodeId, layerId) => core.change((model) => layers.setLayer(model, nodeId, layerId)),
  }
}
