import type { HostedDraft } from '../io/hostedDraft.ts'
import { kindOfWord } from '../model/fromOutline.ts'

// Arrows express direction only. A local sketch never infers a runtime call or outage.
export function localFlow(message: string, previous?: HostedDraft): HostedDraft | null {
  const names = message.split(/->|→/).map(name => name.trim())
  if (names.length < 2 || names.length > 16 || names.some(name => !name || name.length > 80 || /[\r\n]/.test(name))) return null
  const blocks = [...(previous?.blocks ?? [])]
  const connections = [...(previous?.connections ?? [])]
  const path = names.map(name => {
    const known = blocks.find(block => block.name.toLowerCase() === name.toLowerCase())
    if (known) return known
    const block = { id: 'step' + blocks.length, name, type: kindOfWord(name) }
    blocks.push(block)
    return block
  })
  if (blocks.length > 16) return null
  for (let i = 1; i < path.length; i++) {
    const from = path[i - 1]!.id
    const to = path[i]!.id
    if (from === to) return null
    if (!connections.some(edge => edge.from === from && edge.to === to)) connections.push({ from, to, interaction: 'unspecified' })
  }
  if (connections.length === previous?.connections.length || connections.length > 80) return null
  const last = path.at(-1)!
  const before = path.at(-2)!
  return {
    title: previous?.title ?? (names[0] + ' flow').slice(0, 80),
    proposal: 'Check the inferred block types and choose how each connection works.',
    questions: [`If ${last.name.slice(0, 48)} is slow, how should ${before.name.slice(0, 48)} respond?`],
    blocks, connections,
  }
}
