import { describe, expect, it } from 'vitest'
import { defaultProps } from '../../model/defaults.ts'
import { edge, model, node } from '../../testing/fixtures.ts'
import type { Props } from '../../model/types.ts'
import { core } from '../core/manifest.ts'
import { runRules } from '../../rules/engine.ts'
import { manifest } from './manifest.ts'

const packs = [core, manifest]

/** The healthcare questions, each as "rule:block-or-connection", leaving out what core asks. */
function healthcare(m = model()): string[] {
  return runRules(m, packs)
    .filter((finding) => finding.packId === manifest.id)
    .map((finding) => `${finding.ruleId}:${finding.targetId}`)
}

/** What one healthcare rule asks about a diagram. The other rules are left out: a block marked as
 *  holding personal data usually raises several questions at once. */
const asking =
  (ruleId: string) =>
  (m = model()): string[] =>
    healthcare(m).filter((finding) => finding.startsWith(`${ruleId}:`))

const sensitive: Props = { dataClass: 'sensitiveHealth' }
const personal: Props = { dataClass: 'personal' }

describe('the healthcare pack', () => {
  it('says it is guidance only, in the words the brief fixes', () => {
    expect(manifest.notice).toBe('Design prompts only. Not legal advice. Confirm requirements with your legal and compliance team.')
  })

  it('asks nothing until a block or a connection is marked as holding personal data', () => {
    const quiet = model(
      [node('svc1', 'service'), node('db1', 'database'), node('cache1', 'cache'), node('queue1', 'queue'), node('model1', 'analyticsModel')],
      [edge('svc1', 'db1'), edge('svc1', 'cache1'), edge('svc1', 'queue1'), edge('queue1', 'model1')],
    )

    expect(healthcare(quiet)).toEqual([])
  })

  it('asks nothing about a person who uses the system and holds no data of anyone else', () => {
    // A user is outside the system. The pack gives it its fields, like every block, and they start unset.
    expect(healthcare(model([node('patient', 'user'), node('svc1', 'service')], [edge('patient', 'svc1')]))).toEqual([])
  })

  it('gives a patient record store the properties of a database, and marks it as holding sensitive health data', () => {
    expect(defaultProps(packs, 'patientRecordStore')).toEqual({
      replicas: 1,
      backups: false,
      stateful: true,
      dataClass: 'sensitiveHealth',
      encryptedAtRest: false,
      retentionDays: null,
    })
    // It is a kind of database, so core asks its database questions about it too.
    const store = model([node('db1', 'patientRecordStore')])
    expect(runRules(store, packs).map((finding) => `${finding.ruleId}:${finding.targetId}`)).toContain('core-db-no-replica:db1')
  })
})

describe('hc-unencrypted-at-rest', () => {
  const asks = asking('hc-unencrypted-at-rest')

  it('asks about sensitive health data that is not encrypted at rest', () => {
    expect(asks(model([node('db1', 'database', { ...sensitive, encryptedAtRest: false })]))).toEqual(['hc-unencrypted-at-rest:db1'])
  })

  it('stops asking once it is encrypted, and does not ask about other kinds of data', () => {
    expect(asks(model([node('db1', 'database', { ...sensitive, encryptedAtRest: true })]))).toEqual([])
    expect(asks(model([node('db1', 'database', personal), node('db2', 'database', { dataClass: 'none' })]))).toEqual([])
  })
})

describe('hc-unencrypted-in-transit', () => {
  const asks = asking('hc-unencrypted-in-transit')

  it('asks about a connection carrying personal data without encryption in transit', () => {
    const declared = model([node('svc1', 'service'), node('db1', 'database')], [edge('svc1', 'db1', { dataCarried: ['personal'] })])
    const inherited = model([node('svc1', 'service', personal), node('db1', 'database')], [edge('svc1', 'db1')])

    expect(asks(declared)).toEqual(['hc-unencrypted-in-transit:svc1->db1'])
    expect(asks(inherited)).toEqual(['hc-unencrypted-in-transit:svc1->db1'])
  })

  it('stops asking once it is encrypted, and takes a plain "nothing personal" for an answer', () => {
    const encrypted = model([node('svc1', 'service', personal), node('db1', 'database')], [edge('svc1', 'db1', { encryptedInTransit: true })])
    const saidNone = model([node('svc1', 'service', personal), node('db1', 'database')], [edge('svc1', 'db1', { dataCarried: ['none', 'anonymised'] })])

    expect(asks(encrypted)).toEqual([])
    expect(asks(saidNone)).toEqual([])
  })
})

