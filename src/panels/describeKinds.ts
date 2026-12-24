import { outlineKinds, type OutlineInteractions } from '../model/fromOutline.ts'
import { openDescribed, openDescribedDeployed, openDescribedMermaid } from '../state/examples.ts'
import { useUi } from '../state/ui.ts'

/** What the system is said in: an outline, a flowchart in Mermaid's words, or a deployed config file. */
export type DescribeSource = 'outline' | 'mermaid' | 'deployed'

/**
 * The words a sentence leans on and a name does not hold: the verb "to be" and its helpers, the pronouns, and the words
 * a phone writes as one ("don’t"). They are heard in lower case only, so "The Guardian" and "IT helpdesk" are names.
 */
const STRONG_WORDS: readonly string[] = [
  'is', 'are', 'was', 'were', 'be', 'been', 'being', 'has', 'have', 'had', 'does', 'did',
  'would', 'could', 'should', 'might', 'must',
  'my', 'our', 'your', 'we', 'you', 'he', 'him', 'his', 'she', 'her', 'they', 'them', 'their', 'this', 'these', 'those',
  "it's", "don't", "doesn't", "didn't", "isn't", "aren't", "wasn't", "weren't", "hasn't", "haven't", "won't", "can't",
  "couldn't", "shouldn't", "wouldn't", "they're", "we're", "you're", "that's", "there's",
]

/** The words a name holds as often as a sentence does: the articles, "but" and "then". Alone they never make a sentence. */
const SMALL_WORDS: readonly string[] = ['a', 'an', 'the', 'but', 'then']

/** How many small words stand in a sentence that holds no strong word, as in one written by a person who names no one. */
const SMALL_WORDS_ENOUGH = 3

/** The words a question or an order begins with, and no name does: "Is the pharmacy open?" */
const OPENING_WORDS: readonly string[] = ['is', 'are', 'was', 'were', 'has', 'have', 'had', 'does', 'did', 'would', 'could', 'should', 'might', 'must']

/** The words a name uses to say what a thing is, so the strong word after one is not heard: "patients who have tested positive". */
const DESCRIBING_WORDS: readonly string[] = ['who', 'whom', 'whose', 'which', 'that']

/** The word with the marks around it taken off. A phone writes the apostrophe of "don’t" curved, so it is made straight, as the list holds it. */
const wordOf = (raw: string): string => raw.replace(/’/g, "'").replace(/^[^\p{L}\p{N}]+/u, '').replace(/[^\p{L}\p{N}]+$/u, '')

/**
 * Whether a line of the outline reads as a sentence, which would be drawn as one block named after the whole line.
 *
 * A line reads as a sentence only when it ends as one does, in a full stop, a question mark or an exclamation mark.
 * Then it reads as one when it holds a strong word after its first, or begins with an opening word. A strong word right
 * after a describing word is not heard. Small words are enough only when three or more stand in a line written in lower
 * case after its first word, a capital only where a new sentence starts: "Department of Health of the Republic of the
 * Philippines" has two, and is a name.
 *
 * Anything in brackets is left out. A sentence that is not known costs nothing, since the text is drawn as it was
 * typed. A hint on a good outline would say a name is wrong.
 */
export function holdsSentence(outline: string): boolean {
  return outlineKinds(outline).some(({ name }) => {
    const said = name.replace(/\([^)]*\)/g, ' ').trim()
    if (!/[.!?]["'”’)\]]*$/.test(said)) return false
    const [first = '', ...rest] = said.split(/\s+/).filter(Boolean)
    const words = rest.map(wordOf)
    const strong = words.filter((word, at) => STRONG_WORDS.includes(word) && !DESCRIBING_WORDS.includes(words[at - 1] ?? ''))
    if (strong.length > 0 || OPENING_WORDS.includes(wordOf(first).toLowerCase())) return true
    const capitalNotStartingASentence = words.filter((word, at) => {
      const previous = rest[at - 1]
      return /^\p{Lu}/u.test(word) && !(previous !== undefined && /[.!?]$/.test(previous))
    })
    return capitalNotStartingASentence.length === 0 && words.filter((word) => SMALL_WORDS.includes(word)).length >= SMALL_WORDS_ENOUGH
  })
}

/** How long a pause in typing is left before the outline is read again. */
export const SENTENCE_PAUSE = 700

/**
 * Reads the outline after a pause in typing, so that a hint does not come and go while a sentence is typed, and at once
 * when the person leaves the box or another text is put in it. Each key starts the pause again.
 */
export function afterPause(read: (text: string) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const stop = () => {
    clearTimeout(timer)
    timer = undefined
  }
  return {
    typed(text: string) {
      stop()
      timer = setTimeout(() => read(text), SENTENCE_PAUSE)
    },
    now(text: string) {
      stop()
      read(text)
    },
  }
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
