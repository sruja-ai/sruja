import { slackScopes } from '../server/src/slackRules.ts'

// Only the public service origin belongs in this file. Do not print rejected input.
const origin = process.env.SLACK_CALLBACK_ORIGIN?.trim().replace(/\/+$/, '')
if (!origin || !URL.canParse(origin) || !origin.startsWith('https://') || new URL(origin).origin !== origin) {
  process.stderr.write('Set SLACK_CALLBACK_ORIGIN to the HTTPS share service origin without a path, query or fragment.\n')
  process.exitCode = 1
} else {
  const name = 'Sruja'
  const manifest = {
    display_information: { name, background_color: '#4F46E5', description: 'Send a private link to an assigned architecture reviewer in Slack.' },
    features: {
      bot_user: { display_name: name, always_online: false },
      app_home: { messages_tab_enabled: true, messages_tab_read_only_enabled: true },
    },
    oauth_config: {
      redirect_urls: [`${origin}/slack/callback`],
      scopes: { bot: slackScopes(process.argv.includes('--previews')) },
    },
    settings: {
      org_deploy_enabled: false, socket_mode_enabled: false, token_rotation_enabled: false,
      ...(process.argv.includes('--actions') ? {
        interactivity: { is_enabled: true, request_url: origin + '/slack/interactions' },
      } : {}),
      ...(process.argv.includes('--events') ? {
        event_subscriptions: { request_url: origin + '/slack/events', bot_events: ['app_uninstalled', 'tokens_revoked'] },
      } : {}),
    },
  }
  process.stdout.write(JSON.stringify(manifest, null, 2) + '\n')
}
