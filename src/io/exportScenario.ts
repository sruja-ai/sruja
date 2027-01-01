import type { Flow, Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import { coloursOf } from './exportFile.ts'
import { downloadBlob, fileStem } from './importExport.ts'
import type { ScenarioLook } from './scenarioSvg.ts'

/** Offers a scenario as one animated SVG file that plays by itself. Kept out of `exportFile.ts`, which the
 * rest of the export loads: only the lazy scenario controls ask for the saver, so only they carry it. */
export async function exportScenarioSvg(
  model: Model,
  homeId: string,
  packs: readonly PackManifest[],
  flow: Flow,
  options: { look: ScenarioLook; scale: number; legend?: boolean },
  name?: string,
): Promise<void> {
  // Only the export sheet needs this emitter, and the timing of the file beside it. Keep both out of ordinary export preloading.
  const { scenarioSvgOf, PLAYER_HOLD_FLOOR_MS, EXPORT_MAX_MS } = await import('./scenarioSvg.ts')
  // The auto look is drawn in the light colours with the dark ones beside it, so a dark-mode viewer reads the file too.
  const colours = coloursOf(options.look === 'dark' ? 'dark' : 'light')
  const dark = options.look === 'auto' ? coloursOf('dark') : null
  const svg = scenarioSvgOf(model, homeId, packs, flow, { ...options, floorMs: PLAYER_HOLD_FLOOR_MS, maxMs: EXPORT_MAX_MS }, colours, dark)
  downloadBlob(new Blob([svg], { type: 'image/svg+xml' }), `${fileStem(name)}-${fileStem(flow.name)}.svg`)
}
