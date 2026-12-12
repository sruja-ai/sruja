import type { Condition } from '../../rules/conditions.ts'
import type { ConditionRule } from '../../rules/types.ts'
import type { PackManifest } from '../types.ts'

/*
 * Guidance for healthcare systems in India that handle personal data. It brings privacy and
 * ethics questions into the design stage, before anything is built. It is not legal advice and
 * it does not check or certify anything: every reference is for orientation only, and is marked
 * to be confirmed with the people who know the law.
 *
 * The pack is quiet until the designer marks a block or a connection as holding personal data.
 * It then asks about the things whose answers have not been recorded.
 */

const PERSONAL = ['personal', 'sensitiveHealth']
const HEALTH = ['sensitiveHealth']

/** A block holds personal data when its data class says so. */
const holdsPersonalData: Condition = { prop: 'dataClass', in: PERSONAL }
const holdsHealthData: Condition = { prop: 'dataClass', eq: 'sensitiveHealth' }

/**
 * A connection carries data of these classes when it says so, or when it says nothing and the
 * block it comes from holds personal data. An empty list means "not decided yet"; listing "none"
 * or "anonymised" says plainly that nothing personal crosses.
 */
const carries =
  (...classes: readonly string[]): Condition =>
  ({
    any: [
      { prop: 'dataCarried', includesAny: classes },
      { all: [{ prop: 'dataCarried', isEmpty: true }, { from: holdsPersonalData }] },
    ],
  })

const carriesPersonalData = carries(...PERSONAL)
const carriesHealthData = carries(...HEALTH)

/** A block that holds health data itself, or is fed by a connection that carries it. */
const holdsOrIsFedHealthData: Condition = { any: [holdsHealthData, { hasIncoming: carriesHealthData }] }

const DATA_CLASSES = [
  { value: 'none', label: 'No personal data' },
  { value: 'personal', label: 'Personal' },
  { value: 'sensitiveHealth', label: 'Sensitive health' },
  { value: 'anonymised', label: 'Anonymised' },
]

const rules: ConditionRule[] = [
  {
    id: 'hc-unencrypted-at-rest',
    severity: 'high',
    appliesTo: ['node'],
    when: { all: [holdsHealthData, { prop: 'encryptedAtRest', eq: false }] },
    question: 'What protects this data if the storage is accessed directly?',
    why: 'Sensitive health data is stored here without encryption at rest. Anyone who reaches the storage, a misplaced backup or a stolen disk can read it.',
    suggestion: 'Encrypt the data at rest, and note who holds the keys.',
    ref: 'DPDP Act 2023, security safeguards for personal data (confirm the provision with legal)',
  },
  {
    id: 'hc-unencrypted-in-transit',
    severity: 'high',
    appliesTo: ['edge'],
    when: { all: [carriesPersonalData, { prop: 'encryptedInTransit', eq: false }] },
    question: 'Can this data be read on the wire?',
    why: 'Personal data crosses this connection without encryption in transit, so anything between the two ends can read or change it.',
    suggestion: 'Use TLS or an equivalent for this connection.',
    ref: 'DPDP Act 2023, security safeguards for personal data (confirm the provision with legal)',
  },
  {
    id: 'hc-no-retention-period',
    severity: 'warn',
    appliesTo: ['node'],
    when: { all: [holdsPersonalData, { prop: 'retentionDays', isSet: false }] },
    question: 'When is this data deleted, and who decides?',
    why: 'This block holds personal data and has no retention period. Data kept without a limit cannot be accounted for later.',
    suggestion: 'Set a retention period, and say who is responsible for enforcing it.',
    ref: 'DPDP Act 2023, erasure of personal data once the purpose is served (confirm the provision with legal)',
  },
  {
    id: 'hc-no-deletion-path',
    severity: 'warn',
    appliesTo: ['node'],
    when: { all: [holdsPersonalData, { prop: 'deletionSupported', eq: false }] },
    question: 'How would an erasure request be fulfilled?',
    why: 'Personal data is stored here and cannot be erased on request, so this design has no answer to a person asking for their data to be erased.',
    suggestion: "Add a way to delete one person's data, including from backups and derived stores.",
    ref: 'DPDP Act 2023, the right to correction and erasure of personal data (confirm the provision with legal)',
  },
  {
    id: 'hc-unknown-consent-basis',
    severity: 'high',
    appliesTo: ['edge'],
    when: { all: [carriesPersonalData, { prop: 'consentBasis', eq: 'unknown' }] },
    question: 'Where is consent captured for this flow?',
    why: 'Personal data flows here and the basis for processing it is not recorded. Processing generally needs a lawful basis, most often consent or a recognised legitimate use.',
    suggestion: 'Record where consent is captured, or which legitimate use applies.',
    ref: 'DPDP Act 2023, consent and the other grounds for processing (confirm the provision with legal)',
  },
  {
    id: 'hc-third-party-processor',
    severity: 'warn',
    appliesTo: ['edge'],
    when: { all: [carriesPersonalData, { to: { prop: 'thirdParty', eq: true } }] },
    question: 'What agreement and safeguards cover this processor?',
    why: "Personal data goes to a block run by a third party. The people it belongs to keep the same rights over it, and responsibility for it stays with you.",
    suggestion: 'Name the processor, the contract that covers it, and what it may do with the data.',
    ref: 'DPDP Act 2023, what a Data Fiduciary remains answerable for when someone else processes the data (confirm the provision with legal)',
  },
  {
    id: 'hc-cross-border-transfer',
    severity: 'high',
    appliesTo: ['edge'],
    when: { all: [{ prop: 'crossBorder', eq: true }, carriesPersonalData] },
    question: 'Is this transfer permitted, and under what condition?',
    why: 'Personal data leaves the country over this connection. Transfers can be restricted, so the destination and the condition for sending data there need to be known.',
    suggestion: 'Record the destination region and the condition that allows the transfer.',
    ref: 'DPDP Act 2023, processing of personal data outside India (confirm the provision with legal)',
  },
  {
    id: 'hc-no-access-control-or-audit',
    severity: 'high',
    appliesTo: ['node'],
    when: {
      all: [holdsPersonalData, { any: [{ prop: 'accessControlled', eq: false }, { prop: 'auditLogged', eq: false }] }],
    },
    question: 'Who can read this, and how would misuse be detected?',
    why: 'This block holds personal data without access control, without audit logging, or without both. Misuse can then be neither prevented nor traced after the fact.',
    suggestion: 'Limit reads to the roles that need them, and log every read with who made it.',
    ref: 'DPDP Act 2023, security safeguards for personal data, and your own access-control and audit standards (confirm with legal and security)',
  },
  {
    id: 'hc-sensitive-data-in-cache-or-queue',
    severity: 'warn',
    appliesTo: ['#short-lived'],
    when: holdsOrIsFedHealthData,
    question: 'Is this block covered by the same controls?',
    why: 'Sensitive health data sits in a cache or a queue, which are usually less protected than a database and are often left out of access reviews.',
    suggestion: 'Keep health data out of this block, or give it the same encryption, access control and deletion as the database.',
    ref: 'DPDP Act 2023, security safeguards for personal data (confirm the provision with legal)',
  },
  {
    id: 'hc-ai-use-of-patient-data',
    severity: 'warn',
    appliesTo: ['#uses-model'],
    when: holdsOrIsFedHealthData,
    question: 'Is the purpose covered, and how is bias and explainability reviewed?',
    why: 'Sensitive health data reaches a model or analytics block. Using it for a purpose people did not expect, or without checking the model for bias, can harm them in ways that are hard to see.',
    suggestion: 'Record the purpose and what allows it, and who reviews the model for bias and explainability.',
    ref: 'No standard reference yet. Ask your ethics committee which guidance applies to models that use patient data',
  },
]

