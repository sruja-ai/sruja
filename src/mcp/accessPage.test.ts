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
  expect(page(extra + approval)).toContain('Connect a tool to Sruja?')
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
