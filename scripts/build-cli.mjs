import { chmod, copyFile, mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { buildEditorInto } from './package-standalone.mjs'
import pkg from '../package.json' with { type: 'json' }

const ROOT = fileURLToPath(new URL('..', import.meta.url))

// Node strips types in the checkout but refuses TypeScript inside node_modules.
// Use the same entry point. The browser build is not part of the tool, but one copy of the editor
// is packaged beside it for the local link to serve (`sruja mcp --link <file>`).
const outDir = 'dist-cli'
await build({
  configFile: false,
  publicDir: false,
  build: {
    ssr: 'cli/src/main.ts',
    target: 'node26',
    outDir,
    emptyOutDir: true,
    rolldownOptions: { output: { entryFileNames: 'sruja.js', banner: '#!/usr/bin/env node' } },
  },
})
await chmod(outDir + '/sruja.js', 0o755)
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
  dependencies: { ajv: pkg.dependencies.ajv },
}
await writeFile(outDir + '/package.json', JSON.stringify(manifest, null, 2) + '\n')
// Built as the standalone bundle is, and listed for the link: the tool finds it beside itself.
await buildEditorInto(ROOT, outDir + '/editor')
