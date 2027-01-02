import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

const { test } = process.env.VITEST ? await import('vitest') : await import('node:test')

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('the connector site forwards only Google Chat interactions, Slack callbacks, signed events and MCP client routes', () => {
  const { hosting } = JSON.parse(read('server/infra/connect-hosting/firebase.json'))
  assert.equal(hosting.site, 'sruja-connect')
  const paths = [
    '/slack/callback', '/slack/interactions', '/chat/interactions', '/slack/events', '/mcp', '/mcp/authorize', '/mcp/register', '/mcp/token',
    '/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp',
    '/.well-known/oauth-authorization-server',
  ]
  assert.deepEqual(hosting.rewrites, paths.map(source => ({ source, run: { serviceId: 'sruja-share', region: 'asia-south1' } })))
  const headers = hosting.headers.find(rule => rule.source === '**').headers
  assert.equal(headers.find(h => h.key === 'Cache-Control').value, 'no-store')
  assert.equal(headers.find(h => h.key === 'Referrer-Policy').value, 'no-referrer')
})

test('the security policy of the app allows the inline script of index.html, and no other', () => {
  const app = JSON.parse(read('firebase.json')).hosting.find((site) => site.site === 'sruja-app')
  const policy = app.headers.flatMap((rule) => rule.headers).find((header) => header.key === 'Content-Security-Policy').value
  const scripts = policy.split('; ').find((directive) => directive.startsWith('script-src '))
  const allowed = scripts.match(/'sha256-[^']+'/g)
  const inline = [...read('index.html').matchAll(/<script>([\s\S]*?)<\/script>/gi)]
    .map(([, code]) => `'sha256-${createHash('sha256').update(code).digest('base64')}'`)
  // A changed script is refused by browsers until its new hash is in firebase.json.
  assert.deepEqual(allowed, inline)
  assert.ok(!scripts.includes("'unsafe-inline'"))
})

test('the security policy of the app lets it compile the schema of a saved diagram', () => {
  const app = JSON.parse(read('firebase.json')).hosting.find((site) => site.site === 'sruja-app')
  const policy = app.headers.flatMap((rule) => rule.headers).find((header) => header.key === 'Content-Security-Policy').value
  // Ajv compiles with eval, for whichever packs are active. Without this, opening the app again with a diagram fails.
  assert.match(policy, /script-src [^;]*'unsafe-eval'/)
})

test('the security policy of the home page lets the stars request through', () => {
  const home = JSON.parse(read('firebase.json')).hosting.find((site) => site.site === 'sruja-home')
  const policy = home.headers.flatMap((rule) => rule.headers).find((header) => header.key === 'Content-Security-Policy').value
  const connect = policy.split('; ').find((directive) => directive.startsWith('connect-src '))
  // The count of GitHub stars is the one cross-origin request home.js makes; a policy without it
  // keeps every visitor on the fallback link, and only the browser console ever says why.
  assert.match(read('site/home.js'), /fetch\('https:\/\/api\.github\.com/)
  assert.match(connect, /https:\/\/api\.github\.com/)
})
