import { parsePolicy } from '../io/policy.ts'
import { isRecord } from '../model/guards.ts'
import { standardPolicies } from '../packs/policies/index.ts'
import { useUi } from '../state/ui.ts'

export const standard = standardPolicies()

type ImportResult = { ok: boolean; said: string }

/** Reads a policy and admits it against the session state at the time the read completes. */
export async function importPolicy(input: File | string): Promise<ImportResult> {
  const isUrl = typeof input === 'string'
  const source = isUrl ? `URL: ${input}` : `File: ${input.name}`
  let readable: File | Response
  if (isUrl) {
    let response: Response
    try {
      response = await fetch(input)
    } catch {
      return { ok: false, said: `${source} could not be fetched. Check the address and your connection, then try again.` }
    }
    if (!response.ok) {
      return { ok: false, said: `${source} returned HTTP ${response.status}. Try again later or use another address.` }
    }
    readable = response
  } else {
    readable = input
  }

  let text: string
  try {
    text = await readable.text()
  } catch {
    const message = isUrl
      ? '— The response could not be read. Try fetching it again.'
      : 'could not be read. Select the file again or choose another copy.'
    return { ok: false, said: `${source} ${message}` }
  }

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

function admitPolicy(data: unknown, source: string): ImportResult {
  const result = parsePolicy(data)
  if (!result.ok) return { ok: false, said: `${source} — ${result.errors.slice(0, 4).join(' ')}` }

  const { policy } = result
  const bundled = standard.offered.find((entry) => entry.policy.id === policy.id)
  if (bundled) {
    return { ok: false, said: `${source} uses ID "${policy.id}", reserved for the built-in policy "${bundled.policy.name}" (v${bundled.policy.version}). Choose the built-in policy above or import a copy with a new ID.` }
  }

  // Compare JSON content independently of formatting and object key order.
  const content = JSON.stringify(data, (_key, value: unknown) =>
    isRecord(value) ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, value[key]])) : value,
  )
  const { importedPolicies, checkedPolicies } = useUi.getState()
  const existing = importedPolicies.find((entry) => entry.policy.id === policy.id)
  if (existing) {
    if (existing.content === content) return { ok: true, said: `${source} — "${policy.name}" v${policy.version} is already imported.` }
    return {
      ok: false,
      said: `${source} conflicts with ID "${policy.id}" already imported as v${existing.policy.version} (${existing.source}). The incoming v${policy.version} differs. Use a new ID to review both, or reload the page before importing the replacement.`,
    }
  }

  useUi.setState({
    importedPolicies: [...importedPolicies, { policy, source, content }],
    checkedPolicies: [...new Set([...checkedPolicies, policy.id])],
  })
  return { ok: true, said: `${source} — ${policy.rules.length} ${policy.rules.length === 1 ? 'check' : 'checks'} read.` }
}
