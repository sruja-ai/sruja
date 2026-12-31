import type { HostedDraft } from '../io/hostedDraft.ts'
import { proposalOf } from '../io/portalAssistant.ts'
import { shareServiceAddress, sharingOn } from '../io/shareRequest.ts'
import { withDeadline } from '../io/requestDeadline.ts'

type Message = { message: string; previous?: HostedDraft; proof: string }

async function request(signal: AbortSignal, input?: Message) {
  const service = shareServiceAddress()
  if (!sharingOn(service)) throw new Error('unavailable')
  return withDeadline(input ? 50000 : 10000, [signal], async stop => {
    const response = await fetch(service + '/assistant/draw', {
      signal: stop, credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
      ...(input && {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: input.message, previous: input.previous, approved: true, proof: input.proof }),
      }),
    })
    if (response.status === 422) throw new Error('drawing_only')
    if (response.status === 400) throw new Error('unsupported')
    if (!response.ok) throw new Error(response.status === 429 ? 'quota' : 'unavailable')
    return response.json()
  })
}

export async function drawingSite(signal: AbortSignal): Promise<string> {
  const data = await request(signal)
  if (data?.mode !== 'temporary' || data?.enabled !== true ||
    typeof data.turnstile !== 'string' || !data.turnstile) throw new Error('unavailable')
  return data.turnstile
}

// Leave earlier turns, suggested checks and all saved diagrams out of the request.
export function drawingContext(draft?: HostedDraft) {
  if (!draft) return
  const { title, proposal, blocks, connections, questions } = draft
  return { title, proposal, blocks, connections, questions }
}

export async function draw(input: Message, signal: AbortSignal): Promise<HostedDraft> {
  if (!input.proof || !input.message.trim() || input.message.length > 2000) throw new Error('invalid')
  const previous = drawingContext(input.previous)
  if (previous && JSON.stringify(previous).length > 16000) throw new Error('invalid')
  const data = await request(signal, { ...input, previous })
  const draft = typeof data?.answer === 'string' && proposalOf(data.answer)
  if (!draft || draft.blocks.length > 16 || JSON.stringify(drawingContext(draft)).length > 16000) throw new Error('invalid')
  return draft
}
