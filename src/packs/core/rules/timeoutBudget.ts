import { callOf } from '../../../model/connections.ts'
import type { ModelEdge } from '../../../model/types.ts'
import { originalReason, originalSuggestion, type Rule, type RuleContext } from '../../../rules/types.ts'
import { elementUnconfirmed, restingOn, unconfirmedInputsOf, waitingGuessedOn } from './unconfirmedInputs.ts'

type Asked = NonNullable<Parameters<RuleContext['raise']>[1]>
/** A call that outlasts a caller, what to raise for it, and the plain words its saved key keeps when the displayed explanation changes. */
type Outlast = [edge: ModelEdge, asked: Asked, original?: string, savedSuggestion?: string]

const GIVES_UP = 'gives up first, and every attempt after that is work nobody is waiting for.'

/**
 * A call that, with its retries, can take longer than a caller waits for the block that makes it. Nothing is asked where
 * either time is empty, since neither has been chosen, or is 0, which the question about hanging asks about. Only a service
 * or a job is read in the middle: they wait on the lines that come to them, as a load balancer does not.
 *
 * A block often has several callers that wait different lengths. A call that outlasts every one of them is asked plainly.
 * One that outlasts only the least patient is asked gently and names both, since nothing in a drawing says whose requests
 * reach it. The plain one is `unverified` rather than proven when the comparison rests on a number, or on
 * whether a line waits, that was inferred or generated and nobody confirmed; on what the block in the middle
 * is when a proposal made it and nobody confirmed the block; or on a caller being left out of the comparison
 * on such a guess, when the proof needs it left out. The reason names it, so the review knows what to check.
 */
