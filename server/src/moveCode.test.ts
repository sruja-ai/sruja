import { expect, it } from 'vitest'
import { isConfirmedIn } from './moveCode.ts'

const google = (uid: string) => ({ providerId: 'google.com', uid })
const claims = { hd: 'example.com', hdSub: 'work-sub' }

it.each([
  ['the Google account that confirmed the Workspace', true, { providerData: [google('work-sub')], customClaims: claims }],
  ['another Google account linked since', false, { providerData: [google('home-sub')], customClaims: claims }],
  ['two Google accounts', false, { providerData: [google('work-sub'), google('home-sub')], customClaims: claims }],
  ['a claim from before accounts were recorded', false, { providerData: [google('work-sub')], customClaims: { hd: 'example.com' } }],
  ['another Workspace', false, { providerData: [google('work-sub')], customClaims: { ...claims, hd: 'other.example' } }],
  ['no claims at all', false, { providerData: [google('work-sub')] }],
])('takes an account into a Workspace by %s: %s', (_case, expected, user) => {
  expect(isConfirmedIn('example.com', user)).toBe(expected)
})
