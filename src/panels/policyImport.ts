import { MAX_RESOURCE_FILE_BYTES } from '../io/fileSize.ts'
import { parsePolicy } from '../io/policy.ts'
import { stableText } from '../model/stableText.ts'
import { controlProblems } from '../rules/policyControl.ts'
import { policyAsideKey } from './policyStanding.ts'
import { standardPolicies } from '../packs/policies/index.ts'
import { useUi } from '../state/ui.ts'

export const standard = standardPolicies()

type ImportResult = { ok: boolean; said: string }
type ResponseRead = { ok: true; text: string } | { ok: false; reason: 'large' | 'read' }

const TOO_LARGE = 'is larger than 5 MiB. Open a smaller file.'

/** Reads a response body while enforcing MAX_RESOURCE_FILE_BYTES before decoding or buffering the rest. */
async function readBoundedResponse(response: Response, signal: AbortSignal): Promise<ResponseRead | null> {
  const lengthHeader = response.headers.get('content-length')
  const declaredLength = lengthHeader === null ? NaN : Number(lengthHeader)
  if (Number.isFinite(declaredLength) && declaredLength > MAX_RESOURCE_FILE_BYTES) {
    // A stream that already errored rejects cancel; the size refusal still applies.
    await response.body?.cancel().catch(() => undefined)
    return signal.aborted ? null : { ok: false, reason: 'large' }
  }
  const reader = response.body?.getReader()
  if (!reader) return { ok: true, text: '' }
  const onAbort = () => {
    void reader.cancel().catch(() => undefined)
  }
  signal.addEventListener('abort', onAbort, { once: true })
  try {
    const decoder = new TextDecoder()
    let bytes = 0
    let text = ''
    while (true) {
      if (signal.aborted) {
        await reader.cancel().catch(() => undefined)
        return null
      }
      const chunk = await reader.read()
      if (signal.aborted) return null
      if (chunk.done) break
      bytes += chunk.value.byteLength
      if (bytes > MAX_RESOURCE_FILE_BYTES) {
        await reader.cancel().catch(() => undefined)
        return signal.aborted ? null : { ok: false, reason: 'large' }
      }
      text += decoder.decode(chunk.value, { stream: true })
    }
    return { ok: true, text: text + decoder.decode() }
  } catch {
    return signal.aborted ? null : { ok: false, reason: 'read' }
  } finally {
    signal.removeEventListener('abort', onAbort)
    reader.releaseLock()
  }
}

/**
 * Reads a policy and admits it against the session state at the time the read completes. `signal` ends when the
 * dialog that asked is dismissed: the read is stopped, and one that settles anyway returns null and changes nothing.
 */
export async function importPolicy(input: File | string, signal: AbortSignal): Promise<ImportResult | null> {
  const isUrl = typeof input === 'string'
  const source = isUrl ? `URL: ${input}` : `File: ${input.name}`
  let text: string
  if (isUrl) {
    let response: Response
    try {
      response = await fetch(input, { signal })
    } catch {
      if (signal.aborted) return null
      return { ok: false, said: `${source} could not be fetched. Check the address and your connection, then try again.` }
    }
    // Checked before the outcome is read: a response that arrived as the dialog closed is not one to report.
    if (signal.aborted) return null
    if (!response.ok) {
      return { ok: false, said: `${source} returned HTTP ${response.status}. Try again later or use another address.` }
    }
    const read = await readBoundedResponse(response, signal)
    if (read === null) return null
    if (!read.ok) {
      return {
        ok: false,
        said: read.reason === 'large'
          ? `${source} ${TOO_LARGE}`
          : `${source} — The response could not be read. Try fetching it again.`,
      }
    }
    text = read.text
  } else {
    if (input.size > MAX_RESOURCE_FILE_BYTES) {
      return { ok: false, said: `${source} ${TOO_LARGE}` }
    }
    try {
      text = await input.text()
    } catch {
      if (signal.aborted) return null
      return { ok: false, said: `${source} could not be read. Select the file again or choose another copy.` }
    }
  }
  if (signal.aborted) return null

  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    const retry = isUrl
      ? 'Check that the address serves valid JSON, then try again.'
      : 'Fix the JSON and select the file again.'
    return { ok: false, said: `${source} contains malformed JSON. ${retry}` }
  }
  try {
    return admitPolicy(data, source)
  } catch {
    return { ok: false, said: `${source} could not be checked. Review the policy structure and try again.` }
  }
}

export function admitPolicy(data: unknown, source: string): ImportResult {
  const result = parsePolicy(data)
  // Where each check comes from is held to the file's rules here, and not when a diagram is read.
  const wrongControl = controlProblems(data)
  if (!result.ok) return { ok: false, said: `${source} — ${[result.errors.slice(0, 4).join(' '), ...wrongControl].join('\n')}` }
  if (wrongControl.length > 0) return { ok: false, said: `${source} — ${wrongControl.join('\n')}` }

  const { policy } = result
  const bundled = standard.offered.find((entry) => entry.policy.id === policy.id)
  if (bundled) {
    return { ok: false, said: `${source} uses ID "${policy.id}", reserved for the built-in policy "${bundled.policy.name}" (v${bundled.policy.version}). Choose the built-in policy above or import a copy with a new ID.` }
  }

  const content = stableText(policy)
  const { importedPolicies, checkedPolicies, policyAside } = useUi.getState()
  const existing = importedPolicies.find((entry) => entry.policy.id === policy.id)
  if (existing?.content === content) {
    if (!checkedPolicies.includes(policy.id)) useUi.getState().choosePolicy(policy.id, true)
    return { ok: true, said: `${source} — "${policy.name}" v${policy.version} is already imported.` }
  }

  // A reason for setting aside an old question should never hide a changed one.
  const aside = { ...policyAside }
  if (existing) {
    const incoming = new Map(policy.rules.map((rule) => [rule.id, rule]))
    for (const rule of existing.policy.rules) {
      if (stableText(incoming.get(rule.id)) !== stableText(rule)) delete aside[policyAsideKey(policy.id, rule.id)]
    }
  }
  const replacement = { policy, source, content }
  useUi.setState({
    importedPolicies: existing ? importedPolicies.map((entry) => entry === existing ? replacement : entry) : [...importedPolicies, replacement],
    checkedPolicies: [...new Set([...checkedPolicies, policy.id])],
    policyAside: aside,
  })
  const update = existing ? ` Replaced "${existing.policy.name}" v${existing.policy.version} in this session.` : ''
  return { ok: true, said: `${source} — ${policy.rules.length} ${policy.rules.length === 1 ? 'check' : 'checks'} read.${update}` }
}
