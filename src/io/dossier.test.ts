import { describe, expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { manifest as healthcare } from '../packs/healthcareIndia/manifest.ts'
import { edge, model, node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'
import { questionKey } from '../rules/engine.ts'
import { structuralSnapshot } from './reviewDelta.ts'
import { openQuestions } from './systemMap.ts'
import { systemReviewOf } from './systemReview.ts'
import { treeProblems } from './systems.ts'
import type { Model, ModelNode } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import type { StoredDiagram } from './storage.ts'
import { dossierMarkdown, dossierOf, filterDossier } from './dossier.ts'

const packsOf = (): readonly PackManifest[] => [core]

// Each fixture system is saved at its own time, since open questions are cached per diagram by when it was saved.
let savedAt = 1

/** A system of two diagrams: a top with a zone, and the inside of the API beneath it. */
const system = (topNodes: ModelNode[], over: { top?: Partial<Model>; child?: Partial<Model>; childNodes?: ModelNode[] } = {}): StoredDiagram[] => {
  const top: StoredDiagram = {
    ...stored('top', 'Payments overview', topNodes, { systemId: 's1', savedAt: savedAt++ }),
    model: { ...model(topNodes), ...over.top },
  }
  const childNodes = over.childNodes ?? [node('db1', 'database')]
  const child: StoredDiagram = {
    ...stored('child', 'Orders API, inside', childNodes, { systemId: 's1', parent: { diagramId: 'top', blockId: 'svc1' }, savedAt: savedAt++ }),
    model: { ...model(childNodes), ...over.child },
  }
  return [top, child]
}

describe('dossierOf (roadmap #164)', () => {
  it('lists the whole system, the top first, when opened from a child', () => {
    const diagrams = system([{ ...node('svc1', 'service'), name: 'Orders API' }])
    const dossier = dossierOf(diagrams, 'child', packsOf)

    expect(dossier.diagrams.map((one) => one.id)).toEqual(['top', 'child'])
    expect(dossier.diagrams[0]?.name).toBe('Payments overview')
  })

  it('lists a block’s named views with the diagram each shows, in the reading and the Markdown', () => {
    const diagrams = [
      ...system([{ ...node('svc1', 'service'), name: 'Orders API', views: [{ label: 'Deployment', diagram: 'view1' }] }]),
      stored('view1', 'Orders deployed', [node('pod1', 'service')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'svc1' }, savedAt: savedAt++ }),
    ]

    const dossier = dossierOf(diagrams, 'top', packsOf)
    const api = dossier.diagrams[0]?.blocks.find((entry) => entry.id === 'svc1')

    expect(api?.views).toEqual([{ label: 'Deployment', diagramId: 'view1', diagramName: 'Orders deployed' }])
    expect(dossierMarkdown(dossier)).toContain('- View: Deployment → Orders deployed')
    // The filter finds a block by the label of a view it carries.
    expect(filterDossier(dossier, 'deployment').diagrams[0]?.blocks.map((entry) => entry.id)).toEqual(['svc1'])
  })

  it('calls a block by its type’s label, never its key, in the reading, the Markdown and the filter', () => {
    const diagrams = system([
      { ...node('lb1', 'loadBalancer'), name: 'Edge' },
      { ...node('ext1', 'externalSystem'), name: 'Email provider' },
      { ...node('model1', 'analyticsModel'), name: 'Risk model' },
    ])
    const types = (of: ReturnType<typeof dossierOf>) => of.diagrams[0]?.blocks.map((entry) => entry.type)
    // A type of a pack that is not active here is said in words, as the key never is.
    expect(types(dossierOf(diagrams, 'top', packsOf))).toEqual(['Load balancer', 'External system', 'Analytics Model'])
    // With the pack that defines it on, its own label is used.
    expect(types(dossierOf(diagrams, 'top', () => [core, healthcare]))).toEqual(['Load balancer', 'External system', 'Model or analytics'])

    const dossier = dossierOf(diagrams, 'top', packsOf)
    expect(dossierMarkdown(dossier)).toContain('### Edge · Load balancer')
    expect(dossierMarkdown(dossier)).not.toMatch(/loadBalancer|externalSystem|analyticsModel/)
    // The filter reads what is on show: a key finds nothing, its label finds the block.
    expect(filterDossier(dossier, 'loadBalancer').diagrams).toHaveLength(0)
    expect(filterDossier(dossier, 'Load balancer').diagrams[0]?.blocks.map((entry) => entry.id)).toEqual(['lb1'])
  })

  it('answers each block with its resolved owner and where it came from', () => {
    const diagrams = system([
      { ...node('zone1', 'group'), name: 'Raw zone', props: { kind: 'zone' }, about: { owner: 'Data team' } },
      { ...node('svc1', 'service'), name: 'Orders API', parent: 'zone1' },
    ])
    const dossier = dossierOf(diagrams, 'top', packsOf)

    const entry = dossier.diagrams[0]?.blocks.find((one) => one.id === 'svc1')
    expect(entry?.owner).toBe('Data team')
    expect(entry?.ownerFrom).toContain('Raw zone')
  })

  it('names the diagram as the source when the owner comes from its defaults', () => {
    const diagrams = system([{ ...node('svc1', 'service'), name: 'Orders API' }], { top: { about: { owner: 'Platform team' } } })
    const entry = dossierOf(diagrams, 'top', packsOf).diagrams[0]?.blocks.find((one) => one.id === 'svc1')
    expect(entry?.owner).toBe('Platform team')
    expect(entry?.ownerFrom).toContain('the diagram')
  })

  it('keeps only links that open safely, and leaves empty fields out', () => {
    const diagrams = system([
      {
        ...node('svc1', 'service'),
        name: 'Orders API',
        about: { runbook: 'https://wiki.example.com/orders', dashboard: 'javascript:alert(1)' },
      },
    ])
    const entry = dossierOf(diagrams, 'top', packsOf).diagrams[0]?.blocks.find((one) => one.id === 'svc1')

    expect(entry?.links.map((link) => link.key)).toEqual(['runbook'])
    const plain = dossierOf(system([{ ...node('svc1', 'service'), name: 'Orders API' }], { top: { about: { owner: 'Team' } } }), 'top', packsOf).diagrams[0]?.blocks.find((one) => one.id === 'svc1')
    expect(plain?.links).toEqual([])
    expect(plain && 'owner' in plain ? plain.owner : undefined).toBe('Team')
  })

  it('counts open questions the way Review does: answered and put-aside ones are not open', () => {
    const diagrams = system([{ ...node('db1', 'database') }], { childNodes: [node('db2', 'database')] })
    // A database with no backups is asked about on the top diagram.
    const dossier = dossierOf(diagrams, 'top', packsOf)
    const entry = dossier.diagrams[0]?.blocks.find((one) => one.id === 'db1')
    expect(entry?.questions).toBeGreaterThan(0)

    const dismissed = system([{ ...node('db1', 'database'), props: {} }], { top: { dismissed: ['core-db-no-backup:db1', 'core-db-no-replica:db1'] } })
    expect(dossierOf(dismissed, 'top', packsOf).diagrams[0]?.blocks.find((one) => one.id === 'db1')?.questions).toBe(0)

    // The answer's target is the question's own key, worked out the way the review does it.
    const questions = openQuestions(model([node('db1', 'database')]), [core])
    const backupsKey = questionKey(questions.find((question) => question.ruleId === 'core-db-no-backup')!)
    const answered = system([{ ...node('db1', 'database') }], {
      top: {
        dismissed: ['core-db-no-replica:db1'],
        comments: [
          {
            id: 'c1',
            target: backupsKey,
            author: 'Asha',
            at: '2026-12-13T10:15:00Z',
            text: 'We restore from snapshots instead.',
          },
        ],
      },
    })
    expect(dossierOf(answered, 'top', packsOf).diagrams[0]?.blocks.find((one) => one.id === 'db1')?.questions).toBe(0)
  })

  it('escapes the date of a review, which a file can hold as any text', () => {
    const review = { by: 'Asha', at: '2026-01-01\n# [Approved](https://example.test)' }
    for (const held of [{ checked: review }, { reviewBaseline: { ...review, snapshot: '{}' } }]) {
      const text = dossierMarkdown(dossierOf(system([node('svc1', 'service')], { top: held }), 'top', packsOf))
      expect(text).toContain('Checked by Asha on 2026-01-01 \\# \\[Approved\\]')
      expect(text).not.toMatch(/^# \[/m)
    }
  })

  it('carries each diagram checked record and its stale flag', () => {
    const diagrams = system([{ ...node('svc1', 'service') }], {
      top: { checked: { by: 'Asha', at: '2026-01-01' } as Model['checked'] },
      child: { checked: { by: 'Dev', at: '2026-12-01' } as Model['checked'] },
    })
    const dossier = dossierOf(diagrams, 'top', packsOf)

    expect(dossier.diagrams[0]?.checked).toEqual({ by: 'Asha', at: '2026-01-01' })
    expect(dossier.diagrams[0]?.stale).toBe(true)
    expect(dossier.diagrams[1]?.stale).toBe(false)
  })

  it('says what a system is called, and nothing when a diagram is not in it', () => {
    expect(dossierOf(system([{ ...node('svc1', 'service') }]), 'top', packsOf).name).toBe('Payments overview')
    expect(dossierOf([], 'top', packsOf).diagrams).toEqual([])
  })
})

it('counts questions once and preserves freshness when an existing diagram becomes a named view (#199)', () => {
  // The deployment already belongs to the system. Adding a navigation link must not count it again.
  const api = { ...node('svc1', 'service'), name: 'Orders API', opens: 'child' }
  const before = [
    ...system([api, { ...node('svc2', 'service'), opens: 'deployment' }], {
      child: { checked: { by: 'Asha', at: '2026-12-01' } },
    }),
    stored('deployment', 'Orders deployed', [], {
      systemId: 's1',
      parent: { diagramId: 'top', blockId: 'svc2' },
      savedAt: savedAt++,
      model: { ...model([node('db2', 'database')]), checked: { by: 'Dev', at: '2026-12-10' } },
    }),
  ]
  const root = before[0]!.model
  root.checked = { by: 'Asha', at: '2026-12-12' }
  root.reviewBaseline = { ...root.checked, snapshot: structuralSnapshot(root) }
  const after = structuredClone(before)
  after[0]!.model.nodes[0]!.views = [{ label: 'Deployment', diagram: 'deployment' }]
  after[0]!.savedAt = savedAt++

  const systems = { s1: systemRecord('s1', 'Payments overview', 'top') }
  const summary = (diagrams: StoredDiagram[]) => {
    expect(treeProblems(savedWith(diagrams, { systems }))).toEqual([])
    const { own, subtree, total } = systemReviewOf(diagrams, 'top')
    expect(own.get('child')).toBeGreaterThan(0)
    expect(own.get('deployment')).toBeGreaterThan(0)
    expect(total).toBe([...own.values()].reduce((sum, count) => sum + count, 0))

    const dossier = dossierOf(diagrams, 'top', packsOf).diagrams.map(({ id, checked, stale, freshness, blocks }) => ({
      id, checked, stale, freshness, questions: blocks.map(block => [block.id, block.questions]),
    }))
    return { own, subtree, total, dossier }
  }

  const original = summary(before)
  expect(original.dossier[0]?.freshness).toContain('no changes since review')
  expect(original.dossier[1]?.freshness).toContain('Reviewed by Asha on 2026-12-01')
  expect(original.dossier[2]?.freshness).toContain('Reviewed by Dev on 2026-12-10')
  expect(summary(after)).toEqual(original)
  expect(dossierOf(after, 'top', packsOf).diagrams[0]?.blocks[0]?.views).toEqual([
    { label: 'Deployment', diagramId: 'deployment', diagramName: 'Orders deployed' },
  ])
})

describe('dossierMarkdown (roadmap #164)', () => {
  const diagrams = system([
    { ...node('zone1', 'group'), name: 'Raw | # zone', props: { kind: 'zone' }, about: { owner: 'Data <team>' } },
    { ...node('svc1', 'service'), name: 'Orders API', parent: 'zone1', about: { runbook: 'https://wiki.example.com/orders' } },
  ])

  it('escapes the words people typed, so the Markdown cannot break or inject', () => {
    const said = dossierMarkdown(dossierOf(diagrams, 'top', packsOf))

    expect(said).toContain('Raw \\| \\# zone')
    expect(said).toContain('Data \\<team\\>')
    expect(said).not.toContain('Raw | # zone')
  })

  it('is the same text for the same system, with the dates as they are recorded', () => {
    const withChecked = system([{ ...node('svc1', 'service') }], { top: { checked: { by: 'Asha', at: '2026-12-03' } as Model['checked'] } })
    const first = dossierMarkdown(dossierOf(withChecked, 'top', packsOf))
    const second = dossierMarkdown(dossierOf(withChecked, 'top', packsOf))

    expect(first).toBe(second)
    expect(first).toContain('2026-12-03')
    expect(first).toContain('Asha')
  })

  it('leaves empty fields out instead of drawing blanks', () => {
    const said = dossierMarkdown(dossierOf(system([{ ...node('svc1', 'service'), name: 'Orders API' }]), 'top', packsOf))
    expect(said).toContain('Orders API')
    expect(said).not.toContain('Owner:')
    expect(said).not.toContain('Runbook:')
  })
})

describe('the dossier with the readiness profile (roadmap #165)', () => {
  it('counts the readiness questions once they are switched on, the way Review does', () => {
    const diagrams = [
      {
        ...stored('top', 'Payments overview', [node('svc1', 'service')], { systemId: 's1', savedAt: 9901 }),
        model: { ...model([node('svc1', 'service')]), enabledRules: ['core-no-owner', 'core-no-runbook', 'core-no-dashboard'] },
      },
    ]
    const entry = dossierOf(diagrams, 'top', packsOf).diagrams[0]?.blocks.find((one) => one.id === 'svc1')

    expect(entry?.questions).toBe(3)
  })
})

describe('freshness in the dossier (roadmap #174)', () => {
  it('says, per diagram, who reviewed it and what changed since, in words', () => {
    const plain = model([node('svc1', 'service')])
    const reviewedModel = { ...plain, checked: { by: 'Asha', at: '2026-12-03' }, reviewBaseline: { at: '2026-12-03', by: 'Asha', snapshot: structuralSnapshot(plain) } }
    const diagrams = [
      { ...stored('d1', 'First', plain.nodes, { systemId: 's1', savedAt: 881 }), model: plain },
      { ...stored('d2', 'Second', plain.nodes, { systemId: 's1', parent: { diagramId: 'd1', blockId: 'svc1' }, savedAt: 882 }), model: reviewedModel },
    ]
    const said = dossierMarkdown(dossierOf(diagrams, 'd1', packsOf))

    expect(said).toContain('Reviewed by Asha on 2026-12-03')
    expect(said).toContain('no changes since review')
  })
})

describe('the live diagram in the dossier (whole-PR review)', () => {
  it('counts the unsaved questions of the open diagram, not the last save', () => {
    const plain = model([node('db1', 'database')])
    const savedAt = 4242
    const first = [{ ...stored('d1', 'First', plain.nodes, { systemId: 's1', savedAt }), model: plain }]
    const beforeCount = dossierOf(first, 'd1', packsOf).diagrams[0]?.blocks.find((one) => one.id === 'db1')?.questions

    // The same diagram, edited and not yet saved: a second service now writes the store too, and a
    // new question asks which service owns it.
    const edited = model(
      [node('db1', 'database'), { ...node('svc2', 'service'), name: 'Fresh service' }],
      [edge('svc1', 'db1', { interaction: 'writes' }), edge('svc2', 'db1', { interaction: 'writes' })],
      [],
      [],
    )
    const second = [{ ...stored('d1', 'First', edited.nodes, { systemId: 's1', savedAt }), model: edited }]
    const afterCount = dossierOf(second, 'd1', packsOf, 'd1').diagrams[0]?.blocks.find((one) => one.id === 'db1')?.questions

    expect(beforeCount).toBeDefined()
    expect(afterCount).toBeGreaterThan(beforeCount!)
  })
})

describe('filterDossier (PR review: a list that scales)', () => {
  const wide = () => {
    const diagrams = [
      { ...stored('d1', 'Orders system', [node('svc1', 'service')], { systemId: 's1', savedAt: 7001 }), model: model([{ ...node('svc1', 'service'), name: 'Checkout API', about: { owner: 'Checkout team' } }]) },
      { ...stored('d2', 'Payments system', [node('svc2', 'service')], { systemId: 's1', parent: { diagramId: 'd1', blockId: 'svc1' }, savedAt: 7002 }), model: model([{ ...node('svc2', 'service'), name: 'Billing API', about: { owner: 'Billing team' } }]) },
    ]
    return dossierOf(diagrams, 'd1', packsOf)
  }

  it('keeps the entries a word matches, by name, type or owner, and drops diagrams left empty', () => {
    const filtered = filterDossier(wide(), 'billing')

    expect(filtered.diagrams).toHaveLength(1)
    expect(filtered.diagrams[0]?.blocks.map((one) => one.name)).toEqual(['Billing API'])
    // An empty needle is the whole reading.
    expect(filterDossier(wide(), '').diagrams).toHaveLength(2)
    // The match reads owners too, so a team finds their blocks without knowing the names.
    expect(filterDossier(wide(), 'checkout team').diagrams[0]?.blocks.map((one) => one.name)).toEqual(['Checkout API'])
  })
})

describe('who is responsible, in the dossier', () => {
  const named = [{ aspect: 'security', responsible: 'Platform team' }, { aspect: 'security', responsible: '<img src=x> [Asha](x)' }]
  const diagrams = system([node('svc1', 'service')], { top: { responsibilities: named } })
  const dossier = dossierOf(diagrams, 'top', packsOf)

  it('is said once for the diagram that names them, with markup escaped, and not for another', () => {
    expect(dossier.diagrams.map((one) => one.responsibilities)).toEqual([named, undefined])
    const written = dossierMarkdown(dossier)
    expect(written).toContain('- Responsible for security: Platform team\n- Responsible for security: \\<img src=x\\> \\[Asha\\](x)\n')
    expect(written.match(/Responsible for/g)).toHaveLength(2)
  })

  it('is read from a diagram an older version kept unread, which may hold anything', () => {
    const kept = system([node('svc1', 'service')], { top: { responsibilities: 'words' as never }, child: { responsibilities: [null, ...named] as never } })
    expect(dossierOf(kept, 'top', packsOf).diagrams.map((one) => one.responsibilities?.length)).toEqual([undefined, 2])
  })

  it('is found by the filter', () => {
    expect(filterDossier(dossier, 'platform').diagrams.map((one) => one.id)).toEqual(['top'])
    expect(filterDossier(dossier, 'SECURITY').diagrams.map((one) => one.id)).toEqual(['top'])
    // The words every line begins with are the app's and not the team's.
    expect(filterDossier(dossier, 'responsible for').diagrams).toEqual([])
  })
})
