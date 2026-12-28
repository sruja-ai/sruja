import { describe, expect, it, vi } from 'vitest'
import { meSession } from './routes/session.ts'
import { joinGithub, type SessionDeps } from './session.ts'

const EMAIL = 'ana@mail.example'
const google = { providerId: 'google.com', uid: 'g', email: EMAIL }
const person = { uid: 'user-1', email: EMAIL, emailVerified: true, providerData: [google] }
type Found = Awaited<ReturnType<NonNullable<SessionDeps['joining']>['findByEmail']>>

function world(found: Found, github: { id: string; email: string | null } | null = { id: '42', email: EMAIL }) {
  const linkGithub = vi.fn(async () => {})
  const findByEmail = vi.fn(async () => found)
  const verifyGithub = vi.fn(async () => github)
  const noticeSignInAdded = vi.fn(async () => {})
  const unused = async () => { throw new Error('not asked here') }
  const deps: SessionDeps = { verifyFirebase: unused, verifyGoogle: unused, findUser: unused, setCustomClaims: unused, verifyGithub, joining: { findByEmail, linkGithub }, noticeSignInAdded }
  return { deps, noticeSignInAdded, linkGithub, findByEmail, verifyGithub }
}

describe('joining a GitHub sign-in to the Google user with the same address', () => {
  it('links the GitHub account when both have verified the address', async () => {
    const { deps, linkGithub, findByEmail } = world({ ...person, email: 'Ana@Mail.example' })
    expect(await joinGithub('token', deps)).toEqual({ ok: true })
    expect(findByEmail).toHaveBeenCalledExactlyOnceWith(EMAIL)
    expect(linkGithub).toHaveBeenCalledExactlyOnceWith('user-1', '42')
  })

  it('tells the owner once the account is linked, and not when linking fails', async () => {
    const { deps, linkGithub, noticeSignInAdded } = world(person)
    await joinGithub('token', deps)
    expect(noticeSignInAdded).toHaveBeenCalledExactlyOnceWith(EMAIL, 'GitHub')
    linkGithub.mockRejectedValueOnce(new Error('Firebase'))
    await expect(joinGithub('token', deps)).rejects.toThrow()
    expect(noticeSignInAdded).toHaveBeenCalledOnce()
  })

  it('answers before the app gives up when the email hangs', async () => {
    vi.useFakeTimers()
    try {
      const { deps, noticeSignInAdded, verifyGithub } = world(person)
      noticeSignInAdded.mockReturnValueOnce(new Promise(() => {}))
      verifyGithub.mockImplementationOnce(async () => {
        vi.advanceTimersByTime(8000)
        return { id: '42', email: EMAIL }
      })
      let answered: unknown
      void joinGithub('token', deps).then((answer) => { answered = answer })
      await vi.advanceTimersByTimeAsync(600)
      expect(answered).toEqual({ ok: true })
    } finally {
      vi.useRealTimers()
    }
  })

  it('links nothing twice', async () => {
    const { deps, linkGithub, noticeSignInAdded } = world({ ...person, providerData: [google, { providerId: 'github.com', uid: '42' }] })
    expect(await joinGithub('token', deps)).toEqual({ ok: true })
    expect(linkGithub).not.toHaveBeenCalled()
    expect(noticeSignInAdded).not.toHaveBeenCalled()
  })

  it.each<[string, Found]>([
    ['nobody has the address', null],
    ['Firebase has not verified it', { ...person, emailVerified: false }],
    ['the user has another address', { ...person, email: 'other@mail.example' }],
    ['the user does not sign in with Google', { ...person, providerData: [{ ...google, providerId: 'password' }] }],
    ['the Google account has another address', { ...person, providerData: [{ ...google, email: 'other@mail.example' }] }],
    ['the user has two Google accounts', { ...person, providerData: [google, { ...google, uid: 'h' }] }],
    ['another GitHub account is linked', { ...person, providerData: [google, { providerId: 'github.com', uid: '7' }] }],
  ])('refuses when %s', async (_label, found) => {
    const { deps, linkGithub, noticeSignInAdded } = world(found)
    expect(await joinGithub('token', deps)).toEqual({ ok: false, error: 'word' })
    expect(linkGithub).not.toHaveBeenCalled()
    expect(noticeSignInAdded).not.toHaveBeenCalled()
  })

  it.each([
    ['a token GitHub does not accept', null, 'word'],
    ['an account without a verified primary address', { id: '42', email: null }, 'email'],
  ] as const)('refuses %s before it looks for a user', async (_label, github, error) => {
    const { deps, findByEmail } = world(person, github)
    expect(await joinGithub('token', deps)).toEqual({ ok: false, error })
    expect(findByEmail).not.toHaveBeenCalled()
  })

  it('refuses where the service cannot tell which app a token is for', async () => {
    const { deps, verifyGithub } = world(person)
    expect(await joinGithub('token', { ...deps, joining: undefined })).toEqual({ ok: false, error: 'word' })
    expect(verifyGithub).not.toHaveBeenCalled()
  })
})

describe('the session post without a Firebase user', () => {
  async function post(success: boolean) {
    const { deps, verifyGithub, linkGithub } = world(person)
    const limit = vi.fn(async (_options: { key: string }) => ({ success }))
    const answer = { statusCode: 0, body: '', setHeader: () => {}, end(body = '') { this.body = body } }
    const request = new Request('https://share.example/me/session', { method: 'POST', body: JSON.stringify({ githubAccessToken: 'token' }) })
    await meSession(request, answer, { UPLOADS: { limit } } as unknown as Parameters<typeof meSession>[2], deps, '203.0.113.7')
    return { answer, limit, verifyGithub, linkGithub }
  }

  it('joins the accounts and says so', async () => {
    const { answer, limit, linkGithub } = await post(true)
    expect([answer.statusCode, answer.body]).toEqual([200, '{"joined":true}'])
    expect(limit).toHaveBeenCalledExactlyOnceWith({ key: 'github-join:203.0.113.7' })
    expect(linkGithub).toHaveBeenCalledOnce()
  })

  it('stops an address that tries too often before GitHub is asked', async () => {
    const { answer, verifyGithub } = await post(false)
    expect([answer.statusCode, answer.body]).toEqual([429, '{"error":"often"}'])
    expect(verifyGithub).not.toHaveBeenCalled()
  })
})
