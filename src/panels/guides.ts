/** Where the guides are read: the Markdown files of the repository, at the version that is live. */
const DOCS = 'https://github.com/sruja-ai/sruja/blob/main/'

/** A guide to one thing a person wants to do. */
type Guide = {
  title: string
  /** Its file in the repository, with the heading it starts at. */
  path: string
  /** Other words someone may look for it by. */
  words: string
}

/** The guides for people who use the app. What is kept for those who build it is not listed. */
export const GUIDES: readonly Guide[] = [
  { title: 'Draw a system and read its review', path: 'README.md#getting-started', words: 'start begin first question block connection mermaid outline undo' },
  { title: 'Review retry settings in checkout', path: 'docs/retry-walkthrough.md', words: 'ci errors failures recovery retry retries first question example json gate payments mcp' },
  { title: 'Reopen a diagram or recover a conflicting edit', path: 'docs/guide.md#recover-an-edit', words: 'save storage full backup download restore conflict another tab publish newer version' },
  { title: 'Follow a block into another file', path: 'docs/guide.md#browse-a-local-project', words: 'folder local project navigation back linked diagrams' },
  { title: 'Request or approve a version review', path: 'docs/team-links.md#version-review', words: 'team decision reviewer changes compare discussion approval history' },
  { title: 'Review cost, performance and technical debt', path: 'docs/guide.md#review-cost-performance-and-technical-debt', words: 'team concerns impact overview evidence stale owner assessment' },
  { title: 'Look up what the app can do', path: 'docs/guide.md#everything-you-can-do', words: 'group layer flow scenario present export note library timeline' },
  { title: 'Share a copy or publish a version', path: 'docs/guide.md#share-links', words: 'link send team workspace update stop expire' },
  { title: 'Decide who can publish a team link', path: 'docs/team-links.md', words: 'share invite owner ownership handover access workspace' },
  { title: 'Define your company’s own blocks', path: 'docs/block-library.md', words: 'custom type service resource library reuse icon' },
  { title: 'Compare a resource inventory', path: 'docs/resource-inventory.md', words: 'deployed cloud company mapping match drift' },
  { title: 'Write your team’s review questions', path: 'docs/policies.md', words: 'policy policies rule check standard compliance' },
  { title: 'Review in a pull request or CI', path: 'docs/cli.md', words: 'command line terminal git gate diff exit code' },
  { title: 'Let a coding agent read diagrams', path: 'docs/cli.md#mcp-server', words: 'mcp ai assistant claude codex' },
  { title: 'Read or write the diagram file', path: 'docs/diagram-file.md', words: 'json format schema git save' },
]

/** The address a guide opens at. */
export const guideAddress = (guide: Guide): string => DOCS + guide.path

/** The guides whose title or other words hold every word of the query. All of them for an empty query. */
export function findGuides(query: string): readonly Guide[] {
  const asked = query.toLowerCase().split(/\s+/).filter((word) => word !== '')
  return GUIDES.filter(({ title, words }) => asked.every((word) => `${title} ${words}`.toLowerCase().includes(word)))
}
