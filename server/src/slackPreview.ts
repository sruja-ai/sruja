import { createRequire } from 'node:module'
import { setImmediate } from 'node:timers/promises'
import { previewPicture, previewScene } from './slackDrawing.ts'
import { Resvg } from '@resvg/resvg-js'

const gif: import('./gifenc.ts').GifEncoderLibrary = createRequire(import.meta.url)('gifenc')
const font = createRequire(import.meta.url).resolve('dejavu-fonts-ttf/ttf/DejaVuSans.ttf')

export function previewPng(json: string) {
  const picture = previewPicture(json)
  if (!picture) return
  const value = Math.min(3, 1440 / picture.width, 1080 / picture.height)
  return new Resvg(picture.svg, { fitTo: { mode: 'zoom', value }, font: { loadSystemFonts: false, fontFiles: [font] } }).render().asPng()
}

// Yield between frames so a render never monopolizes the service during an upload.
export async function previewGif(json: string) {
  const scene = previewScene(json)
  if (!scene) return
  const encoder = gif.GIFEncoder()
  let palette: number[][] | undefined
  for (let frame = 0; frame < 24; frame++) {
    const phase = frame / 24
    const svg = scene.frame(0.36 + 0.14 * Math.sin(phase * Math.PI * 2), phase)
    const { pixels, width, height } = new Resvg(svg, {
      fitTo: { mode: 'width', value: 640 }, font: { loadSystemFonts: false, fontFiles: [font] },
    }).render()
    palette ??= gif.quantize(pixels, 128)
    encoder.writeFrame(gif.applyPalette(pixels, palette), width, height, {
      palette: frame === 0 ? palette : undefined, delay: 100, repeat: 1,
    })
    await setImmediate()
  }
  encoder.finish()
  return encoder.bytes()
}

// Keep pixel buffers bounded across concurrent Cloud Run requests. A busy
// instance can still deliver a link immediately, without queuing private data.
let active = 0
export async function uploadPreview(json: string, upload: (image: Uint8Array) => Promise<string | undefined>, animated = false) {
  if (active >= 2) return
  active++
  try {
    const image = animated ? await previewGif(json) : previewPng(json)
    if (image) return await upload(image)
  } finally {
    active--
  }
}
