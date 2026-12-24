import { parsePolicy } from '../io/policy.ts'
import { stableText } from '../model/stableText.ts'
import { controlProblems } from '../rules/policyControl.ts'
import { policyAsideKey } from './policyStanding.ts'
import { standardPolicies } from '../packs/policies/index.ts'
import { useUi } from '../state/ui.ts'

export const standard = standardPolicies()

type ImportResult = { ok: boolean; said: string }

/**
 * Reads a policy and admits it against the session state at the time the read completes. `signal` ends when the
 * dialog that asked is dismissed: the read is stopped, and one that settles anyway returns null and changes nothing.
 */
export async function importPolicy(input: File | string, signal: AbortSignal): Promise<ImportResult | null> {
  const isUrl = typeof input === 'string'
  const source = isUrl ? `URL: ${input}` : `File: ${input.name}`
  let readable: File | Response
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
    readable = response
  } else {
    readable = input
  }

  let text: string
  try {
    text = await readable.text()
  } catch {
    if (signal.aborted) return null
    const message = isUrl
      ? '— The response could not be read. Try fetching it again.'
      : 'could not be read. Select the file again or choose another copy.'
    return { ok: false, said: `${source} ${message}` }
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
