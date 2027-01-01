import { useDiagram } from '../state/store.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { bindOriginTo, originMadeAtOf, originOf, originTrustedHere } from '../state/teamLinks.ts'
import { sharedModel } from '../model/sharedModel.ts'
import { coloursOf, pngFrom } from './exportFile.ts'
import { svgOf } from './exports.ts'
import { firebaseAuth } from './firebaseAuth.ts'
import { fetchTeamShare, isLinkMadeAt } from './share.ts'

async function sourceOf(id: string) {
  const origin = originOf(id)
  if (!origin) return undefined
  const { share } = origin
  const known = originMadeAtOf(id)
  if (known) return { share, madeAt: known }
  if (originTrustedHere(id)) {
    const token = await firebaseAuth().idToken()
    const result = token && await fetchTeamShare(share, token, true)
    const madeAt = result && result.ok && result.value.linkMadeAt
    if (madeAt && isLinkMadeAt(madeAt) && originOf(id)?.share === share) {
      bindOriginTo(id, madeAt)
      return { share, madeAt }
    }
  }
  throw new Error('Reopen the original Workspace link to verify ownership.')
}

// Send pixels only. Never serialize the editor model, linked bundle or SVG metadata.
export async function snapshot() {
  const { id: diagramId, name: title } = useDiagrams.getState()
  if (!diagramId) throw new Error('Open a saved drawing first.')
  const { model, packs } = useDiagram.getState()
  const { comments: _comments, ...drawing } = sharedModel(model, false)
  const svg = svgOf(drawing, packs, { look: 'light', scale: 1 }, coloursOf('light'))
  const source = await sourceOf(diagramId)
  for (const scale of [1, 0.75, 0.5, 0.25]) {
    const blob = await pngFrom(svg, scale, 15_900_000)
    if (blob.size > 380000) continue
    const image = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(blob)
    })
    return { diagramId, image, title, source }
  }
  throw new Error('This drawing is too large to share as a restricted picture.')
}
