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

// A period in a title or an initialism does not finish the surrounding phrase.
const ABBREVIATION = /^(?:(?:[a-z]\.){2,}|(?:st|dept|mr|mrs|dr|no|inc|etc)\.)$/i

/** Stop at the first match so later words cannot undo a finished sentence. */
export function holdsSentence(outline: string): boolean {
  return outlineKinds(outline).some(({ name }) => {
    const tokens = name.replace(/\([^)]*\)/g, ' ').trim().split(/\s+/)
    // Two short sentences together can have enough articles to read as prose.
    let small = 0
    let start = 0
    for (const [at, token] of tokens.entries()) {
      if (!/[.!?]["'”’)\]]*$/.test(token) || ABBREVIATION.test(token)) continue
      const sentence = tokens.slice(start, at + 1)
      const [first = '', ...rest] = sentence.map(wordOf)
      start = at + 1
      if (first !== first.toUpperCase() && OPENING_WORDS.includes(first.toLowerCase()) && rest.some((word) => /^\p{Ll}/u.test(word))) return true

      // Ignore chains such as "that must be signed" in a descriptive name.
      let describing = DESCRIBING_WORDS.includes(first.toLowerCase())
      for (const word of rest) {
        if (STRONG_WORDS.includes(word)) {
          if (!describing) return true
        } else {
          describing = DESCRIBING_WORDS.includes(word)
        }
      }

      // Allow a fresh start after an introductory phrase ("Every week, A field worker ...").
      const hasCapital = rest.some((word, i) => {
        if (sentence[i]?.endsWith(',') && SMALL_WORDS.includes(word.toLowerCase())) return false
        return /^\p{Lu}/u.test(word)
      })
      if (hasCapital) {
        small = 0
        continue
      }
      small += rest.filter((word) => SMALL_WORDS.includes(word)).length
      if (small >= SMALL_WORDS_ENOUGH) return true
    }
    return false
  })
}

/** How long a pause in typing is left before the outline is read again. */
export const SENTENCE_PAUSE = 700

/**
 * Reads the outline after a pause in typing, so that a hint does not come and go while a sentence is typed, and at
 * once when another text is put in the box. Each key starts the pause again.
 *
 * Nothing is read while a pointer is down: the hint moves what stands under it, and a press begun inside the pause
 * would be lost. What the pause ended with is read a moment after the pointer is up, once the press has landed.
 */
export function afterPause(read: (text: string) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined
  // What is to be read when the pointer is up, when the pause ended while it was down.
  let due: string | null = null
  let held = false
  const stop = () => {
    clearTimeout(timer)
    timer = undefined
  }
  return {
    typed(text: string) {
      stop()
      due = null
      timer = setTimeout(() => {
        if (held) due = text
        else read(text)
      }, SENTENCE_PAUSE)
    },
    hold() {
      held = true
    },
    release() {
      held = false
      if (due === null) return
      const text = due
      due = null
      timer = setTimeout(() => read(text), 0)
    },
    now(text: string) {
      stop()
      due = null
      read(text)
    },
  }
}

/** A key resumes reading even if the browser missed a pointer release outside the window. */
export function watchOutlineInput(target: EventTarget, pause: ReturnType<typeof afterPause>) {
  const controller = new AbortController()
  const options = { capture: true, signal: controller.signal }
  target.addEventListener('pointerdown', pause.hold, options)
  for (const event of ['pointerup', 'pointercancel', 'keydown']) {
    target.addEventListener(event, pause.release, options)
  }
  return () => controller.abort()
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
