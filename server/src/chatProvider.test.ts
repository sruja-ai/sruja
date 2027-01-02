import { expect, it, vi } from 'vitest'
import { chatProvider } from './chatProvider.ts'

const { verifyIdToken, getUserByEmail, getAccessToken } = vi.hoisted(() => ({
  verifyIdToken: vi.fn(), getUserByEmail: vi.fn(), getAccessToken: vi.fn(),
}))
vi.mock('firebase-admin/auth', () => ({ getAuth: () => ({ getUserByEmail }) }))
vi.mock('google-auth-library', () => ({
  OAuth2Client: class { verifyIdToken = verifyIdToken },
  GoogleAuth: class { getAccessToken = getAccessToken },
}))

const check = vi.fn(async () => true)
const send = vi.fn<typeof fetch>()
const provider = chatProvider('123', check, undefined, undefined, send)

it('checks the exact URL audience and verified project principal before reading a click', async () => {
  const url = 'https://connect.sruja.ai/chat/interactions'
  expect(await provider.authenticate(new Request(url))).toBe(false)
  const request = new Request(url, { headers: { authorization: 'Bearer test' } })
  verifyIdToken.mockRejectedValueOnce(new Error('invalid'))
  expect(await provider.authenticate(request)).toBe(false)
  expect(verifyIdToken).toHaveBeenCalledWith({ idToken: 'test', audience: url })
  const email = 'service-123@gcp-sa-gsuiteaddons.iam.gserviceaccount.com'
  for (const claims of [{ email }, { email: 'other', email_verified: true }, { email, email_verified: true }]) {
    verifyIdToken.mockResolvedValueOnce({ getPayload: () => claims })
    expect(await provider.authenticate(request)).toBe(claims.email === email && !!claims.email_verified)
  }
})

it('binds only the current internal Google subject and checks the delegated session', async () => {
  const email = 'ben@example.org'
  getUserByEmail.mockResolvedValueOnce({ customClaims: { hd: 'other.org', hdSub: '456' } })
  expect(await provider.account(email, 'example.org')).toBeUndefined()
  getUserByEmail.mockResolvedValue({ uid: 'ben', customClaims: { hd: 'example.org', hdSub: '456' } })
  expect(await provider.account(email, 'example.org', 123)).toEqual({ uid: 'ben', user: 'users/456' })
  expect(check).toHaveBeenCalledWith('ben', email, 123, '456')
  check.mockResolvedValueOnce(false)
  expect(await provider.account(email, 'example.org', 123)).toBeUndefined()
})

it('only posts to the resolved DM, bounds requests and checks the message resource', async () => {
  getAccessToken.mockResolvedValue('fake')
  for (const space of [{ spaceType: 'SPACE', name: 'spaces/public' }, { spaceType: 'DIRECT_MESSAGE', name: 'spaces/../other' }]) {
    send.mockResolvedValueOnce(Response.json(space))
    expect(await provider.direct('users/123')).toBeUndefined()
  }
  send.mockResolvedValueOnce(Response.json({ spaceType: 'DIRECT_MESSAGE', name: 'spaces/private' }))
  expect(await provider.direct('users/123')).toBe('spaces/private')
  expect(send.mock.calls[0]![0]).toBe('https://chat.googleapis.com/v1/spaces:findDirectMessage?name=users%2F123')
  send.mockResolvedValueOnce(Response.json({ name: 'spaces/other/messages/1' }))
  expect(await provider.post('spaces/private', 'claim', {})).toBeUndefined()
  send.mockResolvedValueOnce(Response.json({ name: 'spaces/private/messages/1' }))
  expect(await provider.post('spaces/private', 'claim', {})).toBe('spaces/private/messages/1')
  expect(send).toHaveBeenLastCalledWith('https://chat.googleapis.com/v1/spaces/private/messages?requestId=claim',
    expect.objectContaining({ redirect: 'error', method: 'POST', signal: expect.any(AbortSignal) }))
})
