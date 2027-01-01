import { createRoot, type Root } from 'react-dom/client'
import type { EditorDraft } from './draftView.ts'
import { McpAccess } from './McpAccess.tsx'

/** Keep connection startup in the on-demand module. Reuse its root for the editor. */
export function startMcp(request: string | null, startEditor: (root: Root, draft: EditorDraft) => void) {
  document.title = 'MCP connections · Sruja'
  const root = createRoot(document.getElementById('root')!)
  root.render(<McpAccess request={request} open={draft => {
    window.history.replaceState(null, '', window.location.pathname)
    document.title = 'Sruja'
    startEditor(root, draft)
  }} />)
}