describe('hc-no-retention-period', () => {
  const asks = asking('hc-no-retention-period')

  it('asks about personal data that has no retention period', () => {
    expect(asks(model([node('db1', 'database', personal), node('db2', 'database', { ...personal, retentionDays: null })]))).toEqual([
      'hc-no-retention-period:db1',
      'hc-no-retention-period:db2',
    ])
  })

  it('stops asking once a period is set', () => {
    expect(asks(model([node('db1', 'database', { ...personal, retentionDays: 90 })]))).toEqual([])
  })
})

describe('hc-no-deletion-path', () => {
  const asks = asking('hc-no-deletion-path')

  it('asks about personal data that cannot be erased', () => {
    expect(asks(model([node('db1', 'database', { ...personal, deletionSupported: false })]))).toEqual(['hc-no-deletion-path:db1'])
  })

  it('stops asking once deletion is supported', () => {
    expect(asks(model([node('db1', 'database', { ...personal, deletionSupported: true })]))).toEqual([])
  })
})

describe('hc-unknown-consent-basis', () => {
  const asks = asking('hc-unknown-consent-basis')

  const flows = (consentBasis: string) => model([node('svc1', 'service', personal), node('db1', 'database')], [edge('svc1', 'db1', { consentBasis })])

  it('asks about a flow of personal data whose basis is not recorded', () => {
    expect(asks(flows('unknown'))).toEqual(['hc-unknown-consent-basis:svc1->db1'])
  })

  it('stops asking once the basis is named', () => {
    for (const basis of ['consent', 'legitimateUse', 'other']) {
      const asked = asks(flows(basis))
      expect(asked.filter((finding) => finding.startsWith('hc-unknown-consent-basis')), basis).toEqual([])
    }
  })
})

describe('hc-third-party-processor', () => {
  const asks = asking('hc-third-party-processor')

  it('asks about personal data going to a block run by a third party', () => {
    const outsourced = model(
      [node('svc1', 'service', personal), node('ext1', 'externalSystem', { owned: false, thirdParty: true })],
      [edge('svc1', 'ext1', { consentBasis: 'consent', encryptedInTransit: true })],
    )

    expect(asks(outsourced)).toEqual(['hc-third-party-processor:svc1->ext1'])
  })

  it('does not ask when the block at the other end is not run by a third party', () => {
    const inHouse = model([node('svc1', 'service', personal), node('db1', 'database', { thirdParty: false })], [edge('svc1', 'db1', { consentBasis: 'consent', encryptedInTransit: true })])

    expect(asks(inHouse)).toEqual([])
  })
})

describe('hc-cross-border-transfer', () => {
  const asks = asking('hc-cross-border-transfer')

  it('asks about a cross-border connection that carries personal data', () => {
    const abroad = model([node('svc1', 'service', personal), node('db1', 'database')], [edge('svc1', 'db1', { crossBorder: true })])

    expect(asks(abroad)).toEqual(['hc-cross-border-transfer:svc1->db1'])
  })

  it('does not ask when the connection stays in the country, or carries nothing personal', () => {
    const local = model([node('svc1', 'service', personal), node('db1', 'database')], [edge('svc1', 'db1', { crossBorder: false })])
    const anonymised = model([node('svc1', 'service', personal), node('db1', 'database')], [edge('svc1', 'db1', { crossBorder: true, dataCarried: ['anonymised'] })])

    expect(asks(local)).toEqual([])
    expect(asks(anonymised)).toEqual([])
  })
})

describe('hc-no-access-control-or-audit', () => {
  const asks = asking('hc-no-access-control-or-audit')

  const store = (props: Props) => model([node('db1', 'database', { ...personal, ...props })])

  it('asks about a personal data store without access control or without audit logging', () => {
    expect(asks(store({ accessControlled: false, auditLogged: false }))).toEqual(['hc-no-access-control-or-audit:db1'])
    expect(asks(store({ accessControlled: true, auditLogged: false }))).toEqual(['hc-no-access-control-or-audit:db1'])
    expect(asks(store({ accessControlled: false, auditLogged: true }))).toEqual(['hc-no-access-control-or-audit:db1'])
  })

  it('stops asking once both are in place', () => {
    expect(asks(store({ accessControlled: true, auditLogged: true }))).toEqual([])
  })
})

