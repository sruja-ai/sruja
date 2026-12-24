import { describe, expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { model, node } from '../testing/fixtures.ts'
import { RESPONSIBILITY_LIMIT, RESPONSIBILITY_TEXT_LIMIT, responsibilitiesOf, responsibilityLines, setResponsibilities } from './responsibilities.ts'
import { buildModelSchema } from './schema.ts'
import { parseModel } from './validate.ts'

const SECURITY = { aspect: 'security', responsible: 'Platform team' }
const COST = { aspect: 'cost', responsible: 'Finance' }

async function opened(responsibilities?: unknown) {
  const read = await parseModel({ ...model([node('svc1', 'service')]), ...(responsibilities === undefined ? {} : { responsibilities }) }, [core])
  if (!read.ok) throw new Error(read.errors.join('\n'))
  return read
}

describe('reading who is responsible from a file', () => {
  it('keeps each entry in order, two for one aspect too, with fields it does not know', async () => {
    const list = [SECURITY, { ...COST, since: '2026' }, { ...SECURITY, responsible: 'Asha' }]
    const { model: read, warnings } = await opened(list)
    expect(read.responsibilities).toEqual(list)
    expect(warnings).toEqual([])
    expect(responsibilityLines(read.responsibilities)).toEqual([
      'Responsible for security: Platform team',
      'Responsible for cost: Finance',
      'Responsible for security: Asha',
    ])
  })

  it('leaves a diagram without the list as it was, byte for byte', async () => {
    const written = JSON.stringify((await opened()).model)
    expect(written).not.toContain('responsibilities')
    const again = await parseModel(JSON.parse(written), [core])
    expect(again.ok && JSON.stringify(again.model)).toBe(written)
  })

  it.each([['text', 'secret-name'], ['an object', { aspect: 'secret-name' }], ['null', null], ['a number', 4]])('opens a file whose list is %s, with a warning that does not repeat it', async (_what, raw) => {
    const { model: read, warnings } = await opened(raw)
    expect('responsibilities' in read).toBe(false)
    expect(warnings).toEqual(['responsibilities: is not a list, so it is left out'])
  })

  it.each([
    ['is text', 'secret-name'],
    ['is null', null],
    ['has no aspect', { responsible: 'secret-name' }],
    ['names nobody', { aspect: 'secret-name' }],
    ['has a blank name', { aspect: 'secret-name', responsible: ' \u200b\n' }],
    ['has a name that is not text', { aspect: 'secret-name', responsible: { name: 'secret-name' } }],
    ['has a name that is too long', { aspect: 'security', responsible: 'secret-name'.repeat(20_000) }],
    ['has an aspect that is too long', { aspect: 'secret-name'.repeat(20), responsible: 'Asha' }],
  ])('leaves out an entry that %s, with a warning that does not repeat it', async (_what, entry) => {
    const { model: read, warnings } = await opened([COST, entry, SECURITY])
    expect(read.responsibilities).toEqual([COST, SECURITY])
    expect(warnings).toEqual([`responsibilities[1]: does not have an aspect and who is responsible, each a text of up to ${RESPONSIBILITY_TEXT_LIMIT} characters, so it is left out`])
  })

  it('says once how many of thousands of entries are left out', async () => {
    const wrong = await opened([SECURITY, ...Array.from({ length: 5000 }, () => ({ aspect: 'secret-name' }))])
    expect(wrong.model.responsibilities).toEqual([SECURITY])
    expect(wrong.warnings).toEqual([expect.stringMatching(/^responsibilities\[1\]: .*, so it is left out, and 4999 more like it$/)])

    const many = await opened(Array.from({ length: 5000 }, (_, at) => ({ aspect: `aspect ${at}`, responsible: 'Asha' })))
    expect(many.model.responsibilities).toHaveLength(RESPONSIBILITY_LIMIT)
    expect(many.warnings).toEqual([`responsibilities: has more than ${RESPONSIBILITY_LIMIT} entries, so the last ${5000 - RESPONSIBILITY_LIMIT} are left out`])
  })

  it('takes a text of just the limit, and puts line breaks and characters that cannot be seen aside', () => {
    const longest = 'x'.repeat(RESPONSIBILITY_TEXT_LIMIT)
    expect(responsibilitiesOf([{ aspect: longest, responsible: longest }])).toEqual([{ aspect: longest, responsible: longest }])
    expect(responsibilitiesOf([{ aspect: ' security\r\nand\u0000privacy ', responsible: 'Platform\u202e team\u2028<b>&"' }])).toEqual([{ aspect: 'security and privacy', responsible: 'Platform team <b>&"' }])
    // The joiners of Indian scripts and of an emoji are part of how a name is written.
    expect(responsibilitiesOf([{ aspect: 'डेटा', responsible: 'क्\u200dष 👩\u200d💻' }])).toEqual([{ aspect: 'डेटा', responsible: 'क्\u200dष 👩\u200d💻' }])
  })
})

describe('changing who is responsible', () => {
  const drawing = model([node('svc1', 'service')])

  it('sets the list, and takes the key away with the last entry', () => {
    const named = setResponsibilities(drawing, [{ aspect: ' security ', responsible: 'Platform team' }])
    expect(named.responsibilities).toEqual([SECURITY])
    expect(JSON.stringify(setResponsibilities(named, []))).toBe(JSON.stringify(drawing))
  })
})

it('describes the list in the schema without refusing a wrong one', () => {
  const { responsibilities } = buildModelSchema([core]).properties
  expect(responsibilities.description).toContain('gives nobody any rights')
  expect(responsibilities).not.toHaveProperty('type')
})