/**
 * The pack's manifest. A pack folder is picked up by its `manifest.ts` exporting `manifest` under
 * this name.
 */
export const manifest: PackManifest = {
  id: 'healthcare-india',
  name: 'Healthcare and DPDP compliance',
  version: '0.1.0',
  author: 'Sruja',
  description: 'Questions about personal data: where it is held, how it is protected, who else sees it, and when it is deleted.',
  licence: 'MIT',
  requires: ['core'],
  notice: 'Design prompts only. Not legal advice. Confirm requirements with your legal and compliance team.',
  palette: [
    {
      type: 'patientRecordStore',
      label: 'Patient record store',
      description: 'A database that holds patient records.',
      icon: 'patientRecordStore',
      colour: '#B83280',
      category: 'Data',
      extends: 'database',
      tags: ['patient-data'],
      defaults: { dataClass: 'sensitiveHealth', encryptedAtRest: false, retentionDays: null },
      props: [],
    },
    {
      type: 'analyticsModel',
      label: 'Model or analytics',
      description: 'A model or analytics job that reads data and produces scores or insights.',
      icon: 'analyticsModel',
      colour: '#5B5BD6',
      category: 'Compute',
      extends: 'service',
      tags: ['uses-model'],
      defaults: {},
      props: [],
    },
  ],
  propertyExtensions: [
    {
      targets: ['node'],
      props: [
        { key: 'dataClass', label: 'Data class', type: 'enum', options: DATA_CLASSES, default: 'none', hint: 'The most sensitive kind of personal data this block holds.' },
        { key: 'region', label: 'Region', type: 'text', hint: 'Where this block stores and processes its data.' },
        { key: 'encryptedAtRest', label: 'Encrypted at rest', type: 'boolean', default: false, hint: 'The data itself is encrypted, not only the disk it sits on.' },
        {
          key: 'retentionDays',
          label: 'Retention (days)',
          type: 'number',
          min: 1,
          step: 1,
          nullable: true,
          default: null,
          hint: 'How long data is kept before it is deleted. Empty means no period is set.',
        },
        { key: 'deletionSupported', label: 'Deletion supported', type: 'boolean', default: false, hint: "One person's data can be erased on request." },
        { key: 'accessControlled', label: 'Access controlled', type: 'boolean', default: false, hint: 'Only the roles that need it can read the data.' },
        { key: 'auditLogged', label: 'Audit logged', type: 'boolean', default: false, hint: 'Every read is recorded with who made it.' },
        { key: 'thirdParty', label: 'Run by a third party', type: 'boolean', default: false, hint: 'An outside vendor stores or processes the data.' },
      ],
    },
    {
      targets: ['edge'],
      props: [
        {
          key: 'dataCarried',
          label: 'Data carried',
          type: 'multienum',
          options: DATA_CLASSES,
          default: [],
          hint: 'The kinds of data that cross this connection. Left empty, it takes the data class of the block it comes from.',
        },
        { key: 'encryptedInTransit', label: 'Encrypted in transit', type: 'boolean', default: false, hint: 'The connection uses TLS or an equivalent.' },
        { key: 'crossBorder', label: 'Crosses a border', type: 'boolean', default: false, hint: 'Data leaves the country it was collected in.' },
        {
          key: 'consentBasis',
          label: 'Consent basis',
          type: 'enum',
          options: [
            { value: 'consent', label: 'Consent' },
            { value: 'legitimateUse', label: 'Legitimate use' },
            { value: 'other', label: 'Something else' },
            { value: 'unknown', label: 'Not decided' },
          ],
          default: 'unknown',
          hint: 'What allows this use of the data.',
        },
      ],
    },
  ],
  rules,
}
