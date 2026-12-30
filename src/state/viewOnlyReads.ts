import { parse } from '@babel/parser'

/*
 * A syntax-aware check that no file reads the store's `viewOnly` field directly. Code that refuses an edit goes
 * through `editingLocked`; code that only draws the view-only state goes through `viewOnlyChrome` (editingLock.ts).
 * A local named viewOnly is not a read of the store, so only the two forms that name the field are recorded.
 */

/** The one bit of a Babel AST this walk needs: a type, a position and its children. */
type AstNode = { type: string; loc: { start: { line: number } }; [key: string]: unknown }

/** Files allowed to name `viewOnly` directly, each for the one reason beside it. */
export const VIEW_ONLY_READ_ALLOWLIST: ReadonlySet<string> = new Set([
  'src/state/uiCanvas.ts', // defines the field
  'src/state/ui.ts', // composes the store
  'src/state/editingLock.ts', // is the selector
  'src/state/store.ts', // commitDraft's access check (store.ts:319)
  'src/panels/ProposedChange.tsx', // the hosts' Apply-visibility check (ProposedChange.tsx:80)
  'src/panels/SingleChangeReview.tsx', // the hosts' Apply-visibility check
  'src/state/viewOnlyReads.ts', // names the property in its matcher
])

/**
 * Lines, ascending, of every read of `viewOnly` in the source: a non-computed member access (`x.viewOnly`, which
 * includes a selector arrow's `state => state.viewOnly`) and a `const`/`let` that destructures it. A write into an
 * object literal, an assignment to `x.viewOnly`, a type field and a parameter named viewOnly are not reads.
 */
export function viewOnlyReadLines(source: string, fileName: string): number[] {
  const lines = new Set<number>()
  walk(parseSource(source, fileName), null, null, lines)
  return [...lines].sort((a, b) => a - b)
}

/** The whole program as one node. A file that does not parse is named, since the parser's message is not. */
function parseSource(source: string, fileName: string): AstNode {
  try {
    return parse(source, { sourceType: 'module', plugins: ['typescript', 'jsx'] }) as unknown as AstNode
  } catch (error) {
    throw new Error(`${fileName} does not parse: ${error instanceof Error ? error.message : String(error)}`)
  }
}

function isNode(value: unknown): value is AstNode {
  return typeof value === 'object' && value !== null && typeof (value as { type?: unknown }).type === 'string'
}

function namesViewOnly(value: unknown): boolean {
  return isNode(value) && value.type === 'Identifier' && value.name === 'viewOnly'
}

function walk(node: AstNode, parent: AstNode | null, grandparent: AstNode | null, lines: Set<number>): void {
  // `x.viewOnly` and `x?.viewOnly`; the left of an assignment is a write, not a read.
  const member = node.type === 'MemberExpression' || node.type === 'OptionalMemberExpression'
  const assigned = parent?.type === 'AssignmentExpression' && parent.left === node
  if (member && !node.computed && namesViewOnly(node.property) && !assigned) lines.add(node.loc.start.line)
  // `const { viewOnly } = x`: only under a variable declarator. In an object literal it is a write, and in a
  // function's parameter it names the parameter, not the store.
  const pattern = parent?.type === 'ObjectPattern' && grandparent?.type === 'VariableDeclarator'
  if (node.type === 'ObjectProperty' && !node.computed && namesViewOnly(node.key) && pattern) lines.add(node.loc.start.line)
  for (const value of Object.values(node)) {
    if (isNode(value)) walk(value, node, parent, lines)
    else if (Array.isArray(value)) for (const child of value) if (isNode(child)) walk(child, node, parent, lines)
  }
}
