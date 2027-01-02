import type { CardDrawer } from './card/drawer.ts'
import { theDrawer } from './card/lazy.ts'

// Keep pixel buffers bounded across concurrent Cloud Run requests. A busy instance can still deliver a link
// immediately, without queuing private data.
let active = 0
export async function uploadPreview(json: string, upload: (png: Uint8Array) => Promise<string | undefined>, call: { animated?: boolean; drawer?: CardDrawer } = {}): Promise<string | undefined> {
  if (active >= 2) return
  active++
  try {
    // The picture (and the animated GIF) is drawn in the worker, never here, so the service never carries the rasteriser.
    const drawn = await (call.drawer ?? await theDrawer()).preview(json, { animated: call.animated === true })
    if (drawn) return await upload(drawn.png)
  } finally {
    active--
  }
}
