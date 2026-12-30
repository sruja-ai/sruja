import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { retryDrift, retryDriftLines, type RetryDriftRevision } from './retryDrift.ts'

const ORDERS = 'config/orders.json'
const POINTER = '/payments/retries'
const LABEL = 'Orders → Payments'

/** The issue's example revision: a confirmed design of 0 retries from Orders to Payments mapped into the orders config. */
function revision(retries: unknown, designRetries = 0, overrides: Partial<RetryDriftRevision> = {}): RetryDriftRevision {
  return {
    design: [{ edge: 'e1', retries: designRetries, confirmed: true }],
    mappings: [{ edge: 'e1', path: ORDERS, pointer: POINTER, semantics: 'retries-after-initial', label: LABEL }],
    files: { [ORDERS]: { payments: { retries } } },
    ...overrides,
  }
}

const statuses = (result: { drift: { status: string }[] }) => result.drift.map(finding => finding.status)

describe('retry drift between a confirmed design and repository configuration', () => {
  it('reports the issue example as new drift, with the connection, values, path and pointer', () => {
    const result = retryDrift(revision(0), revision(2))
    expect(result).toEqual({
      drift: [{
        status: 'new',
        edge: 'e1',
        label: LABEL,
        expected: 0,
        observed: 2,
        baseExpected: 0,
        baseObserved: 0,
        path: ORDERS,
        pointer: POINTER,
      }],
      resolved: [],
      unchanged: 0,
      unknown: [],
      checked: 1,
      unknownCount: 0,
    })
    expect(retryDriftLines(result)).toEqual([
      `New drift · ${LABEL} — The design specifies 0 retries. The PR changes the configured value from 0 to 2 in \`${ORDERS}\` at \`${POINTER}\`.`,
      'Checked 1 mapped setting; 0 remain unknown.',
    ])
  })

  it('says nothing beyond the counts when an unrelated edit changes the same file', () => {
    const unrelated = revision(0, 0, { files: { [ORDERS]: { payments: { retries: 0 }, timeouts: { connect: 5000 } } } })
    const result = retryDrift(revision(0), unrelated)
    expect(result.drift).toEqual([])
    expect(result.unknown).toEqual([])
    expect(result.unchanged).toBe(1)
    expect(result.checked).toBe(1)
    expect(retryDriftLines(result)).toEqual(['Checked 1 mapped setting; 0 remain unknown.'])
  })

  it('marks a mismatch both revisions already had as existing', () => {
    const result = retryDrift(revision(2), revision(2))
    expect(statuses(result)).toEqual(['existing'])
    expect(result.drift[0]).toMatchObject({ expected: 0, observed: 2, baseExpected: 0, baseObserved: 2 })
    expect(retryDriftLines(result)[0]).toContain('the base was also mismatched')
  })

  it('marks a repair as resolved and names what the base configured', () => {
    const result = retryDrift(revision(2), revision(0))
    expect(result.drift).toEqual([])
    expect(result.resolved).toEqual([{
      status: 'resolved',
      edge: 'e1',
      label: LABEL,
      expected: 0,
      observed: 0,
      baseExpected: 0,
      baseObserved: 2,
      path: ORDERS,
      pointer: POINTER,
    }])
    expect(result.checked).toBe(1)
    expect(retryDriftLines(result)[0]).toBe(`Resolved drift · ${LABEL} — The design specifies 0 retries and the configured value is 0 in \`${ORDERS}\` at \`${POINTER}\`; the base was mismatched (2 configured against 0 retries).`)
  })

  it('reports a design-only change as new drift and states the configured count it leaves behind', () => {
    const result = retryDrift(revision(0, 0), revision(0, 1))
    expect(statuses(result)).toEqual(['new'])
    expect(result.drift[0]).toMatchObject({ expected: 1, observed: 0, baseExpected: 0, baseObserved: 0 })
    expect(retryDriftLines(result)[0]).toBe(`New drift · ${LABEL} — The design specifies 1 retry. The PR changes the design from 0 retries to 1 retry; the configured value stays 0 in \`${ORDERS}\` at \`${POINTER}\`.`)
  })

  it('names both locations when the pointer moved, with observations only and no claim of an edit', () => {
    const head = revision(2, 0, {
      mappings: [{ edge: 'e1', path: ORDERS, pointer: '/payments/maxRetries', semantics: 'retries-after-initial', label: LABEL }],
      files: { [ORDERS]: { payments: { maxRetries: 2 } } },
    })
    const result = retryDrift(revision(0), head)
    expect(statuses(result)).toEqual(['new'])
    expect(result.drift[0]).toMatchObject({ baseExpected: 0, baseObserved: 0, observed: 2, basePointer: POINTER })
    expect(result.drift[0]).not.toHaveProperty('basePath')
    const line = retryDriftLines(result)[0]!
    expect(line).toBe(`New drift · ${LABEL} — The design specifies 0 retries. The mapping moved from \`${ORDERS}\` at \`${POINTER}\` (value 0) to \`${ORDERS}\` at \`/payments/maxRetries\` (value 2).`)
    expect(line).not.toContain('The PR changes the configured value')
    expect(line).not.toContain('the configured value stays')
  })

  it('names both locations when the file moved and only the design changed, again without claiming an edit', () => {
    const base = revision(0, 0, {
      mappings: [{ edge: 'e1', path: 'config/old/orders.json', pointer: POINTER, semantics: 'retries-after-initial', label: LABEL }],
      files: { 'config/old/orders.json': { payments: { retries: 0 } } },
    })
    const result = retryDrift(base, revision(0, 1))
    expect(statuses(result)).toEqual(['new'])
    expect(result.drift[0]?.basePath).toBe('config/old/orders.json')
    expect(result.drift[0]).not.toHaveProperty('basePointer')
    const line = retryDriftLines(result)[0]!
    expect(line).toBe(`New drift · ${LABEL} — The design specifies 1 retry. The mapping moved from \`config/old/orders.json\` at \`${POINTER}\` (value 0) to \`${ORDERS}\` at \`${POINTER}\` (value 0).`)
    expect(line).not.toContain('The PR changes the configured value')
    expect(line).not.toContain('The PR changes the design')
    expect(line).not.toContain('the configured value stays')
  })

  it('carries both locations and observations into an existing mismatch whose mapping moved', () => {
    const head = revision(3, 0, {
      mappings: [{ edge: 'e1', path: ORDERS, pointer: '/payments/maxRetries', semantics: 'retries-after-initial', label: LABEL }],
      files: { [ORDERS]: { payments: { maxRetries: 3 } } },
    })
    const result = retryDrift(revision(2), head)
    expect(statuses(result)).toEqual(['existing'])
    expect(result.drift[0]).toMatchObject({ baseExpected: 0, baseObserved: 2, observed: 3, basePointer: POINTER })
    const line = retryDriftLines(result)[0]!
    expect(line).toBe(`Existing drift · ${LABEL} — The design specifies 0 retries, but the configured value is 3 in \`${ORDERS}\` at \`/payments/maxRetries\`; the base was also mismatched. The mapping moved from \`${ORDERS}\` at \`${POINTER}\` (value 2) to \`${ORDERS}\` at \`/payments/maxRetries\` (value 3).`)
    expect(line).not.toContain('The PR changes')
  })

  it('carries both locations and observations into a resolved mismatch whose mapping moved', () => {
    const base = revision(2, 0, {
      mappings: [{ edge: 'e1', path: 'config/old/orders.json', pointer: POINTER, semantics: 'retries-after-initial', label: LABEL }],
      files: { 'config/old/orders.json': { payments: { retries: 2 } } },
    })
    const result = retryDrift(base, revision(0))
    expect(result.drift).toEqual([])
    expect(result.resolved[0]).toMatchObject({ baseExpected: 0, baseObserved: 2, observed: 0, basePath: 'config/old/orders.json' })
    const line = retryDriftLines(result)[0]!
    expect(line).toBe(`Resolved drift · ${LABEL} — The design specifies 0 retries and the configured value is 0 in \`${ORDERS}\` at \`${POINTER}\`; the base was mismatched (2 configured against 0 retries). The mapping moved from \`config/old/orders.json\` at \`${POINTER}\` (value 2) to \`${ORDERS}\` at \`${POINTER}\` (value 0).`)
    expect(line).not.toContain('The PR changes')
  })

  it('renders untrusted text on one line, so labels and pointers cannot forge reviewer lines', () => {
    const hostile = revision(2, 0, {
      mappings: [
        { edge: 'e1', path: ORDERS, pointer: '/payments/retr\nies', semantics: 'retries-after-initial', label: `Orders → Payments\u001b[31m\u2028forged` },
        { edge: 'e2', path: 'config/missing.json', pointer: '/retries', semantics: 'retries-after-initial', label: 'Also\nforged' },
      ],
      design: [...revision(0).design, { edge: 'e2', retries: 0, confirmed: true }],
      files: { [ORDERS]: { payments: { 'retr\nies': 2 } } },
    })
    const result = retryDrift(revision(0), hostile)
    expect(statuses(result)).toEqual(['new'])
    expect(result.unknown).toHaveLength(1)
    const lines = retryDriftLines(result)
    expect(lines).toHaveLength(3)
    for (const line of lines) expect(line).not.toMatch(/[\p{Cc}\p{Zl}\p{Zp}]/u)
    expect(lines[0]).toContain(`New drift · Orders → Payments\\u001b[31m\\u2028forged`)
    expect(lines[0]).toContain('`/payments/retr\\nies`')
    expect(lines[1]).toContain('Unchecked · Also\\nforged')
    // The JSON output keeps the raw values; only the reviewer lines are escaped.
    expect(result.drift[0]).toMatchObject({ pointer: '/payments/retr\nies', label: 'Orders → Payments\u001b[31m\u2028forged' })
  })

  it('reports a design and a configuration changing together as one finding naming both moves', () => {
    const result = retryDrift(revision(0, 0), revision(2, 1))
    expect(statuses(result)).toEqual(['new'])
    expect(retryDriftLines(result)[0]).toBe(`New drift · ${LABEL} — The design specifies 1 retry. The PR changes the design from 0 retries to 1 retry and the configured value from 0 to 2 in \`${ORDERS}\` at \`${POINTER}\`.`)
  })

  it('calls a design and a configuration moving together in step unchanged', () => {
    const result = retryDrift(revision(0, 0), revision(1, 1))
    expect(result.drift).toEqual([])
    expect(result.unknown).toEqual([])
    expect(result.unchanged).toBe(1)
    expect(result.checked).toBe(1)
  })

  it('reports a head mismatch whose base cannot be checked as drift with unknown history', () => {
    const base = revision(0, 0, { files: {} })
    const result = retryDrift(base, revision(2))
    expect(statuses(result)).toEqual(['unknown-history'])
    expect(result.drift[0]).not.toHaveProperty('baseExpected')
    expect(result.drift[0]).not.toHaveProperty('baseObserved')
    expect(result.unknown).toEqual([])
    expect(result.checked).toBe(1)
    expect(retryDriftLines(result)[0]).toContain('the base revision could not be checked')
  })

  it('never reads missing head evidence as a repair', () => {
    const head = revision(2, 0, { files: {} })
    const result = retryDrift(revision(2), head)
    expect(result.drift).toEqual([])
    expect(result.resolved).toEqual([])
    expect(result.unknown).toEqual([{ edge: 'e1', label: LABEL, side: 'head', reason: 'missing-file', path: ORDERS }])
    expect(result.unknownCount).toBe(1)
    expect(result.checked).toBe(0)
    expect(retryDriftLines(result)).toEqual([
      `Unchecked · ${LABEL} — the head revision could not be checked (missing-file); no conclusion is drawn about this connection.`,
      'Checked 0 mapped settings; 1 remains unknown.',
    ])
  })

  it('does not call a head match unchanged when the base cannot be checked', () => {
    const base = revision(2, 0, { files: {} })
    const result = retryDrift(base, revision(0))
    expect(result.drift).toEqual([])
    expect(result.resolved).toEqual([])
    expect(result.unchanged).toBe(0)
    expect(result.unknown).toEqual([{ edge: 'e1', label: LABEL, side: 'base', reason: 'missing-file', path: ORDERS }])
  })

  it('compares each revision against its own design when the design moves with the configuration', () => {
    // Base: design 0 with config 2 mismatched. Head: design 2 confirmed afresh with config 2, so it matches.
    const result = retryDrift(revision(2, 0), revision(2, 2))
    expect(result.drift).toEqual([])
    expect(result.resolved[0]).toMatchObject({ status: 'resolved', expected: 2, observed: 2, baseExpected: 0, baseObserved: 2 })
  })

  it('treats two mappings for one connection as ambiguous, and keeps the other connection comparable', () => {
    const side = (payments: number, inventory: number, duplicate: boolean) => revision(payments, 0, {
      mappings: [
        { edge: 'e1', path: ORDERS, pointer: POINTER, semantics: 'retries-after-initial', label: LABEL },
        ...(duplicate ? [{ edge: 'e1', path: 'config/retries.json', pointer: '/orders', semantics: 'retries-after-initial' }] : []),
        { edge: 'e2', path: ORDERS, pointer: '/inventory/retries', semantics: 'retries-after-initial' },
      ],
      design: [{ edge: 'e1', retries: 0, confirmed: true }, { edge: 'e2', retries: 1, confirmed: true }],
      files: { [ORDERS]: { payments: { retries: payments }, inventory: { retries: inventory } } },
    })
    const result = retryDrift(side(0, 1, false), side(2, 0, true))
    // Ambiguity names no single location: neither candidate mapping is echoed.
    expect(result.unknown).toEqual([{ edge: 'e1', label: LABEL, side: 'head', reason: 'ambiguous-mapping' }])
    expect(statuses(result)).toEqual(['new'])
    expect(result.drift[0]).toMatchObject({ edge: 'e2', label: 'e2', expected: 1, observed: 0 })
    expect(result.checked).toBe(1)
    expect(result.unknownCount).toBe(1)
  })

  it('treats two design entries for one connection as ambiguous', () => {
    const head = revision(2, 0, { design: [{ edge: 'e1', retries: 0, confirmed: true }, { edge: 'e1', retries: 1, confirmed: true }] })
    const result = retryDrift(revision(0), head)
    expect(result.unknown).toEqual([{ edge: 'e1', label: LABEL, side: 'head', reason: 'ambiguous-design' }])
    // An ambiguous head cannot be a mismatch, so no history question arises either.
    expect(result.drift).toEqual([])
  })

  it('reports drift with unknown history when only the base side is ambiguous', () => {
    const base = revision(0, 0, { mappings: [{ edge: 'e1', path: ORDERS, pointer: POINTER, semantics: 'retries-after-initial' }, { edge: 'e1', path: ORDERS, pointer: POINTER, semantics: 'retries-after-initial' }] })
    const result = retryDrift(base, revision(2))
    expect(statuses(result)).toEqual(['unknown-history'])
    expect(result.unknown).toEqual([])
  })

  it.each([
    ['reads a slash escaped as ~1', { 'a/b': { 'c~d': 2 } }, '/a~1b/c~0d', 2],
    ['reads a tilde escaped as ~0', { 'a~b': 1 }, '/a~0b', 1],
    ['reads an empty pointer against a bare number', 3, '', 3],
    ['reads an array index', { items: [9, 0] }, '/items/0', 9],
  ])('%s', (_name, document, pointer, observed) => {
    const head = revision(2, 0, {
      files: { 'config/weird.json': document },
      mappings: [{ edge: 'e1', path: 'config/weird.json', pointer, semantics: 'retries-after-initial' }],
    })
    const result = retryDrift(revision(0), head)
    expect(result.unknown).toEqual([])
    expect(result.drift[0]).toMatchObject({ observed, path: 'config/weird.json', pointer })
  })

  it.each([
    ['without a leading slash', 'payments/retries'],
    ['with a dangling escape', '/payments/retries~'],
    ['with an unsupported escape', '/payments/retr~2ies'],
    ['deeper than the traversal bound', `/${'x/'.repeat(40)}retries`],
    ['through an array index with a leading zero', '/items/01'],
    ['through the array append token', '/items/-'],
  ])('rejects a pointer %s as invalid or missing instead of reading it', (_name, pointer) => {
    const head = revision(2, 0, {
      files: { [ORDERS]: { payments: { retries: 2 }, items: [0, 0] } },
      mappings: [{ edge: 'e1', path: ORDERS, pointer, semantics: 'retries-after-initial' }],
    })
    const result = retryDrift(revision(0), head)
    expect(result.unknown[0]?.reason).toMatch(/invalid-pointer|missing-pointer/)
    expect(result.drift).toEqual([])
  })

  it('traverses only the document’s own keys, never inherited ones', () => {
    const head = revision(2, 0, {
      files: { [ORDERS]: { payments: {} } },
      mappings: [{ edge: 'e1', path: ORDERS, pointer: '/payments/__proto__/retries', semantics: 'retries-after-initial' }],
    })
    expect(retryDrift(revision(0), head).unknown[0]).toMatchObject({ reason: 'missing-pointer', path: ORDERS })
    for (const inherited of ['constructor', 'toString', 'hasOwnProperty']) {
      const pointer = `/${inherited}`
      const result = retryDrift(revision(0), revision(2, 0, { mappings: [{ edge: 'e1', path: ORDERS, pointer, semantics: 'retries-after-initial' }] }))
      expect(result.unknown[0]).toMatchObject({ reason: 'missing-pointer', pointer })
    }
  })

  it.each([
    ['a negative count', -1],
    ['a fraction', 1.5],
    ['a count past the safe integers', 2 ** 53],
    ['a string', '2'],
    ['an object with units', { count: 2, unit: 'seconds' }],
    ['null', null],
    ['a boolean', true],
  ])('calls %s in the configuration an invalid count and echoes no value', (_name, value) => {
    const result = retryDrift(revision(0), revision(value))
    expect(result.unknown).toEqual([{ edge: 'e1', label: LABEL, side: 'head', reason: 'invalid-config-value', path: ORDERS, pointer: POINTER }])
    expect(JSON.stringify(result.unknown)).not.toContain(String(value))
    expect(result.drift).toEqual([])
  })

  it.each([
    ['a negative count', -1],
    ['a fraction', 0.5],
    ['a string', '3'],
    ['a count past the safe integers', Number.MAX_SAFE_INTEGER + 1],
  ])('calls %s in the design an invalid count', (_name, retries) => {
    const head = revision(2, 0, { design: [{ edge: 'e1', retries, confirmed: true }] })
    expect(retryDrift(revision(0), head).unknown[0]).toMatchObject({ side: 'head', reason: 'invalid-design-count' })
  })

  it('leaves a setting unknown when the design intent is not confirmed on one side', () => {
    const head = revision(2, 0, { design: [{ edge: 'e1', retries: 0, confirmed: false }] })
    const result = retryDrift(revision(0), head)
    expect(result.unknown[0]).toMatchObject({ side: 'head', reason: 'unconfirmed-design' })
    // No confirmed head design, so the mismatch cannot be claimed, whatever the base said.
    expect(result.drift).toEqual([])
    const base = revision(0, 0, { design: [{ edge: 'e1', retries: 0, confirmed: false }] })
    const matched = retryDrift(base, revision(0))
    expect(matched.unknown[0]).toMatchObject({ side: 'base', reason: 'unconfirmed-design' })
    expect(matched.unchanged).toBe(0)
  })

  it.each([
    ['an absolute path', '/etc/orders.json'],
    ['a path outside the repository', '../secrets/orders.json'],
    ['a path with a backslash', 'config\\orders.json'],
    ['a bare directory step', 'config/../orders.json'],
    ['a home path', '~/orders.json'],
  ])('rejects %s without echoing it', (_name, path) => {
    const head = revision(2, 0, { mappings: [{ edge: 'e1', path, pointer: POINTER, semantics: 'retries-after-initial' }] })
    const result = retryDrift(revision(0), head)
    expect(result.unknown[0]).toEqual({ edge: 'e1', label: LABEL, side: 'head', reason: 'invalid-path' })
  })

  it('calls a mapping that does not state retries-after-initial semantics unsupported, on whichever side carries it', () => {
    const attempts = { edge: 'e1', path: ORDERS, pointer: POINTER, semantics: 'total-attempts' }
    expect(retryDrift(revision(0), revision(0, 0, { mappings: [attempts] })).unknown[0]).toMatchObject({ side: 'head', reason: 'unsupported-semantics' })
    expect(retryDrift(revision(0, 0, { mappings: [attempts] }), revision(0)).unknown[0]).toMatchObject({ side: 'base', reason: 'unsupported-semantics' })
    // A head mismatch over an unsupported base is drift whose history cannot be known.
    const history = retryDrift(revision(0, 0, { mappings: [attempts] }), revision(2))
    expect(statuses(history)).toEqual(['unknown-history'])
    expect(history.unknown).toEqual([])
  })

  it('compares a connection mapped on one side only without inventing the missing side', () => {
    const headOnly = revision(0, 0, { mappings: [{ edge: 'e2', path: ORDERS, pointer: '/inventory/retries', semantics: 'retries-after-initial' }], design: [...revision(0).design, { edge: 'e2', retries: 0, confirmed: true }], files: { [ORDERS]: { payments: { retries: 0 }, inventory: { retries: 2 } } } })
    const result = retryDrift(revision(0), headOnly)
    // The e2 mismatch at the head has no base mapping to compare with, so its history stays unknown;
    // e1, mapped only at the base, stays unknown rather than counting as unchanged.
    expect(statuses(result)).toEqual(['unknown-history'])
    expect(result.drift[0]).toMatchObject({ edge: 'e2', observed: 2 })
    expect(result.unknown).toEqual([{ edge: 'e1', label: LABEL, side: 'head', reason: 'unmapped' }])
    const baseOnly = retryDrift(headOnly, revision(0))
    // The head has no mapping for e2: missing head evidence is not a repair of the base mismatch.
    // The design is checked first, so the missing head side reads as unconfirmed intent there.
    expect(baseOnly.resolved).toEqual([])
    expect(baseOnly.unknown).toEqual(expect.arrayContaining([
      expect.objectContaining({ edge: 'e2', side: 'head', reason: 'unconfirmed-design' }),
    ]))
  })

  it('prefers the head label over the base label and falls back to the edge ID', () => {
    const base = revision(0, 0, { mappings: [{ edge: 'e1', path: ORDERS, pointer: POINTER, semantics: 'retries-after-initial', label: 'Base name' }] })
    const head = revision(2, 0, { mappings: [{ edge: 'e1', path: ORDERS, pointer: POINTER, semantics: 'retries-after-initial', label: 'Head name' }] })
    expect(retryDrift(base, head).drift[0]?.label).toBe('Head name')
    const unnamed = (retries: number) => revision(retries, 0, { mappings: [{ edge: 'e1', path: ORDERS, pointer: POINTER, semantics: 'retries-after-initial' }] })
    expect(retryDrift(unnamed(0), unnamed(2)).drift[0]?.label).toBe('e1')
  })

  it('counts checked and unknown settings across several mappings', () => {
    const revisionWith = (inventory: number) => revision(0, 0, {
      mappings: [
        { edge: 'e1', path: ORDERS, pointer: POINTER, semantics: 'retries-after-initial' },
        { edge: 'e2', path: ORDERS, pointer: '/inventory/retries', semantics: 'retries-after-initial' },
        { edge: 'e3', path: 'config/missing.json', pointer: '/retries', semantics: 'retries-after-initial' },
      ],
      design: [
        { edge: 'e1', retries: 0, confirmed: true },
        { edge: 'e2', retries: 0, confirmed: true },
        { edge: 'e3', retries: 0, confirmed: true },
      ],
      files: { [ORDERS]: { payments: { retries: inventory }, inventory: { retries: 0 } } },
    })
    const result = retryDrift(revisionWith(0), revisionWith(3))
    expect(statuses(result)).toEqual(['new'])
    expect(result.unchanged).toBe(1)
    expect(result.checked).toBe(2)
    expect(result.unknownCount).toBe(1)
    expect(retryDriftLines(result)).toEqual([
      `New drift · e1 — The design specifies 0 retries. The PR changes the configured value from 0 to 3 in \`${ORDERS}\` at \`${POINTER}\`.`,
      `Unchecked · e3 — either revision could not be checked (missing-file); no conclusion is drawn about this connection.`,
      'Checked 2 mapped settings; 1 remains unknown.',
    ])
  })

  it('produces plain JSON-ready data', () => {
    const result = retryDrift(revision(0), revision(2))
    expect(JSON.parse(JSON.stringify(result))).toEqual(result)
  })

  it('reads no files, network or Git in the production module', () => {
    const source = readFileSync(new URL('./retryDrift.ts', import.meta.url), 'utf8')
    expect(source).not.toMatch(/from 'node:/)
    expect(source).not.toMatch(/\brequire\(|\bexecFileSync\b|\bfetch\(|\breadFileSync\b|\bspawnSync\b/)
  })
})
