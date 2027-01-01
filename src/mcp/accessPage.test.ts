import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { firebaseAuth, firebaseAuthIs } from '../io/firebaseAuth.ts'
import { shareServiceIs } from '../io/shareRequest.ts'
import { McpAccess } from './McpAccess.tsx'

const signIn = firebaseAuth()
const id = 'a'.repeat(43)
const page = (request: string | null) => renderToStaticMarkup(createElement(McpAccess, { request, open: vi.fn() }))
const approval = String(new URLSearchParams({ redirect_uri: 'https://claude.ai/api/mcp/auth_callback', state: 'state', scope: 'diagram:read' }))

afterEach(() => {
  shareServiceIs(null)
  firebaseAuthIs(signIn)
})

it.each(['draft=1&', 'temporary=1&', 'draft=' + id + '&', ''])('asks for approval when a connection request starts with "%s"', extra => {
  shareServiceIs('https://share.example')
  expect(page(extra + approval)).toContain('Connect Claude to Sruja?')
})

it('explains a damaged review link but not an embedded page', () => {
  shareServiceIs('https://share.example')
  expect(page('temporary=' + id + '.')).toContain('Review your temporary draft')
  expect(page('temporary=short')).toContain('Review link incomplete')
  expect(page(null)).toContain('embedded in another page')
})

it.each(['draft=', 'temporary='])('says the service is unavailable for a sound %s link when sharing is off', kind => {
  shareServiceIs('')
  expect(page(kind + id)).toContain('Remote connections are unavailable')
})

it('says a private draft is unavailable when sign-in is off', () => {
  firebaseAuthIs({ ...signIn, available: false })
  shareServiceIs('https://share.example')
  expect(page('draft=' + id)).toContain('Remote connections are unavailable')
})

it('names the assistant only by where the approval goes', () => {
  shareServiceIs('https://share.example')
  const to = (redirect_uri: string) => page(String(new URLSearchParams({ redirect_uri, state: 'state', scope: 'diagram:read' })))
  expect(to('https://chatgpt.com/connector_platform_oauth_redirect')).toContain('Connect ChatGPT to Sruja?')
  const local = to('http://localhost:1280/callback')
  expect(local).toContain('Connect a tool to Sruja?')
  expect(local).toContain('http://localhost:1280/callback')
  expect(local).toContain('can’t verify which tool asked')
})

it('offers only what the connection request asked for and keeps the full terms on the page', () => {
  shareServiceIs('https://share.example')
  const readOnly = page(approval)
  expect(readOnly).toContain('Reads only what you choose')
  expect(readOnly).not.toContain('private drafts')
  expect(readOnly).toContain('each connection’s ID, source ID, destination ID and label')
  expect(readOnly).toContain('It ends sooner if you publish a new version')
})

it('does not promise changes to a diagram when the request cannot read one', () => {
  shareServiceIs('https://share.example')
  const draftsOnly = page(approval.replace('diagram%3Aread', 'draft%3Acreate'))
  expect(draftsOnly).toContain('Creates private drafts, if you allow it')
  expect(draftsOnly).not.toContain('Reads only')
  expect(draftsOnly).not.toContain('primary diagram')
})

it('leaves sign-in alone on pages that do not use it', () => {
  shareServiceIs('https://share.example')
  const current = vi.fn(() => null)
  firebaseAuthIs({ ...signIn, available: true, current })
  current.mockClear()
  for (const request of ['setup', 'draft=short', null]) page(request)
  expect(current).not.toHaveBeenCalled()
  page(approval)
  expect(current).toHaveBeenCalled()
})
