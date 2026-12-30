import { describe, expect, it } from 'vitest'
import { assistants, mcpEndpoint, stepsFor, type Assistant } from './setup.ts'

const endpoint = 'https://share.example/mcp'
const config = (name: Assistant, url?: string) => JSON.parse(stepsFor(name, url)[0]!.value)

describe('connection setup', () => {
  it('only builds commands from an HTTPS origin with the known path', () => {
    expect(mcpEndpoint(' HTTPS://SHARE.EXAMPLE/ ')).toBe(endpoint)
    expect(mcpEndpoint('https://share.example:443/mcp/')).toBe(endpoint)
    expect(mcpEndpoint('https://share.example:8080')).toBe('https://share.example:8080/mcp')
    for (const url of ['', 'http://localhost:8080', 'https://name:word@host', endpoint + '#key', endpoint + '?key',
      endpoint + '/other', 'https://share.example:65536', 'https://share.example:0', 'https://x\n.test',
      'https://x;echo', 'https://x$(date)', 'https://x|cat', 'https://x:443%20', 'https://x/../mcp']) {
      expect(mcpEndpoint(url)).toBeNull()
      expect(stepsFor('Codex', url)).toEqual([])
    }
  })

  it('uses the selected endpoint in each remote client and a local command only on desktop', () => {
    for (const name of assistants) {
      expect(stepsFor(name, endpoint)[0]!.value).toContain(endpoint)
      const local = stepsFor(name)
      if (name === 'Claude on the web') expect(local).toEqual([])
      else {
        expect(local[0]!.value).toContain('/path/to/project')
        expect(local[0]!.value).toContain('--project')
      }
    }
  })

  it('keeps client config keys, transports and authentication separate', () => {
    expect(config('Cursor', endpoint)).toEqual({ mcpServers: { sruja: { url: endpoint } } })
    expect(config('Gemini CLI', endpoint)).toEqual({ mcpServers: { sruja: { httpUrl: endpoint } } })
    expect(config('VS Code Copilot', endpoint)).toEqual({ servers: { sruja: { type: 'http', url: endpoint } } })
    expect(config('VS Code Copilot').servers.sruja.type).toBe('stdio')
    expect(config('OpenCode 2', endpoint).mcp.servers.sruja).toEqual({ type: 'remote', url: endpoint })
    expect(config('Ollama via OpenCode 2', endpoint).mcp.servers.sruja).toEqual({ type: 'remote', url: endpoint })
    expect(config('Ollama via OpenCode 2').mcp.servers.sruja).toEqual({
      type: 'local', command: ['sruja', 'mcp', '--project', '/path/to/project'],
    })
    expect(stepsFor('Ollama via OpenCode 2', endpoint).map(s => s.value)).toContain('ollama launch opencode')
    expect(stepsFor('Codex', endpoint).map(s => s.value)).toEqual(['codex mcp add sruja --url ' + endpoint, 'codex mcp login sruja'])
    expect(stepsFor('Claude Code', endpoint).map(s => s.value)).toEqual([
      'claude mcp add --transport http sruja ' + endpoint, 'claude mcp login sruja',
    ])
    expect(stepsFor('Claude Code')).toHaveLength(1)
  })
})