describe('hc-sensitive-data-in-cache-or-queue', () => {
  const asks = asking('hc-sensitive-data-in-cache-or-queue')

  it('asks about health data in a cache or a queue, whether the block holds it or is fed it', () => {
    const holds = model([node('cache1', 'cache', sensitive)])
    const fed = model([node('svc1', 'service', sensitive), node('queue1', 'queue')], [edge('svc1', 'queue1')])

    expect(asks(holds)).toEqual(['hc-sensitive-data-in-cache-or-queue:cache1'])
    expect(asks(fed)).toEqual(['hc-sensitive-data-in-cache-or-queue:queue1'])
  })

  it('does not ask about a cache or a queue with nothing personal in it, or about other blocks', () => {
    const ordinary = model([node('svc1', 'service'), node('cache1', 'cache'), node('db1', 'database', sensitive)], [edge('svc1', 'cache1')])
    const lessSensitive = model([node('cache1', 'cache', personal)])

    expect(asks(ordinary)).toEqual([])
    expect(asks(lessSensitive)).toEqual([])
  })
})

describe('hc-ai-use-of-patient-data', () => {
  const asks = asking('hc-ai-use-of-patient-data')

  it('asks about a model or analytics block that holds health data, or is fed it', () => {
    const holds = model([node('model1', 'analyticsModel', sensitive)])
    const fed = model([node('svc1', 'service', sensitive), node('model1', 'analyticsModel')], [edge('svc1', 'model1')])

    expect(asks(holds)).toEqual(['hc-ai-use-of-patient-data:model1'])
    expect(asks(fed)).toEqual(['hc-ai-use-of-patient-data:model1'])
  })

  it('does not ask about an ordinary service fed the same data, or a model with nothing personal', () => {
    const ordinary = model([node('svc1', 'service', sensitive), node('svc2', 'service')], [edge('svc1', 'svc2')])
    const unused = model([node('svc1', 'service'), node('model1', 'analyticsModel')], [edge('svc1', 'model1')])

    expect(asks(ordinary)).toEqual([])
    expect(asks(unused)).toEqual([])
  })
})

describe('the ten rules', () => {
  it('are the ten the brief names', () => {
    expect(manifest.rules?.map((rule) => rule.id)).toEqual([
      'hc-unencrypted-at-rest',
      'hc-unencrypted-in-transit',
      'hc-no-retention-period',
      'hc-no-deletion-path',
      'hc-unknown-consent-basis',
      'hc-third-party-processor',
      'hc-cross-border-transfer',
      'hc-no-access-control-or-audit',
      'hc-sensitive-data-in-cache-or-queue',
      'hc-ai-use-of-patient-data',
    ])
  })

  it('each ask a question, say why, and point somewhere to confirm', () => {
    for (const rule of manifest.rules ?? []) {
      expect(rule.question, rule.id).toMatch(/\?$/)
      expect(rule.why.length, rule.id).toBeGreaterThan(40)
      expect(rule.suggestion, rule.id).toBeDefined()
      expect(rule.ref, rule.id).toMatch(/confirm|Ask/)
    }
  })

  it('rate possible exposure or unlawful processing as high, and lifecycle, processor and ethics decisions as to consider', () => {
    const severityOf = Object.fromEntries((manifest.rules ?? []).map((rule) => [rule.id, rule.severity]))

    expect(severityOf).toEqual({
      'hc-unencrypted-at-rest': 'high',
      'hc-unencrypted-in-transit': 'high',
      'hc-no-retention-period': 'warn',
      'hc-no-deletion-path': 'warn',
      'hc-unknown-consent-basis': 'high',
      'hc-third-party-processor': 'warn',
      'hc-cross-border-transfer': 'high',
      'hc-no-access-control-or-audit': 'high',
      'hc-sensitive-data-in-cache-or-queue': 'warn',
      'hc-ai-use-of-patient-data': 'warn',
    })
  })
})