export const timeoutBudget: Rule = {
  id: 'core-timeout-budget',
  severity: 'warn',
  kind: 'invariant',
  question: 'What happens if this call takes longer than its caller waits?',
  why: `With its retries, this call can take longer than its caller waits for an answer. The caller ${GIVES_UP}`,
  suggestion: 'Give this call a timeout that leaves room for its retries within what the caller waits, or have the caller wait longer.',
  evaluate: ({ edges, nodes, propsOf, isA, raise }) => {
    const nameOf = (id: string) => nodes.find((node) => node.id === id)?.name ?? id
    const waits = (edge: ModelEdge) => callOf(edge) === 'sync'
    // A time chosen for a line. Empty and 0 are not one.
    const chosen = (edge: ModelEdge) => {
      const ms = propsOf(edge).timeoutMs
      return typeof ms === 'number' && ms > 0 ? ms : null
    }

    const outlasts: Outlast[] = []
    for (const block of nodes) {
      const service = isA(block, 'service')
      if (!service && !isA(block, 'job')) continue
      // Only a service or a job is read in the middle, so what the block is is part of the proof. A
      // block that is itself a guess, as one an agent added or retyped is marked as a whole, leaves
      // every overrun behind it unverified, naming what the block is said to be.
      const kind = service ? 'service' : 'job'
      const blockDoubted = elementUnconfirmed(block) ? [`${nameOf(block.id)} being a ${kind}`] : []
      // What each caller waits for this block, least patient first, with the connection the wait was read from.
      const incoming = edges.filter((edge) => edge.to === block.id)
      // A caller can have separate deadlines for different requests to the same service.
      const requestName = (line: ModelEdge) => {
        const label = line.label?.trim()
        return label && !incoming.some(other => other !== line && other.from === line.from && other.label?.trim() === label)
          ? `“${label}”` : undefined
      }
      const connection = (line: ModelEdge) => {
        const name = incoming.some(other => other !== line && other.from === line.from) && requestName(line)
        return `the ${name ? name + ' ' : ''}connection from ${nameOf(line.from)} to ${nameOf(block.id)}`
      }
      const callers = incoming
        .filter((edge) => waits(edge))
        .map((edge) => ({ from: edge.from, ms: chosen(edge), waitsOn: edge }))
        .filter((caller): caller is { from: string; ms: number; waitsOn: ModelEdge } => caller.ms !== null)
        .toSorted((a, b) => a.ms - b.ms)
      const hasty = callers[0]
      if (!hasty) continue
      // The caller that waits longest: the same one, where there is only one.
      const patient = callers.at(-1)!
      // The lines into this block that are left out of the comparison: said not to wait, or to wait no chosen time.
      const leftOut = incoming.filter((line) => !callers.some((caller) => caller.waitsOn === line))

      for (const edge of edges) {
        const ms = edge.from === block.id && waits(edge) ? chosen(edge) : null
        if (ms === null) continue
        const retries = Number(propsOf(edge).retries ?? 0)
        const longest = ms * (retries + 1)
        if (longest <= hasty.ms) continue
        const takes = retries > 0 ? `With its ${retries} retries, this call can take up to ${inTime(longest)}` : `This call can take up to ${inTime(longest)}`

        if (longest > patient.ms) {
          // With several callers it is said of all of them, so that the one named is not taken for the only one.
          const who =
            callers.length === 1
              ? `${nameOf(hasty.from)} waits only ${inTime(hasty.ms)} for ${nameOf(block.id)}`
              : `no caller of ${nameOf(block.id)} waits more than ${inTime(patient.ms)} for it`
          const plain = `${takes}, and ${who}. The caller ${GIVES_UP}`
          // A caller is left out on a guess when the waiting, or the time it is left out for, was inferred or
          // generated and nobody confirmed it. It is named when the proof needs it left out: were that line
          // to wait, or to wait a time of its own, it would wait this call out, and the question would be
          // the gentle one. A time nobody confirmed may be any time, short or long, so only a chosen one says
          // the line could not wait this call out; a line left out by what was chosen changes nothing. A
          // proposal marks a connection as a whole, and there the connection is named.
          const needed = leftOut.flatMap((line) => {
            const whole = elementUnconfirmed(line)
            const time = chosen(line)
            const timeGuessed = whole || unconfirmedInputsOf(line, ['timeoutMs']).length > 0
            const mayWait = waits(line) || whole || waitingGuessedOn(line, nameOf).length > 0
            const mayWaitLong = timeGuessed || (time !== null && time >= longest)
            if (!mayWait || !mayWaitLong) return []
            if (whole) return [connection(line)]
            return [
              ...(waits(line) ? [] : waitingGuessedOn(line, nameOf)),
              ...(time === null || timeGuessed ? [`the time that ${nameOf(line.from)} waits for ${nameOf(block.id)}`] : []),
            ]
          })
          // The overrun is proven only when every number the finding speaks with was chosen, and the
          // lines it reads are known to wait: a wait or a retry count that was inferred or generated
          // — on this call, on any caller it names, or on one it needs left out — leaves the result
          // unverified, naming what to confirm, and so does a guess of what one of those connections
          // does. A proposal marks a connection as a whole, so there the doubt is named as the
          // connection, not as numbers it may not have; and a block it made is named as what the block
          // is said to be.
          const guesses = [
            ...blockDoubted,
            ...(elementUnconfirmed(edge)
              ? ['the connection itself']
              : [
                  ...unconfirmedInputsOf(edge, ['timeoutMs', 'retries']).map((key) => (key === 'retries' ? 'the retries on this connection' : 'the time this connection waits')),
                  ...waitingGuessedOn(edge, nameOf),
                ]),
            ...callers.flatMap((caller) =>
              elementUnconfirmed(caller.waitsOn)
                ? [connection(caller.waitsOn)]
                : [
                    ...unconfirmedInputsOf(caller.waitsOn, ['timeoutMs']).map(() => `the time that ${nameOf(caller.from)} waits for ${nameOf(block.id)}`),
                    ...waitingGuessedOn(caller.waitsOn, nameOf),
                  ],
            ),
            ...needed,
          ]
          if (guesses.length === 0) outlasts.push([edge, { severity: 'warn', why: plain }])
          // The reason carries the doubt, but the saved question key stays on the plain words, so a
          // comment or note written before the number is confirmed still finds the question after.
          else outlasts.push([edge, { severity: 'warn', why: `${plain} ${restingOn(guesses)}`, outcome: 'unverified' }, plain])
        } else {
          const impatient = nameOf(hasty.from)
          const why = `${takes}, and ${impatient} waits only ${inTime(hasty.ms)} for ${nameOf(block.id)}, though ${nameOf(patient.from)} waits ${inTime(patient.ms)}. Nothing in the drawing says whose requests come this far. If ${impatient}\u2019s do, ${impatient} ${GIVES_UP}`
          const suggestion = `Check whether ${impatient}\u2019s requests come this far. If they do, give this call a timeout that leaves room within what ${impatient} waits. If not, put this question aside.`
          if (hasty.from !== patient.from) {
            outlasts.push([edge, { severity: 'info', kind: 'advisory', why, suggestion }])
            continue
          }
          const short = requestName(hasty.waitsOn)
          const long = requestName(patient.waitsOn)
          const shorterRequest = short ?? `the ${inTime(hasty.ms)} request`
          outlasts.push([
            edge,
            {
              severity: 'info',
              kind: 'advisory',
              why: `${takes}. ${impatient} waits ${inTime(hasty.ms)} for ${short ?? 'one request'} and ${inTime(patient.ms)} for ${long ?? 'another'} to ${nameOf(block.id)}. If ${shorterRequest} triggers this call, the caller may give up before it finishes.`,
              suggestion: `Check whether ${shorterRequest} triggers this call. If so, keep the total time including retries below ${inTime(hasty.ms)}.`,
            },
            why,
            suggestion,
          ])
        }
      }
    }

    return outlasts.flatMap(([edge, asked, original, savedSuggestion]) => {
      const findings = raise([edge], asked)
      if (original && savedSuggestion) return findings.map(finding => ({ ...finding, [originalReason]: original, [originalSuggestion]: savedSuggestion }))
      return original === undefined ? findings : findings.map((finding) => ({ ...finding, [originalReason]: original }))
    })
  },
}

/** A time in the largest unit it is round in: 4 min, 1 s, 600 ms. */
function inTime(ms: number): string {
  if (ms % 60000 === 0) return `${ms / 60000} min`
  if (ms % 1000 === 0) return `${ms / 1000} s`
  return `${ms} ms`
}
