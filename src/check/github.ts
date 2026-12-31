export const fileLimit = 128 * 1024
const segment = /^[a-zA-Z0-9_][a-zA-Z0-9._-]{0,99}$/
const composeNames = ['compose.yaml', 'compose.yml', 'docker-compose.yaml', 'docker-compose.yml']
const invalid = 'Use a public github.com/owner/repo, folder or YAML file link without credentials or query parameters.'
const tooLarge = 'Choose a smaller file (up to 128 KiB).'

export class CheckError extends Error {}

export function githubTarget(input: string) {
  const match = /^(?:(?:https:\/\/)?(github\.com|raw\.githubusercontent\.com)\/)?([^/]+)\/([^/]+)(?:\/(.*?))?\/?$/.exec(input.trim())
  if (!match || input.length > 1024) throw new CheckError(invalid)
  const [, host, owner, repo, rest] = match
  const parts = rest ? rest.split('/') : []
  if (!/^[a-zA-Z0-9-]+$/.test(owner!) || ![owner!, repo!, ...parts].every(part => segment.test(part))) throw new CheckError(invalid)
  const kind = host === 'raw.githubusercontent.com' ? 'blob' : parts.shift()
  if (host === 'raw.githubusercontent.com' && parts[0] === 'refs' && parts[1] === 'heads') parts.splice(0, 2)
  const ref = parts.shift()
  const path = parts.join('/')
  if (kind && (!ref || (kind !== 'tree' && kind !== 'blob') || (kind === 'blob' && !/\.ya?ml$/i.test(path)))) {
    throw new CheckError(invalid)
  }
  return { repo: owner + '/' + repo!.replace(/\.git$/, ''), ref, path, file: kind === 'blob' }
}

async function boundedJson(response: Response): Promise<unknown> {
  if (response.status === 403 || response.status === 429) throw new CheckError('GitHub limited this lookup. Drop the file here or retry later.')
  if (!response.ok || !response.body) throw new CheckError('GitHub could not open that public path. Check the branch and file or drop a local copy.')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let bytes = 0
  let text = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    bytes += value.byteLength
    if (bytes > 512 * 1024) {
      await reader.cancel()
      throw new CheckError('GitHub returned too much data. Paste a direct Compose link or drop a smaller file.')
    }
    text += decoder.decode(value, { stream: true })
  }
  return JSON.parse(text + decoder.decode())
}

// At most two directory listings and one file. Never follow URLs in GitHub's response.
export async function lookup(input: string, signal: AbortSignal): Promise<{ folders: string[]; base: string } | { text: string; source: string }> {
  const target = githubTarget(input)
  const get = async (path: string) => {
    const url = new URL('https://api.github.com/repos/' + target.repo + '/contents' + (path ? '/' + path : ''))
    if (target.ref) url.searchParams.set('ref', target.ref)
    return boundedJson(await fetch(url, { signal, redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' }))
  }
  let path = target.path
  if (!target.file) {
    for (let i = 0; i < 2; i++) {
      const entries = await get(path)
      if (!Array.isArray(entries)) throw new CheckError(invalid)
      const name = composeNames.find(candidate => entries.some(entry => entry.type === 'file' && entry.name === candidate))
      if (name) {
        path = [path, name].filter(Boolean).join('/')
        break
      }
      const folders = entries.filter(entry => entry.type === 'dir' && segment.test(entry.name)).map((entry): string => entry.name)
      if (!path && folders.includes('docker')) {
        path = 'docker'
        continue
      }
      if (folders.length) return { folders, base: 'https://github.com/' + target.repo + '/tree/' + (target.ref ?? 'HEAD') + '/' + (path ? path + '/' : '') }
      throw new CheckError('No standard Compose file here. Paste a direct YAML link or drop your deployment file.')
    }
  }
  const file = await get(path) as { type: string; encoding: string; size: number; content: string }
  if (file.size > fileLimit) throw new CheckError(tooLarge)
  if (file.type !== 'file' || file.encoding !== 'base64') throw new CheckError('Choose a regular Compose YAML file.')
  const bytes = Uint8Array.from(atob(file.content), c => c.charCodeAt(0))
  if (bytes.length > fileLimit || bytes.length !== file.size) throw new CheckError(tooLarge)
  return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), source: target.repo + ' / ' + path }
}

export async function localFile(file: File) {
  if (file.size > fileLimit) throw new CheckError(tooLarge)
  return { text: await file.text(), source: file.name }
}
