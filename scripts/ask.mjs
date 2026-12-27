import { execFileSync, spawnSync } from 'node:child_process'
import { parseArgs } from 'node:util'

const usage = `npm run ask -- [agent] "question" [--model <id>] [--dry-run]
npm run ask -- --follow-up <dispatch-id> "question" [--dry-run]
npm run ask -- --list
Omit the agent to use another installed agent. Use opencode for OpenCode.`
const orca = process.env.ORCA_CLI_COMMAND ||
  (process.env.ORCA_DEV_REPO_ROOT ? 'orca-dev' : process.platform === 'linux' ? 'orca-ide' : 'orca')

function query(...args) {
  const response = spawnSync(orca, ['agent', ...args, '--environment', 'local', '--json'], {
    encoding: 'utf8', maxBuffer: 8 * 1024 * 1024,
  })
  if (response.error) throw response.error
  if (!response.stdout.trim()) throw new Error(response.stderr || 'Orca returned no data')
  const data = JSON.parse(response.stdout)
  if (data.error?.code === 'capability_unsupported' && args[0] === 'models') return null
  if (!data.ok || response.status !== 0) throw new Error(data.error?.message || response.stderr)
  return data.result
}

function models(id) {
  return query('models', '--worktree', 'active', '--agent', id)?.models.map(model => model.id)
}

function selectAgent(requested) {
  const { agents } = query('installed', '--worktree', 'active')
  const ids = agents.map(agent => agent.id)
  if (requested) {
    const id = requested.toLowerCase()
    if (id === 'opencode' && ids.includes('opencode2')) return 'opencode2'
    if (!ids.includes(id)) throw new Error('Choose an installed Orca agent from ' + ids.join(', '))
    return id
  }
  const session = process.env.ORCA_AGENT_SESSION_ID
  const self = session && query('list').agents.find(a => a.orcaSessionId === session)?.agent
  if (!self) throw new Error('Cannot identify the caller. Specify an agent explicitly.\n' + usage)
  const preferred = agents.find(a => a.default)?.id
  const other = [preferred, 'claude', 'codex', 'opencode2', 'opencode', 'antigravity']
    .find(id => id && id !== self && ids.includes(id))
  if (!other) throw new Error('No other known agent available. Use --list to choose explicitly.')
  return other
}

export function ask(argv) {
  const { positionals, values } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      model: { type: 'string' }, 'dry-run': { type: 'boolean' },
      list: { type: 'boolean' }, help: { type: 'boolean' }, 'follow-up': { type: 'string' },
    },
  })
  if (values.help || argv.length === 0) return process.stdout.write(usage + '\n')
  if (values.list) {
    for (const { id, name, default: preferred } of query('installed', '--worktree', 'active').agents) {
      const label = id === 'opencode2' ? 'opencode' : id
      process.stdout.write(`${label} (${name})${preferred ? ' [preferred]' : ''}  `)
      try {
        process.stdout.write((models(id)?.join(', ') || 'Uses agent settings') + '\n')
      } catch (error) {
        process.stdout.write('Model lookup failed. ' + error.message + '\n')
      }
    }
    return
  }
  const question = positionals.at(-1)
  const requested = positionals.length === 2 ? positionals[0] : undefined
  const follow = values['follow-up']?.replace(/^dispatch:/, '')
  if (!question?.trim() || positionals.length > 2 || requested === '' || values.model === '') {
    throw new Error(usage)
  }
  if (follow !== undefined && (!follow.trim() || requested || values.model !== undefined)) {
    throw new Error(usage)
  }
  if (values.model && !requested) throw new Error('Specify the agent with --model.\n' + usage)

  const spec = [
    'Advise the requesting agent on this question in the current worktree.',
    'Read only relevant files. Do not edit, run mutating commands, or delegate.',
    'Give the likely cause, supporting file and line, and one check the requester can run.',
    'If unsure, identify the missing evidence. Report back through Orca.',
    '',
    question,
  ].join('\n')
  const args = ['orchestration']
  if (follow) {
    args.push('send', '--to', 'dispatch:' + follow, '--subject', 'Follow-up advice', '--body-file', '-')
  } else {
    const agent = selectAgent(requested)
    args.push('worker-start', '--worktree', 'current', '--agent', agent, '--spec-file', '-')
    if (values.model) {
      const choices = models(agent)
      if (!choices) throw new Error(agent + ' uses its own model settings. Omit --model.')
      if (!choices.includes(values.model)) throw new Error('Choose a model from ' + choices.join(', '))
      args.push('--model', values.model)
    }
  }
  args.push('--environment', 'local', '--json')
  if (values['dry-run']) {
    process.stdout.write(JSON.stringify({ args, spec }, null, 2) + '\n')
    return
  }
  // Preserve Orca's receipt and recovery instructions. A retry could start a second worker.
  execFileSync(orca, args, { input: spec, stdio: ['pipe', 'inherit', 'inherit'] })
}

if (import.meta.main) {
  try {
    ask(process.argv.slice(2))
  } catch (error) {
    process.stderr.write(error.message + '\n')
    process.exitCode = 1
  }
}
