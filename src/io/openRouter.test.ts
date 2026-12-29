import { afterEach, describe, expect, it, vi } from 'vitest'
import { edge, model, node } from '../testing/fixtures.ts'
import { firebaseAuth, firebaseAuthIs } from './firebaseAuth.ts'
import { accountChange, ask, connect, connected, disconnect, validModel } from './openRouter.ts'
import { openRouterPreview } from './openRouterPreview.ts'

const origin = 'https://app.example'
const credential = 'mock-private-key'

function setup() {
  const close = vi.fn()
  const replace = vi.fn()
  const popup = { close, location: { replace }, opener: {} }
  const page = Object.assign(new EventTarget(), { top: {} as unknown, open: vi.fn(() => popup), BroadcastChannel: true, isSecureContext: true })
  page.top = page
  const location = new URL(origin + '/folder/index.html?sensitive=yes#fragment')
  vi.stubGlobal('window', page)
  vi.stubGlobal('location', location)
  const receiver: { onmessage?: (event: unknown) => void } = {}
  vi.stubGlobal('BroadcastChannel', class {
    set onmessage(listener: (event: unknown) => void) { receiver.onmessage = listener }
    close = vi.fn()
  })
  const post = vi.fn().mockResolvedValue(Response.json({ key: credential }))
  vi.stubGlobal('fetch', post)
  const controller = new AbortController()
  const start = async () => {
    const pending = connect(controller.signal)
    await vi.waitFor(() => expect(replace).toHaveBeenCalled())
    const url = new URL(replace.mock.calls[0]![0])
    const state = url.searchParams.get('state')
    const message = (code: unknown, returned = state, source = origin) => receiver.onmessage!({ origin: source, data: { state: returned, code } })
    return { pending, url, message, state }
  }
  return { page, popup, post, controller, start }
}

