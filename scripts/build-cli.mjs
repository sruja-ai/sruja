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
await bundleTool(outDir)
for (const file of ['LICENSE-MIT', 'LICENSE-APACHE']) await copyFile(file, outDir + '/' + file)
// Only the skill and its runtime helper belong in the installed package.
await mkdir(outDir + '/skills/sruja/scripts', { recursive: true })
for (const file of ['skills/sruja/SKILL.md', 'skills/sruja/scripts/capabilities.mjs']) await copyFile(file, outDir + '/' + file)
const manifest = {
  name: '@sruja/cli',
  private: true,
  version: pkg.version,
  type: 'module',
  license: pkg.license,
  repository: pkg.repository,
  engines: pkg.engines,
  bin: { sruja: 'sruja.js' },
}
await writeFile(outDir + '/package.json', JSON.stringify(manifest, null, 2) + '\n')
// Built as the standalone bundle is, and listed for the link: the tool finds it beside itself.
await buildEditorInto(ROOT, outDir + '/editor')
