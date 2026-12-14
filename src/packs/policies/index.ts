import { parsePolicy } from '../../io/policy.ts'
import type { Policy } from '../../io/policy.ts'

/*
 * The standard policies: JSON files beside this file, accepted into the repository by pull request
 * (spec 04). Each is read and checked when it is asked for, so what ships is what the app would
 * read from a file; one that does not read is not offered, and says so.
 */

/** Where the policy came from, said in the picker. */
export type StandardPolicy = { policy: Policy; source: string }

/** One that did not read, said under the list. */
export type Unreadable = { file: string; problems: string }

const files = import.meta.glob<string>('./*.json', { eager: true, query: '?raw', import: 'default' })

/** The standard policies, each read here the way a file import would be read. */
export function standardPolicies(): { offered: StandardPolicy[]; unreadable: Unreadable[] } {
  const offered: StandardPolicy[] = []
  const unreadable: Unreadable[] = []
  for (const [path, raw] of Object.entries(files)) {
    const name = path.split('/').at(-1) ?? path
    let data: unknown
    try {
      data = JSON.parse(raw)
    } catch (error) {
      unreadable.push({ file: name, problems: `is not valid JSON: ${error instanceof Error ? error.message : String(error)}` })
      continue
    }
    const read = parsePolicy(data)
    if (read.ok) offered.push({ policy: read.policy, source: `Bundled with the app · accepted by pull request · v${read.policy.version}` })
    else unreadable.push({ file: name, problems: read.errors.join('; ') })
  }
  return { offered, unreadable }
}

export type { Policy }
