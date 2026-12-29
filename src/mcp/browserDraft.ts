import { hostedInput, validDraft, type HostedDraft } from '../io/hostedDraft.ts'

type BrowserTools = {
  registerTool(tool: {
    name: string
    description: string
    inputSchema: typeof hostedInput
    execute: (input: unknown) => Promise<string>
  }, options: { signal: AbortSignal }): Promise<void>
}

export function browserDraftApi() {
  return (document as Document & { modelContext?: BrowserTools }).modelContext
}

// A single preview per explicit invitation. No access to the editor, accounts or stored diagrams.
export async function inviteDraft(api: BrowserTools, session: AbortController, preview: (draft: HostedDraft) => void) {
  const { signal } = session
  await api.registerTool({
    name: 'draw_diagram',
    description: 'Preview one new Sruja architecture proposal. Only a person can open it in the editor. Omit sensitive information.',
    inputSchema: hostedInput,
    async execute(input) {
      if (signal.aborted || !validDraft(input) || JSON.stringify(input).length > 16384) return 'Draft refused. Check the invitation, block IDs and size.'
      preview(input)
      return 'Draft ready for the person to review in Sruja.'
    },
  }, { signal })
}
