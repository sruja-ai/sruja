import { execFileSync } from 'node:child_process'
import { availableParallelism } from 'node:os'

function workingAgents(cli: string) {
  return execFileSync(cli, ['agent', 'list', '--state', 'working', '--environment', 'local', '--json'], {
    encoding: 'utf8', timeout: 1000, stdio: ['ignore', 'pipe', 'ignore'],
  })
}

// Sample once when Vitest starts. Idle chats and other hosts don't consume this machine's test budget.
export function testWorkerLimit(env = process.env, query = workingAgents, cpus = availableParallelism()) {
  const cli = env.ORCA_CLI_COMMAND
  if (!cli || env.VITEST !== 'true' || env.CI || env.VITEST_WORKER_ID || env.VITEST_MAX_WORKERS) return
  try {
    const { ok, result } = JSON.parse(query(cli))
    if (!ok || !Array.isArray(result?.agents)) return
    const agents: { hostId: string, state: string }[] = result.agents
    const count = agents.filter(agent => agent.hostId === 'local' && agent.state === 'working').length
    if (count > 1) return Math.max(1, Math.min(2, Math.floor(cpus / count)))
  } catch {
    // A missing or restarting Orca must not block local tests.
    return
  }
}
