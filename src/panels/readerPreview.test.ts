import { expect, it } from 'vitest'
import { previewReaders } from './readerPreview.ts'

it('previews distinct addresses and excludes existing readers', () => {
  expect(previewReaders(' ANA@team.example, ben@team.example;\n Ben@Team.example   cam@team.example', [{ email: 'ana@team.example' }]))
    .toEqual({ emails: ['ben@team.example', 'cam@team.example'], skipped: 2, invalid: [], overflow: false })
})

it('identifies malformed addresses and warns about exceeding the available slots', () => {
  const readers = Array.from({ length: 99 }, (_, i) => ({ email: 'user' + i + '@team.example' }))
  expect(previewReaders('ana@team.example,ben', readers)).toMatchObject({ invalid: ['ben'], overflow: true })
  expect(previewReaders('ana@team.example,USER1@team.example', readers)).toMatchObject({ skipped: 1, overflow: false })
})

it('identifies the owner and addresses outside the signed-in Workspace before submitting', () => {
  const batch = 'OWNER@team.example another@elsewhere.example member@team.example'
  expect(previewReaders(batch, [], ' Owner@team.example ', 'TEAM.EXAMPLE').invalid)
    .toEqual(['owner@team.example', 'another@elsewhere.example'])
  expect(previewReaders(batch, [], 'owner@team.example', null).invalid).toEqual(['owner@team.example'])
})
