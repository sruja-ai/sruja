import type { OutlineInteractions } from '../model/fromOutline.ts'
import { openDescribed, openDescribedDeployed, openDescribedMermaid } from '../state/examples.ts'
import { useUi } from '../state/ui.ts'

/** What the system is said in: an outline, a flowchart in Mermaid's words, or a deployed config file. */
export type DescribeSource = 'outline' | 'mermaid' | 'deployed'

/** Draws the described system and closes the dialog only once persistence succeeded. */
export async function submitDescribed(
  source: DescribeSource,
  outline: string,
  mermaid: string,
  deployedText: string,
  deployedFile: string,
  overrides: readonly string[],
  name: string,
  interactions?: OutlineInteractions,
): Promise<boolean> {
  const result =
    source === 'outline'
      ? await openDescribed(outline, overrides, name, interactions)
      : source === 'mermaid'
        ? await openDescribedMermaid(mermaid, overrides, name)
        : await openDescribedDeployed(deployedText, deployedFile, name)
  if (result === 'refused') return false
  useUi.getState().setDescribing(false)
  return true
}

/**
 * The kinds said so far, with the one at `at` said. The list grows to reach the line, for a person
 * who answers the last line first: mapping over what was there could not fill what was not.
 */
export function withKindAt(overrides: readonly string[], at: number, kind: string): string[] {
  const next = overrides.slice()
  while (next.length <= at) next.push('')
  next[at] = kind
  return next
}
