import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { applyPreviewRule, generatePreviewConfigFile } from './hosting-preview-rule.mjs'
import { requirePublishedCheck } from './published-check.mjs'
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

test('the selected run must have published and still have a usable site artifact', () => {
  const site = { name: 'site', expired: false }
  function check(conclusion, artifacts, stepConclusion = 'success') {
    const steps = [{ name: 'Publish the app and the home page', conclusion: stepConclusion }]
    const responses = {
      'repos/example/repo/actions/runs/42/jobs': [
        { jobs: [{ name: 'check', conclusion: 'success' }] },
        { jobs: [{ name: 'publish-sites', conclusion, steps }] },
      ],
      'repos/example/repo/actions/runs/42/artifacts': [
        { artifacts: [{ name: 'other', expired: false }] },
        { artifacts },
      ],
    }
    requirePublishedCheck('42', 'example/repo', endpoint => responses[endpoint])
  }
  check('success', [site])
  assert.throws(() => check('success', [site], 'skipped'), /Publish the app and the home page" was skipped/)
  assert.throws(() => check('skipped', [site]), /publish-sites was skipped/)
  assert.throws(() => check('failure', [site]), /publish-sites was failure/)
  assert.throws(() => check('success', [{ ...site, expired: true }]), /site artifact missing or expired/)
  assert.throws(() => check('success', []), /site artifact missing or expired/)
})

test('bad GitHub responses identify the run and endpoint', () => {
  const steps = [{ name: 'Publish the app and the home page', conclusion: 'success' }]
  const jobs = [{ name: 'publish-sites', conclusion: 'success', steps }]
  for (const key of ['jobs', 'artifacts']) {
    for (const bad of [() => ({}), () => [{}], () => [{ [key]: null }], () => JSON.parse('invalid'), () => { throw new Error('offline') }]) {
      const readPages = endpoint => endpoint.endsWith('/' + key) ? bad() : [{ jobs }]
      assert.throws(() => requirePublishedCheck('42', 'example/repo', readPages), new RegExp('runs/42/' + key))
    }
  }
})

test('the publish check is mandatory and propagates failure', () => {
  const workflow = read('.github/workflows/rehearse-hosting.yml')
  const expected = [
    'name: Require publish-sites success and an unexpired site artifact',
    '        env:',
    '          GH_TOKEN: ${{ github.token }}',
    '          CHECK_RUN: ${{ steps.check_run.outputs.run_id }}',
    '        run: node scripts/published-check.mjs "$CHECK_RUN"',
  ].join('\n')
  function gate(source) {
    return source.split('\n      - ').find(step => step.includes('run: node scripts/published-check.mjs'))?.trimEnd()
  }
  assert.equal(gate(workflow), expected)
  for (const bypass of ['continue-on-error: true', 'if: false']) {
    assert.notEqual(gate(workflow.replace(expected, expected + '\n        ' + bypass)), expected)
  }
  assert.notEqual(gate(workflow.replace(expected, expected + ' || true')), expected)
})

test('only a manual rehearsal on main can use the website publisher for a preview', () => {
  const workflow = read('.github/workflows/rehearse-hosting.yml')
  const publish = read('.github/workflows/ci.yml').split('\n  publish-sites:')[1].split(/\n  [\w-]+:/)[0]
  const triggers = workflow.split('\non:\n')[1].split(/\n\S/)[0]
  assert.deepEqual(triggers.match(/^  \S.*$/gm), ['  workflow_dispatch:'])
  assert.match(workflow, /^    if: github\.ref == 'refs\/heads\/main'$/m)
  assert.match(workflow, /^    environment: app-hosting$/m)
  assert.deepEqual(workflow.match(/^ *permissions:.*$/gm), ['    permissions:'])
  assert.match(workflow, /^    permissions:\n      actions: read\n      contents: read\n      id-token: write\n    runs-on:/m)
  assert.match(workflow, /gh run list .*--workflow ci\.yml --branch main --event push/)
  assert.match(workflow, /--status success --limit 1 --json databaseId,headSha/)
  assert.match(workflow, /"\$head_sha" != "\$GITHUB_SHA"[^]*?exit 1[^]*?uses: actions\/checkout/)
  assert.match(workflow, /\/scripts\/published-check\.mjs[^]*?CHECK_RUN: \$\{\{ steps\.check_run\.outputs\.run_id \}\}\n        run: node scripts\/published-check\.mjs "\$CHECK_RUN"[^]*?uses: actions\/download-artifact/)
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
  // Count CLI commands separately from the download, checksum and chmod.
  const invocations = workflow.split('\n').filter(line =>
    /\bfirebase["']?\s/.test(line) && !/^\s*(curl|chmod|echo) /.test(line))
  assert.equal(invocations.length, 1)
  assert.equal(invocations[0].trim(), [
    '"$RUNNER_TEMP/firebase" --config "$RUNNER_TEMP/firebase.preview.json"',
    'hosting:channel:deploy "$CHANNEL" --project "$PROJECT" --non-interactive --no-authorized-domains',
    '2>&1 | tee "$RUNNER_TEMP/preview-deploy.log"',
  ].join(' '))
  assert.deepEqual(workflow.match(/hosting:[\w:-]+/g), ['hosting:channel:deploy'])
  assert.doesNotMatch(workflow, /:live\b/i)
  assert.doesNotMatch(workflow, /PUBLISH_TO_FIREBASE|\bdeploy\s+--only\s+hosting|(?:^|\s)deploy(?:\s|$)/m)
})

test('preview verification rejects stale assets and marketing 404s on service routes', async () => {
  let broken = false
  let rule = false
  let enabled = false
  let probes = 0
  const serve = preview => {
    const server = createServer((req, res) => {
      if (req.url.startsWith('/d/')) {
        probes++
        const json = req.method === 'OPTIONS' || req.url.endsWith('/card.png')
        if (enabled && req.method === 'OPTIONS') return res.writeHead(204).end()
        if (broken || !preview || !rule) return res.writeHead(404, { 'Content-Type': 'text/html' }).end('Nothing at this address')
        res.writeHead(404, { 'Content-Type': json ? 'application/json' : 'text/html', 'X-Robots-Tag': 'noindex' })
        return res.end(json ? '{"error":"unknown"}' : 'This public page is not available. Ask the sender for a current link.')
      }
      if (req.url === '/features') return res.writeHead(301, { Location: '/features/' }).end()
      if (broken && preview) {
        res.setHeader('Content-Security-Policy', 'changed')
        res.setHeader('X-Content-Type-Options', 'nosniff')
        res.setHeader('Referrer-Policy', 'no-referrer')
      }
      if (req.url === '/nonexistent-xyz-1491/') return res.writeHead(404).end(broken && preview ? 'generic' : 'custom')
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
    assert.equal(probes, 2)
    rule = true
    assert.equal((await verify(false)).ok, false)
    assert.deepEqual((await verify(true)).failures, [])
    assert.equal(probes, 7)
    enabled = true
    assert.match((await verify(true)).failures[0], /SHOWCASE off/)
    enabled = false
    broken = true
    const result = await verify(true)
    assert.equal(result.ok, false)
    assert.equal(result.failures.length, 6)
    assert.match(result.failures[0], /^\/: content-security-policy differs.*x-content-type-options differs.*referrer-policy differs/)
    assert.match(result.failures[1], /home\.css: body hash.*content-security-policy differs/)
    assert.match(result.failures[2], /nonexistent-xyz-1491\/: body hash/)
  } finally {
    live.close()
    preview.close()
  }
})
