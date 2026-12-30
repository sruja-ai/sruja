export const assistants = [
  'Codex', 'Claude Code', 'Claude on the web', 'OpenCode 2', 'Ollama via OpenCode 2',
  'Gemini CLI', 'Cursor', 'VS Code Copilot', 'Other MCP client',
] as const
export type Assistant = typeof assistants[number]

// The address can end up in a terminal command. Allow only an HTTPS origin and
// the known path. Never interpolate user-supplied paths, secrets or shell syntax.
export function mcpEndpoint(address: string) {
  const input = address.trim()
  if (!/^https:\/\/[a-z0-9.-]+(:\d{1,5})?(?:\/mcp)?\/?$/i.test(input)) return null
  try {
    const url = new URL(input)
    if (url.port === '0' || !['/', '/mcp', '/mcp/'].includes(url.pathname)
      || url.hostname.split('.').some(part => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part))) return null
    return url.origin + '/mcp'
  } catch {
    return null
  }
}

export type Step = { title: string; value: string; hint?: string }
const terminal = (value: string, hint?: string): Step => ({ title: 'Run in a terminal', value, hint })
const config = (file: string, fields: object, hint: string): Step => ({
  title: 'Merge into ' + file, value: JSON.stringify(fields, null, 2), hint,
})

// A missing endpoint explicitly selects local stdio. Remote forms always validate first.
export function stepsFor(assistant: Assistant, endpoint?: string): Step[] {
  if (endpoint !== undefined && mcpEndpoint(endpoint) !== endpoint) return []
  const args = ['mcp', '--project', '/path/to/project']
  const local = { command: 'sruja', args }
  const command = 'sruja ' + args.join(' ')
  const authenticate = 'Restart the client and approve access in your browser when prompted.'
  const restart = 'Restart the client and check its MCP tools.'
  switch (assistant) {
    case 'Codex':
      return endpoint ? [terminal('codex mcp add sruja --url ' + endpoint),
        { title: 'If sign-in did not start', value: 'codex mcp login sruja' }]
        : [terminal('codex mcp add sruja -- ' + command, 'Codex makes this project available across sessions. Remove it with codex mcp remove sruja.')]
    case 'Claude Code':
      return endpoint ? [
        { title: '1. Add Sruja once', value: 'claude mcp add --transport http sruja ' + endpoint },
        { title: '2. Sign in when ready', value: 'claude mcp login sruja',
          hint: 'Keep the terminal open. Approve the newest browser request right away. You can also use /mcp in Claude Code.' },
      ] : [terminal('claude mcp add --transport stdio sruja -- ' + command, 'Run /mcp in Claude Code to check the connection.')]
    case 'Claude on the web':
      return endpoint ? [{ title: 'Custom connector URL', value: endpoint,
        hint: 'In Claude settings, add a custom connector named Sruja. Use OAuth with automatic registration and choose Connect.' }] : []
    case 'OpenCode 2':
    case 'Ollama via OpenCode 2': {
      const sruja = endpoint ? { type: 'remote', url: endpoint } : { type: 'local', command: ['sruja', ...args] }
      const steps = [config('opencode.jsonc', { mcp: { servers: { sruja } } }, 'In OpenCode, run /mcps to check your tools.')]
      if (endpoint) steps.push({ title: 'Authenticate in a terminal', value: 'opencode mcp auth sruja' })
      if (assistant === 'Ollama via OpenCode 2') steps.push({ title: 'Launch with Ollama', value: 'ollama launch opencode', hint: 'Choose a model that supports tool calling.' })
      return steps
    }
    case 'Gemini CLI':
      return [config('.gemini/settings.json', { mcpServers: { sruja: endpoint ? { httpUrl: endpoint } : local } },
        endpoint ? 'In Gemini CLI, run /mcp auth sruja to sign in.' : restart)]
    case 'Cursor':
      return [config('.cursor/mcp.json', { mcpServers: { sruja: endpoint ? { url: endpoint } : local } }, endpoint ? authenticate : restart)]
    case 'VS Code Copilot':
      return [config('.vscode/mcp.json', { servers: { sruja: endpoint ? { type: 'http', url: endpoint } : { type: 'stdio', ...local } } },
        'Use MCP: List Servers in the Command Palette to start Sruja and review trust settings.')]
    case 'Other MCP client':
      return endpoint ? [{ title: 'Streamable HTTP URL', value: endpoint, hint: 'Use OAuth with PKCE and dynamic client registration.' }]
        : [{ title: 'Standard input/output launch command', value: command, hint: 'Set sruja as the executable with the remaining words as separate arguments.' }]
  }
}
