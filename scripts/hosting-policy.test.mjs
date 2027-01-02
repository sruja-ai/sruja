import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { applyPreviewRule, generatePreviewConfigFile } from './hosting-preview-rule.mjs'
import { verifyHostingPreview } from './verify-hosting-preview.mjs'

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

test('preview adds only the connector service rewrite to the home site and can revert it alone', () => {
  const raw = read('firebase.json')
  const expected = JSON.parse(raw)
  const home = expected.hosting.find(site => site.site === 'sruja-home')
  const rule = { source: '/d/**', run: { serviceId: 'sruja-share', region: 'asia-south1' } }
  assert.deepEqual(rule.run, JSON.parse(read('server/infra/connect-hosting/firebase.json')).hosting.rewrites[0].run)
  home.rewrites = [rule]
  const dir = mkdtempSync(join(tmpdir(), 'hosting-preview-'))
  try {
    const outputPath = join(dir, 'firebase.preview.json')
    generatePreviewConfigFile({ outputPath, withRule: true })
    const result = JSON.parse(readFileSync(outputPath, 'utf8'))
    assert.deepEqual(result, expected)
    assert.equal(result.hosting.find(site => site.site === 'sruja-app').rewrites, undefined)
    generatePreviewConfigFile({ outputPath })
    assert.equal(readFileSync(outputPath, 'utf8'), raw)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('retire both rehearsal modes when any site already forwards /d/**', () => {
  for (const site of ['sruja-app', 'sruja-home']) {
    const input = JSON.parse(read('firebase.json'))
    input.hosting.find(entry => entry.site === site).rewrites = [{ source: '/d/**' }]
    for (const withRule of [true, false]) {
      assert.throws(() => applyPreviewRule(input, { withRule }), /already contains a rewrite/)
    }
  }
})

test('only a manual rehearsal on main can use the website publisher for a preview', () => {
  const workflow = read('.github/workflows/rehearse-hosting.yml')
  const publish = read('.github/workflows/ci.yml').split('\n  publish-sites:')[1].split(/\n  [\w-]+:/)[0]
  const triggers = workflow.split('\non:\n')[1].split(/\n\S/)[0]
  assert.deepEqual(triggers.match(/^  \S.*$/gm), ['  workflow_dispatch:'])
  assert.match(workflow, /^    if: github\.ref == 'refs\/heads\/main'$/m)
  assert.match(workflow, /^    environment: app-hosting$/m)
  assert.match(workflow, /^permissions:\n  actions: read\n  contents: read\n  id-token: write\n\n/m)
  for (const key of ['FIREBASE_TOOLS_VERSION', 'FIREBASE_TOOLS_SHA256']) {
    const setting = new RegExp(key + ': (\\S+)')
    assert.equal(workflow.match(setting)[1], publish.match(setting)[1])
  }
  for (const value of ['secrets.APP_PUBLISHER_IDENTITY_PROVIDER', 'secrets.APP_PUBLISHER_SERVICE_ACCOUNT', 'vars.GCP_PROJECT_ID']) {
    assert.ok(publish.includes(value) && workflow.includes(value))
  }
  const actions = workflow.match(/uses: .+/g)
  assert.equal(actions.length, 3)
  for (const action of actions) {
    assert.match(action, /@[a-f0-9]{40} # v[\d.]+$/)
    assert.ok(publish.includes(action))
  }
  assert.ok(workflow.includes("inputs.with_rule && '--rule'"))
  assert.ok(workflow.includes("!inputs.with_rule && '--no-rule'"))
  assert.match(workflow, /mv dist dist-home "\$RUNNER_TEMP\/"/)
  assert.match(workflow, /"\$CHANNEL" == live/)
  assert.match(workflow, /hosting:channel:deploy "\$CHANNEL" --project "\$PROJECT" --non-interactive/)
  assert.doesNotMatch(workflow, /PUBLISH_TO_FIREBASE|\bdeploy\s+--only\s+hosting|(?:^|\s)deploy(?:\s|$)/m)
})

test('preview verification rejects stale assets and marketing 404s on service routes', async () => {
  let broken = false
  let probes = 0
  const serve = preview => {
    const server = createServer((req, res) => {
      if (req.url.startsWith('/d/')) {
        probes++
        const json = req.method === 'OPTIONS' || req.url.endsWith('/card.png')
        if (broken || !preview) return res.writeHead(404, { 'Content-Type': 'text/html' }).end('Nothing at this address')
        res.writeHead(404, { 'Content-Type': json ? 'application/json' : 'text/html', 'X-Robots-Tag': 'noindex' })
        return res.end(json ? '{"error":"unknown"}' : 'This public page is not available. Ask the sender for a current link.')
      }
      if (req.url === '/features') return res.writeHead(301, { Location: '/features/' }).end()
      res.end(broken && preview && req.url === '/home.css' ? 'stale' : 'same')
    })
    return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)))
  }
  const live = await serve(false)
  const preview = await serve(true)
  const origin = server => 'http://127.0.0.1:' + server.address().port
  const verify = checkRule => verifyHostingPreview({
    liveOrigin: origin(live), previewOrigin: origin(preview), checkRule, log: () => {},
  })
  try {
    assert.equal((await verify(false)).ok, true)
    assert.equal(probes, 0)
    assert.deepEqual((await verify(true)).failures, [])
    assert.equal(probes, 3)
    broken = true
    const result = await verify(true)
    assert.equal(result.ok, false)
    assert.equal(result.failures.length, 4)
    assert.match(result.failures[0], /home\.css: body hash/)
  } finally {
    live.close()
    preview.close()
  }
})
