import { firebaseAuth, ownerOf, type SignedIn } from './firebaseAuth.ts'
import { shareServiceAddress, sharingOn } from './shareRequest.ts'
import { checkActive, withDeadline } from './requestDeadline.ts'
import { validDraft, type HostedDraft } from './hostedDraft.ts'
import type { AssistantIntent } from './assistantPrompt.ts'

export type Provider = 'anthropic' | 'openai'
export type AssistantOptions = {
  providers: { id: Provider; model: string }[]
  mode: 'temporary' | 'workspace'
  turnstile?: string
}
export type AssistantInput = {
  provider: Provider
  intent: AssistantIntent
  context: string
  question: string
  proof?: string
}

export function proposalOf(answer: string): HostedDraft | null {
  if (answer.length > 32000) return null
  try {
    const draft: unknown = JSON.parse(answer.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1'))
    if (!validDraft(draft) || draft.blocks.some(block => block.docsUrl || block.schemaUrl || block.source)
      || draft.connections.some(edge => edge.source)) return null
    return draft
  } catch { return null }
}

async function request(user: SignedIn | null, stop: AbortSignal, body?: AssistantInput, current?: () => boolean) {
  const service = shareServiceAddress()
  if (!sharingOn(service)) throw new Error('service')
  return withDeadline(body ? 50000 : 10000, [stop], async signal => {
    const auth = firebaseAuth()
    const token = user && await auth.idToken()
    const check = () => {
      checkActive(signal)
      if ((user && !token) || ownerOf(auth.current()) !== ownerOf(user) || service !== shareServiceAddress() || current?.() === false) throw new Error('changed')
    }
    check()
    const response = await fetch(service + '/assistant', {
      signal, credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', redirect: 'error',
      headers: { ...(token && { Authorization: 'Bearer ' + token }), ...(body && { 'Content-Type': 'application/json' }) },
      ...(body && { method: 'POST', body: JSON.stringify(body) }),
    })
    if (!response.ok) throw new Error(response.status === 429 ? 'quota' : response.status === 403 ? 'denied' : 'service')
    const value = await response.json()
    check()
    return value
  })
}

export async function assistantOptions(user: SignedIn | null, stop: AbortSignal): Promise<AssistantOptions> {
  const result = await request(user, stop)
  if (!result || !Array.isArray(result.providers) || !result.providers.every((p: Record<string, unknown>) =>
    (p?.id === 'anthropic' || p?.id === 'openai') && typeof p.model === 'string' && p.model.length > 0)
    || (result.providers.length && (user ? result.mode !== 'workspace' || !user.hd
      : result.mode !== 'temporary' || typeof result.turnstile !== 'string' || !result.turnstile))) throw new Error('service')
  return result
}

export async function hostedAsk(user: SignedIn | null, input: AssistantInput, stop: AbortSignal, current: () => boolean): Promise<string> {
  if (!input.question.trim() || input.context.length > 16000 || input.question.length > 2000 || (!user && !input.proof)) throw new Error('invalid')
  const { answer } = await request(user, stop, input, current)
  if (typeof answer !== 'string' || !answer.trim() || answer.length > 32000) throw new Error('response')
  return answer.trim()
}
