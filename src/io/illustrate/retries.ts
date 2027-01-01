import { updateConnection } from '../../model/ops.ts'
import type { Model } from '../../model/types.ts'
import type { PackManifest } from '../../packs/types.ts'
import { runRules } from '../../rules/engine.ts'
import { retryBound, type Finding, type RetryRoute } from '../../rules/types.ts'
import { actor, amber, blue, dot, g, green, ink, path, rect, seq, short, text } from './art.ts'
import { clock, picture } from './frame.ts'

/** Use the review's witness, even when multiple paths reach the same edge.
 * Removing retries here is a what-if on a copy, never a diagram edit. */
export function illustrateRetries(model: Model, packs: readonly PackManifest[], finding: Finding, animate = true) {
  const bound = finding[retryBound]
  const edge = model.edges.find((e) => e.id === finding.targetId)
  if (!bound || !edge) return
  const ids: string[] = []
  for (let p: RetryRoute | null = bound.route; p; p = p.before) ids.push(p.blockId)
  const nodes = new Map(model.nodes.map((n) => [n.id, n]))
  const to = nodes.get(edge.to),
    from = nodes.get(edge.from),
    first = nodes.get(ids.at(-1)!)
  const inner = Number(edge.props.retries) + 1
  const max = bound.calls
  const limit = max / inner
  if (!to || !from || !first || !Number.isSafeInteger(max) || !Number.isInteger(limit) || limit < 2 || inner < 2) return
  const after = updateConnection(model, edge.id, { retries: 0 })
  const remains = runRules(after, packs).some((f) => f.ruleId === finding.ruleId)
  const uncertain = bound.unconfirmed
  const outcome = uncertain
    ? 'Confirm the assumed values in Review.'
    : remains
      ? 'Other stacked retries remain.'
      : 'The stacked retry warning clears.'
  const amount = (n: number) => n.toLocaleString('en-US')
  const checkout = first.name === 'Checkout' && from.name === 'Orders' && to.name === 'Payments' && ids.length === 3
  const title = checkout && max === 9 ? 'One click. Nine payment requests?' : `One request. Up to ${amount(max)} calls.`
  const subject = short(to.name, 20, 210)
  const retries = (n: number) => (n === 1 ? '1 retry' : `${n} retries`)
  const hop = ids.length === 3 ? retries(limit - 1) : `Up to ${limit} calls`
  const summary = `Up to ${amount(max)} calls → ${amount(limit)}`
  const description = `${uncertain ? 'Assuming the unconfirmed values. ' : ''}${ids
    .reverse()
    .map((id) => nodes.get(id)?.name)
    .join(' → ')}. ${summary} on this path with retries set to zero on the final connection. ${outcome}`
  const times = [0, 2.2, 4.6, 11.1, 14.3, 17.9, 21.4] as const
  const [start, lost, retry, review, fix, done, duration] = times
  const { show, motion } = clock(duration)
  const ways = ['M223 289L463 186', 'M537 186L777 289', 'M777 289L670 244']
  const route = (i: number, c: string) => path(ways[i]!, 'none', c, 5)
  const packet = (i: number, at: number, c: string, span = 0.48) =>
    show(at, at + span, motion(ways[i]!, at, span, dot(0, 0, 11, 'white') + dot(0, 0, 8, c)))
  const label = (x: number, s: string, c: string) =>
    g(x, 196, rect(-67, -17, 134, 33, 16, '#fff', '#d7dfec') + text(0, 6, short(s, 17, 142), 17, c))
  const headline = checkout ? 'You tap Pay once.' : 'One request starts the chain.'
  const captions = [
    [headline, checkout ? 'Checkout calls Orders. Orders calls Payments.' : 'Follow the request to the last service.'],
    [
      checkout ? 'Imagine the payment succeeds.' : 'What if the reply gets lost?',
      checkout ? 'The reply gets lost. Orders is still waiting.' : 'A caller can retry work that already finished.',
    ],
    ['Retries multiply.', `${amount(limit)} attempts × ${amount(inner)} calls each = up to ${amount(max)} calls.`],
    ['Sruja flags stacked retries.', `The last connection allows ${retries(inner - 1)} per attempt.`],
    ['Try zero retries on the last call.', `Keep the upstream limit of ${amount(limit)} attempts.`],
    [summary, outcome],
  ]
  const notes = captions
    .map(([heading, words], i) =>
      show(
        times[i]!,
        times[i + 1]!,
        text(40, 472, short(heading!, 28, 639), 28, i >= 4 ? green : i > 0 ? amber : ink, 'start') +
          text(40, 509, short(words!, 20, 639), 20, ink, 'start', 500),
      ),
    )
    .join('')
  const stage = g(155, 350, actor(first)) + g(500, 215, actor(from)) + g(845, 350, actor(to))
  const exact = max <= 9
  const count = (n: number, c: string) =>
    exact
      ? seq(
          n,
          (i) =>
            rect(652 + i * 30 + Math.floor(i / 3) * 9, 474, 24, 38, 5, c) +
            text(664 + i * 30 + Math.floor(i / 3) * 9, 500, String(i + 1), 18, 'white'),
        )
      : text(652, 505, amount(n), n > 99999999 ? 22 : 36, c, 'start')
  const backdrop =
    rect(20, 418, 960, 120, 18, 'white', '#dde4ef') +
    text(652, 456, short(checkout ? 'PAYMENT REQUESTS' : `CALLS TO ${subject.toUpperCase()}`, 15, 316), 15, '#51637c', 'start') +
    (exact ? seq(max, (i) => rect(652 + i * 30 + Math.floor(i / 3) * 9, 474, 24, 38, 5, '#e9edf6')) : '')
  // Bound the file size for large multipliers. Counters sample the total rather
  // than allocating one element per possible request.
  function attempts(total: number, repair: boolean) {
    const slots = Math.min(total, 9)
    const color = repair ? green : amber
    const at = (i: number) => (repair ? fix + 1.1 + (i * 2.1) / slots : i === 0 ? 1.65 : retry + 0.6 + ((i - 1) * 5.6) / (slots - 2))
    return seq(slots, (i) => {
      const n = Math.ceil((total * (i + 1)) / slots)
      const end = i + 1 === slots ? (repair ? duration : fix) : at(i + 1)
      const upstream = repair || i === 0 || Math.floor((n - 1) / inner) !== Math.floor((Math.ceil((total * i) / slots) - 1) / inner)
      return (
        (upstream ? packet(0, at(i) - 1, repair ? green : blue) : '') +
        packet(1, at(i) - 0.48, i === 0 && !repair ? blue : color) +
        show(at(i), end, count(n, color))
      )
    })
  }
  const check = dot(0, 0, 18, green) + path('M-8 0l6 6 10 -12', 'none', 'white', 4)
  const moving =
    show(start, fix, route(0, blue)) +
    show(start, lost, route(1, blue)) +
    show(lost, fix, route(1, '#f08051')) +
    show(fix, duration, route(0, green) + route(1, green)) +
    attempts(max, false) +
    attempts(limit, true) +
    packet(2, 2.23, green, 0.55) +
    show(2.78, retry, g(670, 244, dot(0, 0, 18, amber) + path('M-6 -6L6 6M-6 6L6 -6', 'none', 'white', 4))) +
    show(start, lost, label(329, checkout ? 'Pay' : 'Call', blue) + label(670, 'Request', blue)) +
    show(lost, 2.78, label(670, 'Reply', green)) +
    show(2.78, retry, label(670, 'Reply lost', amber)) +
    show(retry, fix, label(329, hop, blue) + label(670, retries(inner - 1), amber)) +
    show(fix, duration, label(329, hop, green) + label(670, '0 retries', green)) +
    stage +
    (checkout ? show(0, 1.2, g(172, 295, path('M0 0l26 16 -11 2 6 13 -7 3 -6 -13 -8 8Z', ink, 'white', 2))) : '') +
    show(1.7, retry, g(903, 201, check)) +
    show(review, fix, g(670, 244, dot(0, 0, 18, amber) + text(0, 9, '!', 25, 'white'))) +
    show(done, duration, g(670, 244, check)) +
    notes +
    seq(6, (i) =>
      g(40 + i * 154, 548, rect(0, 0, 144, 4, 2, '#dce1ee') + show(times[i]!, duration, rect(0, 0, 144, 4, 2, i >= 4 ? green : blue))),
    )
  const still =
    route(0, green) +
    route(1, green) +
    stage +
    label(329, hop, green) +
    label(670, '0 retries', green) +
    text(40, 472, short(summary, 28, 625), 28, green, 'start') +
    text(40, 509, outcome, 20, ink, 'start', 500) +
    count(limit, green)
  const note = [
    uncertain ? 'Unconfirmed inputs' : '',
    ids.length > 3 ? `${ids.length - 2} upstream connections combined` : '',
    !exact ? 'Sampled requests' : '',
  ]
    .filter(Boolean)
    .join(' · ')
  return picture(title, description, 560, animate ? duration : 0, backdrop + text(500, 388, note, 15), moving, still)
}
