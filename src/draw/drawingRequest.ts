import type { HostedDraft } from '../io/hostedDraft.ts'
import { proposalOf } from '../io/portalAssistant.ts'
import { shareServiceAddress, sharingOn } from '../io/shareRequest.ts'
import { firebaseAuth, ownerOf, type SignedIn } from '../io/firebaseAuth.ts'
import { checkActive, withDeadline } from '../io/requestDeadline.ts'

type Message = { message: string; previous?: HostedDraft; proof?: string }

async function request(signal: AbortSignal, user: SignedIn | null, input?: Message) {
  const service = shareServiceAddress()
  if (!sharingOn(service)) throw new Error('unavailable')
  return withDeadline(input ? 50000 : 10000, [signal], async stop => {
    const auth = firebaseAuth()
    const check = () => {
      checkActive(stop)
      if (service !== shareServiceAddress() || ownerOf(auth.current()) !== ownerOf(user)) throw new Error('changed')
    }
    check()
    const token = user && await auth.idToken()
    check()
    if (user && !token) throw new Error('session')
    const response = await fetch(service + '/assistant/draw', {
      signal: stop, credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
      headers: { ...(token && { Authorization: 'Bearer ' + token }), ...(input && { 'Content-Type': 'application/json' }) },
      ...(input && {
        method: 'POST',
        body: JSON.stringify({ message: input.message, previous: input.previous, approved: true, proof: user ? undefined : input.proof }),
      }),
    })
    if (response.status === 401) throw new Error('session')
    if (response.status === 422) throw new Error('drawing_only')
    if (response.status === 400) throw new Error('unsupported')
    if (!response.ok) throw new Error(response.status === 429 ? 'quota' : 'unavailable')
    const result = await response.json()
    check()
    return result
  })
}

export type DrawingAccess = { turnstile: string } | { limit: number }

export async function drawingSite(signal: AbortSignal, user: SignedIn | null = null): Promise<DrawingAccess> {
  const data = await request(signal, user)
  if (data?.enabled === true) {
    if (user && data.mode === 'signed-in' && Number.isSafeInteger(data.limit) && data.limit > 0) return { limit: data.limit }
    if (!user && data.mode === 'temporary' && typeof data.turnstile === 'string' && data.turnstile) return { turnstile: data.turnstile }
  }
  throw new Error('unavailable')
}

// Leave earlier turns, suggested checks and all saved diagrams out of the request.
export function drawingContext(draft?: HostedDraft) {
  if (!draft) return
  const { title, proposal, blocks, connections, questions } = draft
  return { title, proposal, blocks, connections, questions }
}

export async function draw(input: Message, signal: AbortSignal, user: SignedIn | null = null): Promise<HostedDraft> {
  if ((!user && !input.proof) || !input.message.trim() || input.message.length > 2000) throw new Error('invalid')
  const previous = drawingContext(input.previous)
  if (previous && JSON.stringify(previous).length > 16000) throw new Error('invalid')
  const data = await request(signal, user, { ...input, previous })
  const draft = typeof data?.answer === 'string' && proposalOf(data.answer)
  if (!draft || draft.blocks.length > 16 || JSON.stringify(drawingContext(draft)).length > 16000) throw new Error('invalid')
  return draft
}
