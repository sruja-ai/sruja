import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { slackAuthorizeUrl } from '../server/src/slackProvider.ts'

const generate = (origin, ...args) => spawnSync(process.execPath, [fileURLToPath(new URL('./slack-manifest.mjs', import.meta.url)), ...args], {
  encoding: 'utf8',
  env: { SLACK_CALLBACK_ORIGIN: origin, SLACK_CLIENT_SECRET: 'private-placeholder' },
})

it('generates a bot manifest with the same three scopes and callback as Connect Slack', () => {
  const { status, stdout, stderr } = generate('https://share.example/')
  expect(status).toBe(0)
  expect(stderr).toBe('')
  expect(stdout).not.toContain('private-placeholder')
  const manifest = JSON.parse(stdout)
  const auth = new URL(slackAuthorizeUrl('123.456', 'https://share.example/slack/callback', 'state'))
  expect(manifest.oauth_config).toEqual({
    redirect_urls: [auth.searchParams.get('redirect_uri')],
    scopes: { bot: ['chat:write', 'users:read', 'users:read.email'] },
  })
  expect(manifest.oauth_config.scopes.bot.join(',')).toBe(auth.searchParams.get('scope'))
  expect(manifest.display_information).toMatchObject({ name: 'Sruja', background_color: '#4F46E5' })
  expect(manifest.features.bot_user.display_name).toBe('Sruja')
  expect(manifest.features.app_home.messages_tab_read_only_enabled).toBe(true)
})

it.each(['', 'invalid', 'http://share.example', 'https://me:secret@share.example', 'https://share.example/path',
  'https://share.example?secret', 'https://share.example/#secret'])('rejects invalid origin %# without echoing it', (origin) => {
  const { status, stdout, stderr } = generate(origin)
  expect(status).toBe(1)
  expect(stdout).toBe('')
  expect(stderr).toContain('SLACK_CALLBACK_ORIGIN')
  expect(stderr).not.toContain('secret')
})

it('adds only lifecycle events once the signed endpoint is available', () => {
  expect(JSON.parse(generate('https://share.example').stdout).settings.event_subscriptions).toBeUndefined()
  expect(JSON.parse(generate('https://share.example', '--events').stdout).settings.event_subscriptions).toEqual({
    request_url: 'https://share.example/slack/events', bot_events: ['app_uninstalled', 'tokens_revoked'],
  })
})

it('only opts into the interaction endpoint when requested', () => {
  expect(JSON.parse(generate('https://share.example').stdout).settings.interactivity).toBeUndefined()
  expect(JSON.parse(generate('https://share.example', '--actions').stdout).settings.interactivity).toEqual({
    is_enabled: true, request_url: 'https://share.example/slack/interactions',
  })
})
