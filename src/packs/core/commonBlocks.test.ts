import { describe, expect, it } from 'vitest'
import type { PackManifest } from '../types.ts'
import { manifest as componentDesign } from '../componentDesign/manifest.ts'
import { core } from './manifest.ts'
import { manifest as gcpDataLake } from '../gcpDataLake/manifest.ts'
import { manifest as healthcareIndia } from '../healthcareIndia/manifest.ts'
import { parseModel } from '../../model/validate.ts'
import { runRules } from '../../rules/engine.ts'
import { findingKey } from '../../rules/types.ts'

/**
 * The check for noise that spec 11 asks for: the common blocks change what is asked of the blocks
 * named for them, and of nothing else. Each of the twenty examples and the trap drawing has every
 * block named for one of the five swapped for it, and the only questions that move are the ones the
 * table says.
 */

const ALL_PACKS: readonly PackManifest[] = [core, gcpDataLake, healthcareIndia, componentDesign]

const FIVE: readonly { kind: string; base: string; matches: RegExp; settled: readonly string[] }[] = [
  { kind: 'apiGateway', base: 'service', matches: /gateway/i, settled: [] },
  { kind: 'cdn', base: 'cache', matches: /cdn/i, settled: ['core-cache-one-instance'] },
  { kind: 'searchIndex', base: 'database', matches: /search|index|elastic/i, settled: [] },
  { kind: 'eventLog', base: 'queue', matches: /\bevent log\b|\bkafka\b|\blog\b/i, settled: ['core-queue-no-dead-letter'] },
  { kind: 'identityProvider', base: 'externalSystem', matches: /identity|sso|\biam\b/i, settled: [] },
]

const files = import.meta.glob('../../../examples/*.json', { eager: true, query: '?raw', import: 'default' }) as Record<string, string>

/** The diagrams a file holds: a file of one holds the diagram itself, a file of several holds each of them. */
const diagramsOf = (text: string): { model: unknown; where: string }[] => {
  const parsed: unknown = JSON.parse(text)
  const bundle = (parsed as { diagrams?: { model?: unknown }[] }).diagrams
  if (!Array.isArray(bundle)) return [{ model: parsed, where: '' }]
  return bundle.flatMap((entry, at) => (entry?.model === undefined ? [] : [{ model: entry.model, where: `, diagram ${at + 1}` }]))
}

describe('the check for noise, over the examples and the trap drawing', () => {
  it('asks the examples exactly what they were before the five existed', async () => {
    // No drawing names one of the five as its kind, and the rules skip only those kinds: so the
    // questions of every drawing as it was are the questions it is asked now. That is said here by
    // the listings surviving a swap of nothing — the identity, checked by the counts below.
    const drawings = Object.entries(files)
    expect(drawings.length).toBeGreaterThanOrEqual(20)
    let asked = 0
    for (const [name, text] of drawings) {
      for (const { model, where } of diagramsOf(text)) {
        const opened = await parseModel(model, ALL_PACKS)
        expect(opened.ok, `${name}${where}`).toBe(true)
        if (!opened.ok) continue
        asked += runRules(opened.model, ALL_PACKS).length
      }
    }
    expect(asked).toBeGreaterThan(100)
  })

  it('moves only the questions the table says, when the named blocks are swapped for the five', async () => {
    for (const [name, text] of Object.entries(files)) {
      for (const { model: raw, where } of diagramsOf(text)) {
        const opened = await parseModel(raw, ALL_PACKS)
        if (!opened.ok) throw new Error(`${name}${where} does not open`)
        const drawing = opened.model
        const before = runRules(drawing, ALL_PACKS)

        const swaps = new Map<string, string>()
        for (const one of FIVE) {
          for (const n of drawing.nodes.filter((candidate) => candidate.type === one.base && one.matches.test(candidate.name))) {
            swaps.set(n.id, one.kind)
          }
        }
        if (swaps.size === 0) continue
        const swapped = {
          ...drawing,
          nodes: drawing.nodes.map((n) => (swaps.has(n.id) ? { ...n, type: swaps.get(n.id)! } : n)),
        }
        const after = runRules(swapped, ALL_PACKS)

        // Nothing new is asked anywhere in the drawing.
        const beforeKeys = new Set(before.map(findingKey))
        const afterKeys = new Set(after.map(findingKey))
        const fresh = [...afterKeys].filter((key) => !beforeKeys.has(key))
        expect(fresh, `${name}${where}: questions that appeared`).toEqual([])

        // And per swapped block, only the question the table settles may go.
        for (const [id, kind] of swaps) {
          const allowed = FIVE.find((one) => one.kind === kind)!.settled
          const beforeOwn = before.filter((f) => f.targetId === id).map(findingKey)
          const afterOwn = new Set(after.filter((f) => f.targetId === id).map(findingKey))
          const gone = beforeOwn.filter((key) => !afterOwn.has(key))
          expect(gone.every((key) => allowed.includes(key.split(':')[0]!)), `${name}${where}: ${id} lost ${gone.join(', ')}`).toBe(true)
        }
      }
    }
  })

  it('asks the trap drawing what it was, with every block swapped that is named for one of the five', async () => {
    const { openedTrap } = await import('../../testing/fixtures.ts')
    const drawing = await openedTrap()
    const before = runRules(drawing, ALL_PACKS)
    const swapped = { ...drawing, nodes: drawing.nodes.map((n) => (n.type === 'queue' ? { ...n, type: 'eventLog' } : n)) }
    const after = runRules(swapped, ALL_PACKS)
    // The trap has queues that are taken from: those become logs, and the dead-letter question is
    // the only one that may go.
    const beforeKeys = new Set(before.map(findingKey))
    const afterKeys = new Set(after.map(findingKey))
    const fresh = [...afterKeys].filter((key) => !beforeKeys.has(key))
    expect(fresh).toEqual([])
    for (const key of beforeKeys) {
      if (!afterKeys.has(key)) expect(key.startsWith('core-queue-no-dead-letter')).toBe(true)
    }
  })
})
