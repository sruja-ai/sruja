import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

const { test } = process.env.VITEST ? await import('vitest') : await import('node:test')

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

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
