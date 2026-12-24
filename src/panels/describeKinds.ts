import { outlineKinds, type OutlineInteractions } from '../model/fromOutline.ts'
import { openDescribed, openDescribedDeployed, openDescribedMermaid } from '../state/examples.ts'
import { useUi } from '../state/ui.ts'

/** What the system is said in: an outline, a flowchart in Mermaid's words, or a deployed config file. */
export type DescribeSource = 'outline' | 'mermaid' | 'deployed'

/**
 * The words a sentence leans on and a name almost never holds after its first word: the articles, the verb "to be" and
 * its helpers, the pronouns, "but", "then" and the words a phone writes as one ("don’t"). They are heard in lower case
 * only, so "The Guardian" and "IT helpdesk" are names.
 */
const SENTENCE_WORDS: readonly string[] = [
  'a', 'an', 'the',
  'is', 'are', 'was', 'were', 'be', 'been', 'being', 'has', 'have', 'had', 'does', 'did',
  'would', 'could', 'should', 'might', 'must',
  'my', 'our', 'your', 'we', 'you', 'he', 'him', 'his', 'she', 'her', 'they', 'them', 'their', 'this', 'these', 'those',
  'but', 'then',
  "it's", "don't", "doesn't", "didn't", "isn't", "aren't", "wasn't", "weren't", "hasn't", "haven't", "won't", "can't",
  "couldn't", "shouldn't", "wouldn't", "they're", "we're", "you're", "that's", "there's",
]

/** The word with the marks around it taken off. A phone writes the apostrophe of "don’t" curved, so it is made straight, as the list holds it. */
const wordOf = (raw: string): string => raw.replace(/’/g, "'").replace(/^[^\p{L}\p{N}]+/u, '').replace(/[^\p{L}\p{N}]+$/u, '')

/**
 * Whether a line of the outline reads as a sentence, which would be drawn as one block named after the whole line.
 *
 * After its first word, with anything in brackets left out, a line reads as a sentence when it holds two sentence
 * words. One is enough when the line is written as a sentence is and a name is not: it starts with "A", "An" or
 * "The", every word after is in lower case, and it ends in a full stop, a question mark or an exclamation mark.
 *
 * "And", "of", "to", "for", "in" and "as" are not sentence words, because names hold them ("ministry of health",
 * "search and discovery", "auth as a service"), and neither is "it" ("it support"). A sentence that is not known
 * costs nothing, since the text is drawn as it was typed. A hint on a good outline would say a name is wrong.
 */
export function holdsSentence(outline: string): boolean {
  return outlineKinds(outline).some(({ name }) => {
    const said = name.replace(/\([^)]*\)/g, ' ')
    const [first = '', ...rest] = said.split(/\s+/).filter(Boolean)
    const marks = rest.filter((raw) => SENTENCE_WORDS.includes(wordOf(raw))).length
    if (marks !== 1) return marks >= 2
    // The shape of a short sentence, and of no name: a capital article first, lower case after, a closing mark.
    return ['A', 'An', 'The'].includes(wordOf(first)) && /[.!?]$/.test(said.trim()) && rest.every((raw) => !/^\p{Lu}/u.test(raw))
  })
}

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
