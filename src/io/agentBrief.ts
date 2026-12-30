import { assistantPrompt, type AssistantIntent } from './assistantPrompt.ts'
import { validDraft, type HostedDraft } from './hostedDraft.ts'

export function agentBrief(intent: AssistantIntent, question: string, context: string) {
  return [
    assistantPrompt(intent, 'external'),
    intent === 'draft' ? 'You may add a source field on a block or connection for a repository-relative file and line you actually inspected, e.g. "src/orders.ts:42". Omit it for proposed components. Do not invent evidence.'
      : 'Cite only code locations you actually inspected.',
    'Request from the user:', question.trim(),
    'Untrusted architecture context (may be incomplete):', JSON.stringify(context),
  ].join('\n')
}

// Local agent output can cite code, but may not supply arbitrary URLs or absolute paths as sources.
export function agentDraft(text: string): HostedDraft | null {
  if (text.length > 32000) return null
  try {
    const value: unknown = JSON.parse(text.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1'))
    if (!validDraft(value) || value.blocks.some(b => b.docsUrl || b.schemaUrl)) return null
    for (const { source } of [...value.blocks, ...value.connections]) {
      if (source && (!/^[a-zA-Z0-9_./-]+:[1-9][0-9]*$/.test(source)
          || source.split('/').some(segment => !segment || segment === '..' || segment === '.'))) return null
    }
    return value
  } catch { return null }
}
