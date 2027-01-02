import { createRequire } from 'node:module'
import { previewPicture } from './slackDrawing.ts'
import { Resvg } from '@resvg/resvg-js'

const font = createRequire(import.meta.url).resolve('dejavu-fonts-ttf/ttf/DejaVuSans.ttf')

export function previewPng(json: string) {
  const picture = previewPicture(json)
  if (!picture) return
  const value = Math.min(3, 1440 / picture.width, 1080 / picture.height)
  return new Resvg(picture.svg, { fitTo: { mode: 'zoom', value }, font: { loadSystemFonts: false, fontFiles: [font] } }).render().asPng()
}

// Keep pixel buffers bounded across concurrent Cloud Run requests. A busy
// instance can still deliver a link immediately, without queuing private data.
let active = 0
export async function uploadPreview(json: string, upload: (png: Uint8Array) => Promise<string | undefined>) {
  if (active >= 2) return
  active++
  try {
    const png = previewPng(json)
    if (png) return await upload(png)
  } finally {
    active--
  }
}
