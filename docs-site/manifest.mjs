/*
 * Explicit curated page list for the Sruja documentation site (/docs/).
 * Uses stable nested URLs organized around user tasks. Contributor procedures,
 * evaluations, implementation specs and deployment runbooks stay intentionally
 * outside this list and outside the search index.
 */

export const SITE_ORIGIN = 'https://sruja.ai'
export const APP_ORIGIN = 'https://app.sruja.ai'
export const DOCS_BASE = '/docs/'
export const REPO_URL = 'https://github.com/sruja-ai/sruja'
export const REPO_BLOB_BASE = `${REPO_URL}/blob/main/`
export const REPO_RAW_BASE = 'https://raw.githubusercontent.com/sruja-ai/sruja/main/'
export const REPO_TREE_BASE = `${REPO_URL}/tree/main/`

export const DOCS_GROUPS = [
  'Get started',
  'Design',
  'Review and verify',
  'Coding agents',
  'Automation',
  'Reference',
]

export const DOCS_PAGES = [
  {
    slug: '',
    group: 'Get started',
    navLabel: 'Overview',
    title: 'Sruja documentation',
    description:
      'Start a first architecture review, import an existing repository, write design policies, connect coding agents and automate CI checks with Sruja.',
    source: 'site/docs/index.html',
    format: 'html',
  },
  {
    slug: 'getting-started/first-review',
    group: 'Get started',
    navLabel: 'First review',
    title: 'Review your first architecture',
    description:
      'Try a browser review, trace one flow from an existing repository with Sruja tools, or sketch the known parts without MCP.',
    source: 'docs/first-review.md',
    format: 'markdown',
  },
  {
    slug: 'concepts/glossary',
    previousTitleId: 'concepts',
    group: 'Get started',
    navLabel: 'Concepts & glossary',
    title: 'Concepts and glossary',
    description:
      'Definitions of diagrams, systems, blocks, connections, packs, rules, invariants, advisories, decisions, evidence and share links across Sruja.',
    source: 'docs/concepts.md',
    format: 'markdown',
  },
  {
    slug: 'design/editor',
    previousTitleId: 'user-guide',
    group: 'Design',
    navLabel: 'Editor guide',
    title: 'Editor guide',
    description:
      'Every task in the Sruja editor with steps and keyboard shortcuts, imports, sharing, scenarios, policies and local projects.',
    source: 'docs/guide.md',
    format: 'markdown',
  },
  {
    slug: 'design/proposals',
    group: 'Design',
    navLabel: 'Draft from code',
    title: 'Draft an architecture proposal',
    description:
      'Use Codex or Claude Code with local MCP context to inspect permitted source files and draft reviewable architecture proposals.',
    source: 'docs/architecture-proposals.md',
    format: 'markdown',
  },
  {
    slug: 'review/policies',
    previousTitleId: 'policies',
    group: 'Review and verify',
    navLabel: 'Design policies',
    title: 'Design policies',
    description:
      'Write design checks as JSON data, trace each check to its control owner, and record evidence and decisions alongside the diagram.',
    source: 'docs/policies.md',
    format: 'markdown',
  },
  {
    slug: 'review/core-pack-questions',
    previousTitleId: 'what-the-core-pack-asks',
    group: 'Review and verify',
    navLabel: 'Built-in checks',
    title: 'Built-in review questions',
    description:
      'Complete reference of every question in the built-in core rule pack, its strength and when it fires.',
    source: 'docs/core-pack-questions.md',
    format: 'markdown',
  },
  {
    slug: 'agents/overview',
    group: 'Coding agents',
    navLabel: 'Connect an agent',
    title: 'Connect coding agents to Sruja',
    description:
      'Connect Claude Code, Codex, Gemini CLI or another MCP client to review Sruja diagrams locally or over hosted MCP.',
    source: 'docs/coding-agents.md',
    format: 'markdown',
  },
  {
    slug: 'agents/remote-mcp',
    group: 'Coding agents',
    navLabel: 'Hosted MCP',
    title: 'Draw in Sruja from Claude or Codex',
    description:
      'Connect to Sruja hosted MCP for temporary sample sessions, private drafts and scoped reads of approved published diagrams.',
    source: 'docs/remote-mcp.md',
    format: 'markdown',
  },
  {
    slug: 'agents/plugin',
    group: 'Coding agents',
    navLabel: 'Agent plugin',
    title: 'The Sruja plugin for coding agents',
    description:
      'Build and install the Sruja plugin to map a repository into architecture/system.json and run headless reviews with your coding agent.',
    source: 'docs/agent-plugin.md',
    format: 'markdown',
  },
  {
    slug: 'automation/retry-walkthrough',
    group: 'Automation',
    navLabel: 'Test retries in CI',
    title: 'Find and fix a retry problem before merging',
    description:
      'Worked example tracing a stacked retry problem from the Sruja editor to a failing CI gate, recovery check and MCP review.',
    source: 'docs/retry-walkthrough.md',
    format: 'markdown',
  },
  {
    slug: 'reference/review',
    group: 'Reference',
    navLabel: 'Review reference',
    title: 'Review reference for engineers and coding agents',
    description:
      'Reproduce CLI checks and diffs, understand local and hosted MCP boundaries, and find the supported diagram and policy formats.',
    source: 'docs/review-reference.md',
    format: 'markdown',
  },
  {
    slug: 'reference/cli',
    previousSections: {
      'maintainer-setup-for-npm': 'public-npm-installation',
      'not-in-this-slice': 'current-limits',
    },
    group: 'Reference',
    navLabel: 'CLI and MCP commands',
    title: 'Headless review: CLI and MCP reference',
    description:
      'Reference for sruja check, questions, diff, architecture-check, freshness and the stdio MCP server, including exit codes and limits.',
    source: 'docs/cli.md',
    format: 'markdown',
  },
  {
    slug: 'reference/diagram-file',
    group: 'Reference',
    navLabel: 'Diagram file format',
    title: 'The diagram file format',
    description:
      'Key-by-key reference for Sruja JSON diagram files, schema version handling, size limits, custom blocks and policies.',
    source: 'docs/diagram-file.md',
    format: 'markdown',
  },
]

