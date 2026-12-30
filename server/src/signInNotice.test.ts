import { afterEach, describe, expect, it, vi } from 'vitest'
import { googleMailer } from './mailer.ts'
import { signInNotice } from './signInNotice.ts'

const { sendMail, createTransport } = vi.hoisted(() => {
  const sendMail = vi.fn()
  return { sendMail, createTransport: vi.fn(() => ({ sendMail })) }
})
vi.mock('nodemailer', () => ({ createTransport }))

const EMAIL = 'ana@mail.example'
const settings = { user: 'owner@mail.example', appPassword: 'abcd efgh ijkl mnop', from: 'accounts@mail.example' }
const at = () => Date.UTC(2026, 11, 27, 16, 5)

afterEach(() => {
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

describe('the email about an added sign-in', () => {
  it('authenticates as the mailbox and sends plain text from its alias over TLS', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    await signInNotice(googleMailer(settings)!, at)(EMAIL, 'GitHub')

    expect(createTransport).toHaveBeenCalledWith({
      host: 'smtp.gmail.com', port: 465, secure: true,
      auth: { user: settings.user, pass: 'abcdefghijklmnop' },
    })
    expect(timeout).toHaveBeenCalledWith(7000)
    expect(sendMail).toHaveBeenCalledExactlyOnceWith({
      from: { name: 'Sruja', address: settings.from },
      to: { name: '', address: EMAIL },
      subject: 'GitHub sign-in was added to your Sruja account',
      text: expect.stringContaining('on 2026-12-27 16:05 UTC'),
      signal: timeout.mock.results[0]!.value,
    })
    expect(sendMail.mock.calls[0]![0].text).not.toMatch(/https?:|abcdefghijklmnop/)
  })

  it('defaults to the signed-in mailbox when there is no alias', async () => {
    await signInNotice(googleMailer({ ...settings, from: '' })!, at)(EMAIL, 'Google')
    expect(sendMail.mock.calls[0]![0].from.address).toBe(settings.user)
  })

  it('keeps SMTP errors private and lets sign-in finish', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    sendMail.mockRejectedValueOnce(new Error(EMAIL + settings.appPassword))
    await expect(signInNotice(googleMailer(settings)!, at)(EMAIL, 'Google')).resolves.toBeUndefined()
    expect(log).toHaveBeenCalledExactlyOnceWith('sign-in notice not sent:', 'Google SMTP delivery failed')
  })

  it('is off without mailbox credentials', () => {
    expect(googleMailer({})).toBeUndefined()
    expect(googleMailer({ ...settings, user: '' })).toBeUndefined()
    expect(googleMailer({ ...settings, appPassword: ' ' })).toBeUndefined()
    expect(createTransport).not.toHaveBeenCalled()
  })
})
