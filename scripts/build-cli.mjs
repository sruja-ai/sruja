import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { bundleTool } from './bundle-cli.mjs'
import { buildEditorInto } from './package-standalone.mjs'
import pkg from '../package.json' with { type: 'json' }

const ROOT = fileURLToPath(new URL('..', import.meta.url))

// Node strips types in the checkout but refuses TypeScript inside node_modules.
// Use the same entry point. The browser build is not part of the tool, but one copy of the editor
// is packaged beside it for the local link to serve (`sruja mcp --link <file>`).
const outDir = 'dist-cli'
// Keep the registry out of installs. The CLI and plugins ship the same locked code and notices.
// The compiled package runs on older LTS lines. Keep plugin and source requirements independent.
const engines = { node: '^22.18.0 || ^24.2.0 || >=26' }
// npm normally only warns about unsupported engines. Fail before starting a stdio server.
const guard = `
{
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (!(major === 22 && minor >= 18 || major === 24 && minor >= 2 || major >= 26)) {
    console.error('Sruja CLI requires Node.js ${engines.node}. Found ' + process.version)
    process.exit(2)
  }
}`
await bundleTool(outDir, outDir, { target: 'node22', guard })
for (const file of ['LICENSE-MIT', 'LICENSE-APACHE']) await copyFile(file, outDir + '/' + file)
// Ship the npm quickstart and both sides of its retry comparison.
await copyFile('cli/README.md', outDir + '/README.md')
await mkdir(outDir + '/examples', { recursive: true })
for (const file of ['checkout-fixed.json', 'checkout-incident.json']) {
  await copyFile('docs/examples/' + file, outDir + '/examples/' + file)
}
// Only the skill and its runtime helper belong in the installed package.
await mkdir(outDir + '/skills/sruja/scripts', { recursive: true })
for (const file of ['skills/sruja/SKILL.md', 'skills/sruja/scripts/capabilities.mjs']) await copyFile(file, outDir + '/' + file)
const manifest = {
  name: '@sruja/cli',
  description: 'Review Sruja architecture diagrams, compare changes and serve local MCP tools.',
  publishConfig: { registry: 'https://registry.npmjs.org' },
  version: pkg.version,
  type: 'module',
  license: pkg.license,
  repository: pkg.repository,
  engines,
  bin: { sruja: 'sruja.js' },
}
await writeFile(outDir + '/package.json', JSON.stringify(manifest, null, 2) + '\n')
// Built as the standalone bundle is, and listed for the link: the tool finds it beside itself.
await buildEditorInto(ROOT, outDir + '/editor')
