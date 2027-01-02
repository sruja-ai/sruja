// Local release assets only. No Cloud credentials, production requests or Marketplace writes.
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { Resvg } from '@resvg/resvg-js'
import { chromium } from 'playwright'
import { CHAT_ENDPOINT } from '../server/src/chatReviews.ts'
import { runReviewWalk } from './smoke-slack-notify.mjs'

const out = resolve('local-assets/google-chat-marketplace')
await mkdir(out, { recursive: true })
const save = (name, data) => writeFile(resolve(out, name), data)
const icon = await readFile('public/favicon.svg', 'utf8')
for (const width of [32, 48, 96, 128]) {
  const renderer = new Resvg(icon, { fitTo: { mode: 'width', value: width } })
  await save('icon-' + width + '.png', renderer.render().asPng())
}

const wordmark = await readFile('docs/brand/sruja-logo.svg', 'utf8')
const banner = `<svg xmlns="http://www.w3.org/2000/svg" width="220" height="140">
  <rect width="220" height="140" fill="#f4f4ff"/>
  <path d="M-5 24H56Q68 24 68 12V-6M152 145V128Q152 116 164 116H225" fill="none" stroke="#c9c7fa" stroke-width="3"/>
  <circle cx="34" cy="24" r="5" fill="#f59e0b"/><circle cx="189" cy="116" r="5" fill="#4f46e5"/>
  <g transform="translate(22 37) scale(.59)">${wordmark}</g>
</svg>`
await save('banner.png', new Resvg(banner).render().asPng())

// Merge these fields with existing tester visibility. Never replace a live app's entire configuration.
const fields = {
  displayName: 'Sruja',
  description: 'Review architecture versions in Sruja',
  avatarUri: 'https://app.sruja.ai/apple-touch-icon.png',
  interactiveFeatureConfig: {
    supportsMultiuserSpaces: false,
    connectionConfig: { httpEndpointConfig: { commonUrl: CHAT_ENDPOINT } },
    appCommands: [{ commandType: 'SLASH_COMMAND', commandId: 1, command: '/help', description: 'Learn how to review a version and manage notifications', dialogEnabled: false }],
  },
}
await save('chat-config-fields.json', JSON.stringify(fields, null, 2) + '\n')
const browser = await chromium.launch()
try {
  await runReviewWalk(browser, out)
} finally {
  await browser.close()
}
console.log('Generated Google Chat Marketplace files in', out)
