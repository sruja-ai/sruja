import { isRecord, MAX_DEPTH } from '../model/guards.ts'

/*
 * The shape limits of drawing input, shared by project browsing, the CLI and the MCP server.
 * The byte cap bounds how much is read; these bound what is done with it: how deep a walk may go,
 * how many entities a review may be asked to hold, how long one piece of text may be, and which
 * characters a diagram's text may not carry at all. They are refusals of input that is too large
 * or not text, never a judgement of a drawing.
 */

// The constant lives in the leaf it narrows for (guards.ts) to avoid a cycle; it is named again here, where the limits are named.
export { MAX_DEPTH }

/** The most blocks one diagram may hold. Measured rule evaluation is the reason: it is superlinear. */
export const MAX_BLOCKS = 10_000

/** The most connections one diagram may hold. */
export const MAX_CONNECTIONS = 20_000

/** The most characters one string may hold: a name, a note, a label. Multiline notes are meant to fit. */
export const MAX_STRING_CHARS = 100_000

/** The most operations one proposal patch may hold. */
export const MAX_OPERATIONS = 10_000

/** At most this many problems are reported: the first few say what is wrong with the whole. */
const MOST_SAID = 10

/** Whether a string holds a character a diagram may not: a C0 control other than tab, line break or carriage return, or DEL. */
function hasControlCharacter(one: string): boolean {
  for (const char of one) {
    const code = char.codePointAt(0) ?? 0
    if (code === 0x7f) return true
    if (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) return true
  }
  return false
}

/** Whether a string holds half of a surrogate pair, which is not a character but a byte pair left over. */
function hasLoneSurrogate(one: string): boolean {
  for (let at = 0; at < one.length; at++) {
    const unit = one.charCodeAt(at)
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = one.charCodeAt(at + 1)
      if (next >= 0xdc00 && next <= 0xdfff) {
        at++
        continue
      }
      return true
    }
    if (unit >= 0xdc00 && unit <= 0xdfff) return true
  }
  return false
}

/**
 * What is wrong with the shape of a diagram, proposal or patch: too deep, too many blocks or
 * connections, a string too long, a control character, or a lone surrogate that is not text.
 * Returns no more than ten reasons, each naming the field it is about.
 */
export function shapeProblems(value: unknown): string[] {
  const problems: string[] = []

  const walk = (one: unknown, at: string, depth: number): void => {
    if (problems.length >= MOST_SAID) return
    if (depth > MAX_DEPTH) {
      problems.push(`${at === '' ? 'the value' : at}: is nested deeper than ${MAX_DEPTH} levels`)
      return
    }
    if (typeof one === 'string') {
      if (one.length > MAX_STRING_CHARS) problems.push(`${at}: is ${one.length} characters, over the ${MAX_STRING_CHARS}-character limit`)
      if (hasControlCharacter(one)) problems.push(`${at}: holds a control character a diagram may not have`)
      if (hasLoneSurrogate(one)) problems.push(`${at}: holds a lone surrogate, which is not text`)
      return
    }
    if (Array.isArray(one)) {
      one.forEach((item, index) => walk(item, `${at}[${index}]`, depth + 1))
      return
    }
    if (isRecord(one)) {
      for (const [key, item] of Object.entries(one)) walk(item, at === '' ? key : `${at}.${key}`, depth + 1)
    }
  }
  walk(value, '', 0)

  if (!isRecord(value)) return problems
  const count = (key: string) => (Array.isArray(value[key]) ? value[key].length : 0)
  if (count('nodes') > MAX_BLOCKS) problems.push(`nodes: ${count('nodes')} blocks, over the ${MAX_BLOCKS}-block limit`)
  if (count('edges') > MAX_CONNECTIONS) problems.push(`edges: ${count('edges')} connections, over the ${MAX_CONNECTIONS}-connection limit`)
  if (count('operations') > MAX_OPERATIONS) problems.push(`operations: ${count('operations')} operations, over the ${MAX_OPERATIONS}-operation limit`)
  return problems
}

/** Check the whole document before parsing any of its models. */
export function drawingProblems(raw: unknown, command: string): string[] {
  const problems = shapeProblems(raw)
  if (problems.length) return problems
  if (!isRecord(raw) || !Array.isArray(raw.diagrams)) return []
  if (Array.isArray(raw.nodes)) return ['ambiguous file with both diagrams and nodes']
  if (raw.diagrams.length > 100) return [command + ' accepts up to 100 diagrams per file']
  let nodes = 0
  let edges = 0
  for (const entry of raw.diagrams) {
    if (!isRecord(entry) || typeof entry.id !== 'string' || !entry.id.trim()) return ['each diagram needs a non-empty ID']
    if (!isRecord(entry.model)) continue
    if (Array.isArray(entry.model.nodes)) nodes += entry.model.nodes.length
    if (Array.isArray(entry.model.edges)) edges += entry.model.edges.length
  }
  if (nodes > MAX_BLOCKS || edges > MAX_CONNECTIONS) return ['bundle exceeds the block or connection limit']
  return []
}
