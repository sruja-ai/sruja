import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { askGithubSignIn, githubSignInIs, isGithubSignInOn } from './githubSignIn.ts'
import { shareFetchIs, shareServiceIs } from './share.ts'

const request = vi.fn<typeof fetch>()
const config = (over = {}) => Response.json({ turnstile: null, maxBytes: 1, days: 30, ...over })

beforeEach(() => {
  githubSignInIs(null)
  shareServiceIs('https://share.example')
  shareFetchIs(request.mockReset())
})

afterEach(() => {
  githubSignInIs(null)
  shareServiceIs(null)
  shareFetchIs(fetch)
})

it('asks once for every caller and keeps the answer', async () => {
  request.mockResolvedValue(config({ githubSignIn: true }))
  expect(isGithubSignInOn()).toBe(false)
  expect(await Promise.all([askGithubSignIn(), askGithubSignIn()])).toEqual([true, true])
  expect(await askGithubSignIn()).toBe(true)
  expect(isGithubSignInOn()).toBe(true)
  expect(request).toHaveBeenCalledOnce()
})

it.each([{}, { githubSignIn: false }, { githubSignIn: 'true' }])('is off for %o', async (over) => {
  request.mockResolvedValue(config(over))
  expect(await askGithubSignIn()).toBe(false)
  expect(await askGithubSignIn()).toBe(false)
  expect(request).toHaveBeenCalledOnce()
})

it('is off while the service cannot be reached, and asks again for the next screen', async () => {
  request.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(config({ githubSignIn: true }))
  expect(await askGithubSignIn()).toBe(false)
  expect(await askGithubSignIn()).toBe(true)
})

it('asks nothing without a share service', async () => {
  shareServiceIs('')
  expect(await askGithubSignIn()).toBe(false)
  expect(request).not.toHaveBeenCalled()
})
