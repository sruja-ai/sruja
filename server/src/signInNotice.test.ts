import { afterEach, describe, expect, it, vi } from 'vitest'
import { brevoMailer } from './mailer.ts'
import { signInNotice } from './signInNotice.ts'

const EMAIL = 'ana@mail.example'
const settings = { apiKey: 'key', from: 'accounts@mail.example' }
const at = () => Date.UTC(2026, 11, 27, 16, 5)

afterEach(() => vi.restoreAllMocks())

describe('the email about an added sign-in', () => {
  it('goes to Brevo as plain text, with the key only in its header', async () => {
    const post = vi.fn(async (_url: string, _init: RequestInit) => new Response('{}', { status: 201 }))
    await signInNotice(brevoMailer(settings, post)!, at)(EMAIL, 'GitHub')

    const [url, init] = post.mock.calls[0]!
    expect(url).toBe('https://api.brevo.com/v3/smtp/email')
    expect(init).toMatchObject({ method: 'POST', redirect: 'manual', headers: { 'api-key': 'key' } })
    const body = JSON.parse(init.body as string) as Record<string, unknown>
    expect(Object.keys(body).toSorted()).toEqual(['sender', 'subject', 'textContent', 'to'])
    expect(body).toMatchObject({ to: [{ email: EMAIL }], sender: { email: settings.from }, subject: 'GitHub sign-in was added to your Sruja account' })
    expect(body.textContent).toContain('on 2026-12-27 16:05 UTC')
    expect(body.textContent).not.toMatch(/https?:/)
    expect(init.body).not.toContain('"key"')
  })

  it.each([
    ['a refusal that repeats the address', async () => new Response(EMAIL, { status: 400 })],
    ['a redirect', async () => new Response(null, { status: 302 })],
    ['no answer', async () => { throw new TypeError(EMAIL) }],
  ])('does not fail the sign-in on %s, and logs no address', async (_label, post) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(signInNotice(brevoMailer(settings, post)!, at)(EMAIL, 'Google')).resolves.toBeUndefined()
    expect(log).toHaveBeenCalledOnce()
    expect(JSON.stringify(log.mock.calls)).not.toContain(EMAIL)
  })

  it('is off without a key or a sender', () => {
    expect(brevoMailer({ ...settings, apiKey: '' })).toBeUndefined()
    expect(brevoMailer({ ...settings, from: '' })).toBeUndefined()
  })
})
