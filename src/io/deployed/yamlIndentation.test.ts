import { describe, expect, it } from 'vitest'
import { readCompose } from './compose.ts'
import { parseYaml, parseYamlDocuments } from './yaml.ts'

// A docker-compose file as an editor with hard tabs would save it: one tab stands in for one
// two-space indent level, and one line mixes a tab with spaces. Issue 341: the tokenizer
// measured the indent in visual width (tab = two spaces) but sliced the text at that width,
// so `\tworker:` parsed as `orker:` and `\timage:` as `age:`.
const TABBED_COMPOSE = `services:
\tworker:
\t\timage: redis:7-alpine
\t  ports: "6379:6379"
\tapi:
\t\timage: "node:22"
\t\tdepends_on:
\t\t\t- worker
`

describe('yaml indentation with tabs (issue 341)', () => {
  it('keeps `worker` and `image` keys intact under tab indentation', () => {
    expect(parseYaml('services:\n\tworker:\n\t\timage: redis:7-alpine\n')).toEqual({
      services: { worker: { image: 'redis:7-alpine' } },
    })
  })

  it('keeps keys intact when tabs and spaces mix in the indent', () => {
    // `  \t` and `\t  ` both measure four columns: two spaces plus one tab either way.
    const parsed = parseYaml('services:\n  worker:\n  \timage: redis:7-alpine\n\t  ports: "6379:6379"\n')
    expect(parsed).toEqual({
      services: { worker: { image: 'redis:7-alpine', ports: '6379:6379' } },
    })
  })

  it('parses space-indented files with quoted values as before', () => {
    const parsed = parseYaml('services:\n  api:\n    image: "node:22"\n    environment:\n      GREETING: \'hello world\'\n')
    expect(parsed).toEqual({
      services: { api: { image: 'node:22', environment: { GREETING: 'hello world' } } },
    })
  })

  it('splits multiple documents when either indentation style is used', () => {
    const docs = parseYamlDocuments('services:\n\tworker:\n\t\timage: redis:7-alpine\n---\nservices:\n  api:\n    image: node:22\n')
    expect(docs).toEqual([
      { services: { worker: { image: 'redis:7-alpine' } } },
      { services: { api: { image: 'node:22' } } },
    ])
  })

  it('maps a tab-indented docker-compose import to blocks and connections', () => {
    const res = readCompose(TABBED_COMPOSE)
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.source).toBe('compose')
    expect(res.warnings).toEqual([])

    const byName = new Map(res.model.nodes.map((n) => [n.name, n]))
    expect([...byName.keys()].toSorted()).toEqual(['api', 'worker'])
    expect(byName.get('worker')?.type).toBe('cache')
    expect(byName.get('api')?.type).toBe('service')

    const pairs = res.model.edges.map((e) => [
      res.model.nodes.find((n) => n.id === e.from)?.name,
      res.model.nodes.find((n) => n.id === e.to)?.name,
    ])
    expect(pairs).toEqual([['api', 'worker']])
  })
})
