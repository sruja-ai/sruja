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
 * Lines, ascending, of every read of `viewOnly` in the source: a member access that names it (`x.viewOnly`,
 * `x?.viewOnly`, `x['viewOnly']`, which includes a selector arrow's `state => state.viewOnly`) and a destructuring
 * that binds it, whether declared (`const { viewOnly } = x`, nested as `{ ui: { viewOnly } }`) or assigned
 * (`({ viewOnly } = x)`). A write into an object literal, an assignment to `x.viewOnly`, a type field and a
 * parameter named viewOnly are not reads.
 */
export function viewOnlyReadLines(source: string, fileName: string): number[] {
  const lines = new Set<number>()
  walk(parseSource(source, fileName), [], lines)
  return [...lines].sort((a, b) => a - b)
}

/** The whole program as one node. A file that does not parse is named, since the parser's message is not. */
function parseSource(source: string, fileName: string): AstNode {
  try {
    // JSX syntax lives in .tsx files: in a .ts one `<T>` is a generic arrow, which the jsx plugin reads as a tag.
    return parse(source, {
      sourceType: 'module',
      plugins: fileName.endsWith('.tsx') ? ['typescript', 'jsx'] : ['typescript'],
    }) as unknown as AstNode
  } catch (error) {
    throw new Error(`${fileName} does not parse: ${error instanceof Error ? error.message : String(error)}`)
  }
}

function isNode(value: unknown): value is AstNode {
  return typeof value === 'object' && value !== null && typeof (value as { type?: unknown }).type === 'string'
}

/** The key of a read: `viewOnly` as a name, which a computed key cannot be, or `'viewOnly'` in brackets or quotes. */
function namesViewOnly(value: unknown, computed: unknown): boolean {
  if (!isNode(value)) return false
  if (value.type === 'StringLiteral') return value.value === 'viewOnly'
  return value.type === 'Identifier' && value.name === 'viewOnly' && !computed
}

/** True when `holder` keeps `held` inside one destructuring pattern, as `{ ui: { viewOnly } }` or `[{ viewOnly }]`. */
function holdsPattern(holder: AstNode, held: AstNode): boolean {
  if (holder.type === 'ObjectPattern' || holder.type === 'ArrayPattern' || holder.type === 'RestElement') return true
  if (holder.type === 'ObjectProperty') return holder.value === held
  return holder.type === 'AssignmentPattern' && holder.left === held
}

/**
 * True when the object pattern that is the last ancestor binds from an expression: a `const`/`let` declarator, or
 * the target of an assignment. A pattern that is a function's parameter ends at the function, so it is not a read.
 */
function bindsFromExpression(ancestors: AstNode[]): boolean {
  // Climb while the node above holds the one below inside the pattern; the first node outside it decides.
  for (let at = ancestors.length - 2; at >= 0; at--) {
    const holder = ancestors[at]
    const held = ancestors[at + 1]
    if (!holder || !held || !holdsPattern(holder, held)) {
      return holder?.type === 'VariableDeclarator' || (holder?.type === 'AssignmentExpression' && holder.left === held)
    }
  }
  return false
}

function walk(node: AstNode, ancestors: AstNode[], lines: Set<number>): void {
  const parent = ancestors.at(-1)
  // `x.viewOnly`, `x?.viewOnly` and `x['viewOnly']`; the left of an assignment is a write, not a read.
  const member = node.type === 'MemberExpression' || node.type === 'OptionalMemberExpression'
  const assigned = parent?.type === 'AssignmentExpression' && parent.left === node
  if (member && namesViewOnly(node.property, node.computed) && !assigned) lines.add(node.loc.start.line)
  // `const { viewOnly } = x`, nested as `{ ui: { viewOnly } }`, or assigned as `({ viewOnly } = x)`. In an object
  // literal it is a write, and as a function's parameter it names the parameter, not the store.
  const keyed = node.type === 'ObjectProperty' && parent?.type === 'ObjectPattern' && namesViewOnly(node.key, node.computed)
  if (keyed && bindsFromExpression(ancestors)) lines.add(node.loc.start.line)
  ancestors.push(node)
  for (const value of Object.values(node)) {
    if (isNode(value)) walk(value, ancestors, lines)
    else if (Array.isArray(value)) for (const child of value) if (isNode(child)) walk(child, ancestors, lines)
  }
  ancestors.pop()
}