export const DOCS_RESOURCES = [
  { label: 'Document index (JSON)', href: '/docs/document-index.json', external: false },
  { label: 'Examples gallery', href: '/examples/', external: false },
  { label: 'Design review checklist', href: '/system-design-review-checklist/', external: false },
  { label: 'What’s new', href: '/whats-new/', external: false },
  { label: 'Troubleshooting & issues', href: `${REPO_URL}/issues`, external: true },
]

export const CONTRIBUTOR_EXCLUDED_PATTERNS = [
  'docs/development.md',
  'docs/testing-tips.md',
  'docs/design-system.md',
  'docs/decisions.md',
  'docs/build-status.md',
  'docs/RELEASING.md',
  'docs/app-hosting.md',
  'docs/sharing-deploy.md',
  'docs/opencode-in-orca.md',
  'docs/code-quality-review.md',
  'docs/diagramming-ux-review.md',
  'docs/accessibility-audit.md',
  'docs/evaluation/',
  'docs/spec/',
  'docs/superpowers/',
  'CONTRIBUTING.md',
  'AGENTS.md',
  'CLAUDE.md',
]

export function pageUrlPath(slug) {
  return slug ? `${DOCS_BASE}${slug}/` : DOCS_BASE
}

export function pageFsDir(slug) {
  return slug ? `${slug}/` : ''
}

export const DOCS_SOURCE_TO_SLUG = new Map(
  DOCS_PAGES.filter((page) => page.format === 'markdown').map((page) => [page.source, page.slug]),
)

export function markdownSourceFor(page) {
  return page.format === 'markdown' ? { path: page.source, url: `${REPO_RAW_BASE}${page.source}` } : null
}