afterEach(() => {
  disconnect()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('browser OpenRouter', () => {
  it('exchanges exactly one matching code and keeps the verifier out of navigation', async () => {
    const { start, post, page, popup } = setup()
    const { pending, message, url, state } = await start()
    expect(url.origin + url.pathname).toBe('https://openrouter.ai/auth')
    expect(url.searchParams.get('callback_url')).toBe(origin + '/folder/openrouter/callback.html')
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    expect(url.searchParams.get('code_challenge')).toHaveLength(43)
    expect(state).toHaveLength(43)
    expect(popup.opener).toBeNull()
    message('wrong', state, 'https://wrong.example')
    message('wrong', 'wrong-state')
    message('  ')
    message(null)
    await Promise.resolve()
    expect(post).not.toHaveBeenCalled()
    message('right')
    message('repeat')
    await pending
    expect(popup.close).toHaveBeenCalledOnce()
    expect(post).toHaveBeenCalledOnce()
    expect(post).toHaveBeenCalledWith('https://openrouter.ai/api/v1/auth/keys', expect.objectContaining({
      credentials: 'omit', redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer',
    }))
    const exchange = JSON.parse(post.mock.calls[0]![1].body)
    expect(exchange).toMatchObject({ code: 'right', code_challenge_method: 'S256' })
    expect(exchange.code_verifier).toHaveLength(43)
    expect(url.href).not.toContain(exchange.code_verifier)
    expect(connected()).toBe(true)
    page.dispatchEvent(new Event('pagehide'))
    expect(connected()).toBe(false)
  })

  it('refuses a blocked popup, non-secure context or frame', async () => {
    const { page, post, controller } = setup()
    page.open.mockReturnValueOnce(null as never)
    await expect(connect(controller.signal)).rejects.toThrow('popup')
    page.isSecureContext = false
    await expect(connect(controller.signal)).rejects.toThrow('unsupported')
    page.isSecureContext = true
    page.top = {}
    await expect(connect(controller.signal)).rejects.toThrow('unsupported')
    expect(post).not.toHaveBeenCalled()
  })

  it('stops a pending popup or a late exchange without connecting', async () => {
    const first = setup()
    const auth = await first.start()
    first.controller.abort()
    await expect(auth.pending).rejects.toThrow()
    expect(first.popup.close).toHaveBeenCalled()
    expect(first.post).not.toHaveBeenCalled()

    const second = setup()
    const exchange = await second.start()
    second.post.mockImplementation(() => {
      second.controller.abort()
      return Response.json({ key: credential })
    })
    exchange.message('code')
    await expect(exchange.pending).rejects.toThrow()
    expect(connected()).toBe(false)
  })

  it('forgets billing access on sign-out and switches, including changes while authorizing', async () => {
    const original = firebaseAuth()
    const switchTo = (uid: string | null) => firebaseAuthIs({
      ...original, current: () => uid ? { uid, hd: null, email: null } : null,
    })
    try {
      switchTo('one')
      const first = setup()
      const pending = await first.start()
      const before = accountChange()
      switchTo('two')
      expect(before.aborted).toBe(true)
      pending.message('late')
      await expect(pending.pending).rejects.toThrow()
      expect(first.post).not.toHaveBeenCalled()

      const second = setup()
      const login = await second.start()
      login.message('code')
      await login.pending
      switchTo('two')
      expect(connected()).toBe(true)
      const signal = accountChange()
      const question = ask('example/name', 'question', 'preview', second.controller.signal)
      switchTo(null)
      expect(signal.aborted).toBe(true)
      expect(second.post.mock.calls[1]![1].signal.aborted).toBe(true)
      expect(connected()).toBe(false)
      await expect(question).rejects.toThrow()
      await expect(ask('example/name', 'question', 'preview', second.controller.signal)).rejects.toThrow('invalid')
      expect(second.post).toHaveBeenCalledTimes(2)
    } finally {
      firebaseAuthIs(original)
    }
  })

  it('rejects a malformed exchange without surfacing a raw provider response', async () => {
    const { post, start } = setup()
    const auth = await start()
    post.mockResolvedValueOnce(Response.json({ key: 'wrong key' }))
    auth.message('code')
    await expect(auth.pending).rejects.toThrow('authorization')
    expect(connected()).toBe(false)
  })

  it('sends a single bounded request, checks status and discards expired keys', async () => {
    const { post, start, controller } = setup()
    const send = () => ask('example/test:free', 'What could fail?', 'Preview', controller.signal)
    await expect(send()).rejects.toThrow('invalid')
    const auth = await start()
    auth.message('code')
    await auth.pending
    post.mockResolvedValueOnce(Response.json({ choices: [{ message: { content: '  Answer.  ' } }] }))
    await expect(send()).resolves.toBe('Answer.')
    const [address, options] = post.mock.calls[1]!
    expect(address).toBe('https://openrouter.ai/api/v1/chat/completions')
    expect(options.headers.Authorization).toBe('Bearer ' + credential)
    expect(options.body).not.toContain(credential)
    expect(JSON.parse(options.body)).toMatchObject({ model: 'example/test:free', max_tokens: 800, provider: { data_collection: 'deny' } })
    post.mockResolvedValueOnce(Response.json({ choices: [{ message: { content: credential } }] }))
    await expect(send()).rejects.toThrow('response')
    post.mockResolvedValueOnce(new Response(credential, { status: 402 }))
    await expect(send()).rejects.toThrow('credits')
    post.mockResolvedValueOnce(new Response(credential, { status: 401 }))
    await expect(send()).rejects.toThrow('request')
    expect(connected()).toBe(false)
    await expect(send()).rejects.toThrow('invalid')
    expect(post).toHaveBeenCalledTimes(5)
  })

  it('accepts only a model ID', () => {
    expect(validModel('example/name-v2.5:free')).toBe(true)
    expect(validModel('https://example/host')).toBe(false)
    expect(validModel('example/name?key=secret')).toBe(false)
    expect(validModel('example/name:online')).toBe(false)
    expect(validModel('example/' + 'a'.repeat(151))).toBe(false)
  })
})

it('previews only bounded block names, types and directed visible endpoints', () => {
  const diagram = model([
    { ...node('private-id', 'service', { owner: 'secret' }), name: 'Orders', notes: 'private note' },
    node('Ledger', 'database'), node('private', 'note'), node('group', 'group'),
  ], [edge('private-id', 'Ledger', { url: 'secret' }), edge('private', 'Ledger')])
  expect(openRouterPreview(diagram)).toEqual({ text: '1. "Orders" ("service")\n2. "Ledger" ("database")\n1 → 2', partial: false })
  const large = model(Array.from({ length: 31 }, (_, i) => node('x'.repeat(150) + i, 'service')))
  expect(openRouterPreview(large).partial).toBe(true)
  expect(openRouterPreview(large).text.split('\n')).toHaveLength(30)
})
