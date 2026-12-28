import { drawingText } from '../io/drawings.ts'
import { parseDrawing } from '../io/parseDrawing.ts'
import { fetchShare, linkTo, sharedLinkIn } from '../io/share.ts'
import { decryptShare } from '../io/shareCrypto.ts'
import { packRegistry } from '../packs/appRegistry.ts'

/** Resolve exactly one source. Never follow a supplied URL or sign a reader into a workspace. */
export async function playerSource(url: URL) {
  const app = new URL('./', url)
  const example = url.searchParams.get('example')
  let text: string | null
  if (example && !url.hash) {
    text = await drawingText(example)
    app.searchParams.set('example', example)
  } else {
    const link = sharedLinkIn(url.hash)
    if (example !== null || !link?.key) throw new Error('Expected a public example or an encrypted copy')
    const result = await fetchShare(link.id)
    if (!result.ok) throw new Error('Unavailable link')
    const opened = await decryptShare(result.value, link.key)
    if (!opened.ok) throw new Error('Unavailable drawing')
    text = new TextDecoder().decode(opened.plain)
    app.hash = new URL(linkTo(app.href, link)).hash
  }
  if (!text) throw new Error('Missing drawing')
  const drawing = await parseDrawing(text, packRegistry, { keepExtraBlockTypes: true })
  if (!drawing.ok) throw new Error('Invalid drawing')
  return { drawing, app }
}
