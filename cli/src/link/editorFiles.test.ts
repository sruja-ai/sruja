import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { EDITOR_LIST, contentSecurityPolicy, loadEditorFiles, packagedEditor } from './editorFiles.ts'

const PAGE = [
  '<!doctype html><html lang="en"><head><meta charset="UTF-8" />',
  '<script>window.addEventListener("error", function () {})</script>',
  '<style>body { margin: 0 }</style>',
  '<script type="module" crossorigin src="./assets/index-abc.js"></script>',
  '</head><body><div id="root"></div></body></html>',
].join('\n')

const folders: string[] = []
afterEach(async () => {
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true })
})

/** A packaged editor as the build writes it: the list, and the files it names. */
async function packaged(files: Record<string, string>, list = Object.keys(files)) {
  const folder = await mkdtemp(join(tmpdir(), 'sruja-editor-files-'))
  folders.push(folder)
  for (const [name, text] of Object.entries(files)) {
    await mkdir(join(folder, name, '..'), { recursive: true })
    await writeFile(join(folder, name), text)
  }
  await writeFile(join(folder, EDITOR_LIST), JSON.stringify({ files: list }))
  return folder
}

describe('the packaged editor files', () => {
  it('loads what the list names, with a content type by ending, and marks the page as served by the link', async () => {
    const folder = await packaged({ 'index.html': PAGE, 'assets/index-abc.js': 'console.log(1)', 'assets/index-def.css': 'body{}', 'favicon.svg': '<svg/>', 'data.bin': 'x' })
    const editor = await loadEditorFiles(folder)
    expect([...editor.files.keys()]).toEqual(['assets/index-abc.js', 'assets/index-def.css', 'data.bin', 'favicon.svg', 'index.html'])
    expect(editor.files.get('assets/index-abc.js')).toEqual({ bytes: Buffer.from('console.log(1)'), type: 'text/javascript; charset=utf-8' })
    expect(editor.files.get('assets/index-def.css')?.type).toBe('text/css; charset=utf-8')
    expect(editor.files.get('favicon.svg')?.type).toBe('image/svg+xml')
    expect(editor.files.get('data.bin')?.type).toBe('application/octet-stream')
    // The page is served with the mark the page code looks for, and nothing else changes in it.
    expect(editor.page).toContain('<meta name="sruja-local-link" content="" />')
    expect(editor.page.replace('\n    <meta name="sruja-local-link" content="" />', '')).toBe(PAGE)
    expect(editor.policy).toContain("frame-ancestors 'none'")
  })

  it('refuses a list that names a path outside the folder, or no page', async () => {
    for (const list of [['index.html', '../secret.json'], ['index.html', '/etc/hosts'], ['index.html', 'assets\\..\\..\\x'], ['index.html', 'assets/\0x']]) {
      await expect(loadEditorFiles(await packaged({ 'index.html': PAGE }, list)), JSON.stringify(list)).rejects.toThrow()
    }
    await expect(loadEditorFiles(await packaged({ 'index.html': PAGE }, ['index.html', 'missing.js']))).rejects.toThrow('missing.js')
    await expect(loadEditorFiles(await packaged({ '404.html': PAGE }))).rejects.toThrow('index.html')
    await expect(loadEditorFiles(await packaged({ 'other.html': PAGE }))).rejects.toThrow('index.html')
  })

  it('hashes each inline script whole, however its end tag is spelled, and does not stop at text that only looks like one', () => {
    const hash = (text: string) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`
    // An end tag may carry whitespace and even attributes before its >, while `</scripting>` is text inside the script, not an end tag.
    const page = [
      '<!doctype html><html lang="en"><head>',
      '<script>var first = "</scripting>";</script\t\n bar>',
      '<script>var second = 1;</script >',
      '</head><body></body></html>',
    ].join('\n')

    expect(contentSecurityPolicy(page)).toContain(`script-src 'self' 'unsafe-eval' ${hash('var first = "</scripting>";')} ${hash('var second = 1;')};`)
  })

  it('refuses a page without a head to put its mark in', async () => {
    await expect(loadEditorFiles(await packaged({ 'index.html': '<!doctype html><html><body></body></html>' }))).rejects.toThrow('head')
  })

  it('says the packed command is needed when no editor is packaged beside this one', async () => {
    await expect(packagedEditor(new URL('file:///nonexistent/cli/src/link/editorFiles.ts'))).rejects.toThrow('packed')
    // A checkout holds the command as source, with no editor beside it.
    await expect(packagedEditor()).rejects.toThrow('packed')
  })

  it('hashes an inline script that sets a src itself', () => {
    const script = "image.src = 'a.png'"
    const policy = contentSecurityPolicy(`<script>${script}</script><script src="./app.js"></script>`)
    expect(policy.match(/'sha256-[^']+'/g)).toEqual([`'sha256-${createHash('sha256').update(script).digest('base64')}'`])
  })

  it('allows the inline script and style of the page by their hashes, and nothing else from outside', () => {
    const policy = contentSecurityPolicy(PAGE)
    const hash = (text: string) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`
    // The editor compiles its schema validators at run time, which needs eval; an inline script still needs its hash.
    expect(policy).toContain(`script-src 'self' 'unsafe-eval' ${hash('window.addEventListener("error", function () {})')};`)
    expect(policy).toContain("style-src 'self' 'unsafe-inline'")
    expect(policy).not.toContain("script-src 'self' 'unsafe-inline'")
    for (const part of ["default-src 'self'", "connect-src 'self'", "object-src 'none'", "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'"]) {
      expect(policy).toContain(part)
    }
    // A page with no inline script asks for no hash.
    expect(contentSecurityPolicy('<head><script src="./a.js"></script></head>')).toContain("script-src 'self' 'unsafe-eval';")
  })

})
