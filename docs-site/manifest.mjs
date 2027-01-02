/*
 * Explicit curated page list for the Sruja documentation site (/docs/).
 * Contributor procedures, evaluations, implementation specs and deployment
 * runbooks stay intentionally outside this list and outside the search index.
 */

export const SITE_ORIGIN = 'https://sruja.ai'
export const APP_ORIGIN = 'https://app.sruja.ai'
export const DOCS_BASE = '/docs/'
export const REPO_URL = 'https://github.com/sruja-ai/sruja'
export const REPO_BLOB_BASE = `${REPO_URL}/blob/main/`
export const REPO_TREE_BASE = `${REPO_URL}/tree/main/`

export const DOCS_GROUPS = ['Start here', 'Guides', 'Reference']

export const DOCS_PAGES = [
  {
    slug: '',
    group: 'Start here',
    navLabel: 'Quick start',
    title: 'Sruja documentation and quick start',
    description:
      'Draw your first connection, answer a review question, import a system and share a diagram. Find guides for coding agents, policy checks and the CLI.',
    source: 'site/docs/index.html',
    format: 'html',
  },
  {
    slug: 'concepts',
    group: 'Start here',
    navLabel: 'Concepts',
    title: 'Concepts and glossary',
    description:
      'Definitions of diagrams, systems, blocks, connections, packs, invariants, advisories, scenarios and share links used across Sruja.',
    source: 'docs/concepts.md',
    format: 'markdown',
  },
  {
    slug: 'retry-walkthrough',
    group: 'Start here',
    navLabel: 'Retry walkthrough',
    title: 'Find and fix a retry problem before merging',
    description:
      'Worked example tracing a stacked retry problem from the Sruja editor to a failing CI gate, recovery check and MCP review.',
    source: 'docs/retry-walkthrough.md',
    format: 'markdown',
  },
  {
    slug: 'guide',
    group: 'Guides',
    navLabel: 'User guide',
    title: 'User guide',
    description:
      'Every task in the Sruja editor with steps and keyboard shortcuts, imports, sharing, scenarios, policies and local projects.',
    source: 'docs/guide.md',
    format: 'markdown',
  },
  {
    slug: 'policies',
    group: 'Guides',
    navLabel: 'Policies',
    title: 'Design policies',
    description:
      'Write design checks as JSON data, trace each check to its control owner, and record evidence and decisions alongside the diagram.',
    source: 'docs/policies.md',
    format: 'markdown',
  },
  {
    slug: 'coding-agents',
    group: 'Guides',
    navLabel: 'Coding agents',
    title: 'Coding agents',
    description:
      'Connect Claude Code, Codex, Gemini CLI or another MCP client to review Sruja diagrams locally or over hosted MCP.',
    source: 'docs/coding-agents.md',
    format: 'markdown',
  },
  {
    slug: 'agent-plugin',
    group: 'Guides',
    navLabel: 'Agent plugin',
    title: 'The Sruja plugin for coding agents',
    description:
      'Install the Sruja plugin to map a repository into architecture/system.json and run headless reviews with your coding agent.',
    source: 'docs/agent-plugin.md',
    format: 'markdown',
  },
  {
    slug: 'cli',
    group: 'Reference',
    navLabel: 'CLI and MCP',
    title: 'Headless review: CLI and MCP reference',
    description:
      'Reference for sruja check, questions, diff, architecture-check, freshness and the stdio MCP server, including exit codes and limits.',
    source: 'docs/cli.md',
    format: 'markdown',
  },
  {
    slug: 'core-pack-questions',
    group: 'Reference',
    navLabel: 'Core pack questions',
    title: 'What the core pack asks',
    description:
      'Complete reference of every question in the built-in core rule pack, its strength and when it fires.',
    source: 'docs/core-pack-questions.md',
    format: 'markdown',
  },
  {
    slug: 'diagram-file',
    group: 'Reference',
    navLabel: 'Diagram file format',
    title: 'The diagram file format',
    description:
      'Key-by-key reference for Sruja JSON diagram files, schema version handling, size limits, custom blocks and policies.',
    source: 'docs/diagram-file.md',
    format: 'markdown',
  },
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
