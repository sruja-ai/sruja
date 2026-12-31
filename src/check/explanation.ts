import { checkPathText } from '../io/assistantPrompt.ts'
import { withDeadline } from '../io/requestDeadline.ts'
import { shareServiceAddress, sharingOn } from '../io/shareRequest.ts'

type ApprovedPath = { types: string[]; labels: string[]; proof: string }

async function request(signal: AbortSignal, path?: ApprovedPath) {
  const service = shareServiceAddress()
  if (!sharingOn(service)) throw new Error('unavailable')
  return withDeadline(path ? 50000 : 10000, [signal], async stop => {
    const response = await fetch(service + '/assistant/check', {
      signal: stop, credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
      ...(path && {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ types: path.types, labels: path.labels, approved: true, proof: path.proof }),
      }),
    })
    if (!response.ok) throw new Error(response.status === 429 ? 'quota' : 'unavailable')
    return response.json()
  })
}

export async function checkSite(signal: AbortSignal): Promise<string> {
  const data = await request(signal)
  if (data?.mode !== 'temporary' || data.providers?.[0]?.id !== 'openai' ||
    typeof data.turnstile !== 'string' || !data.turnstile) throw new Error('unavailable')
  return data.turnstile
}

export async function explainPath(path: ApprovedPath, signal: AbortSignal): Promise<string> {
  if (!path.proof || !checkPathText(path.types, path.labels)) throw new Error('invalid')
  const data = await request(signal, path)
  if (typeof data?.answer !== 'string' || !data.answer.trim() || data.answer.length > 32000) throw new Error('unavailable')
  return data.answer.trim()
}
