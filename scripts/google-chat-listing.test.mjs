import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const { test } = process.env.VITEST ? await import('vitest') : await import('node:test')
const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const listing = read('docs/google-chat-marketplace.md')

test('the Marketplace descriptions fit the submission fields', () => {
  const description = title => listing.split(`### ${title} description\n`)[1].split('\n##')[0].trim()
  const short = description('Short')
  const detailed = description('Detailed')
  assert.ok(short.length > 0 && short.length <= 200)
  assert.ok(detailed.length > short.length && detailed.length < 16000)
})

test('the public listing links resolve to static pages and the named sections exist', () => {
  const support = read('public/google-chat.html')
  for (const [field, url] of Object.entries({
    Support: 'https://app.sruja.ai/google-chat.html',
    Setup: 'https://app.sruja.ai/google-chat.html#setup',
    'Admin config': 'https://app.sruja.ai/google-chat.html#admin',
    'Privacy policy': 'https://sruja.ai/privacy.html',
    'Terms of service': 'https://sruja.ai/terms.html',
  })) {
    assert.ok(listing.includes(`| ${field} | ${url} |`), field)
    const { pathname, hash } = new URL(url)
    const page = read('public' + pathname)
    if (hash) assert.ok(page.includes(`id="${hash.slice(1)}"`), field)
  }
  assert.ok(support.includes('href="mailto:support@sruja.ai"'))
  assert.ok(support.includes('href="/privacy.html#google-chat"'))
  assert.ok(read('public/privacy.html').includes('id="google-chat"'))
})
