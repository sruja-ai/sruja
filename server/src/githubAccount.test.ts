import { describe, expect, it, vi } from 'vitest'
import { readGithubAccount } from './githubAccount.ts'

const primary = { email: 'Ana@Mail.example', primary: true, verified: true }

function github(user: unknown, emails: unknown, status = 200) {
  return vi.fn(async (url: string | URL | Request) =>
    new Response(JSON.stringify(String(url).endsWith('/emails') ? emails : user), { status })) as unknown as typeof fetch
}

describe('reading the account behind a GitHub token', () => {
  it('returns the numeric ID and the verified primary address', async () => {
    const ask = github({ id: 42, login: 'ana', email: 'shown@profile.example' }, [{ email: 'old@mail.example', primary: false, verified: true }, primary])
    expect(await readGithubAccount('token', '', ask)).toEqual({ id: '42', email: 'ana@mail.example' })
    expect(ask).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['unverified primary', [{ ...primary, verified: false }, { email: 'other@mail.example', primary: false, verified: true }]],
    ['stand-in address', [{ ...primary, email: '42+ana@users.noreply.github.com' }]],
    ['no primary', [{ ...primary, primary: false }]],
    ['no address', []],
  ])('returns no address for %s', async (_label, emails) => {
    expect(await readGithubAccount('token', '', github({ id: 42 }, emails))).toEqual({ id: '42', email: null })
  })

  it.each([
    ['a refused token', github({ id: 42 }, [primary], 401)],
    ['no ID', github({}, [primary])],
    ['an ID that is text', github({ id: '42' }, [primary])],
    ['addresses that are not a list', github({ id: 42 }, { message: 'Not allowed' })],
    ['no answer', vi.fn(async () => { throw new Error('offline') }) as unknown as typeof fetch],
  ])('returns nothing for %s', async (_label, ask) => {
    expect(await readGithubAccount('token', '', ask)).toBeNull()
  })

  it.each([
    ['Sruja', { 'X-OAuth-Client-Id': 'sruja' }, '42'],
    ['another app', { 'X-OAuth-Client-Id': 'other' }, undefined],
    ['no app that GitHub names', {}, undefined],
  ])('reads a token given to %s only when it is the app asked for', async (_label, headers, id) => {
    const ask = vi.fn(async (url: string | URL | Request) => Response.json(String(url).endsWith('/emails') ? [primary] : { id: 42 }, { headers })) as unknown as typeof fetch
    expect((await readGithubAccount('token', 'sruja', ask))?.id).toBe(id)
  })
})
