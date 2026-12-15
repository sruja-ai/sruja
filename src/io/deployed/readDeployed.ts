import type { PackManifest } from '../../packs/types.ts'
import { core } from '../../packs/core/manifest.ts'
import { readCompose } from './compose.ts'
import { readKubernetes } from './k8s.ts'
import type { DeployedReadResult } from './shared.ts'
import { readTerraform } from './terraform.ts'

/**
 * Detects whether `text` (optionally hinted by `filename`) is a docker-compose file,
 * Kubernetes manifest(s), or Terraform plan/state JSON, and reads it in the browser.
 */
export function readDeployedFile(text: string, filename = '', availablePacks: readonly PackManifest[] = [core]): DeployedReadResult {
  const lower = filename.toLowerCase()
  const trimmed = text.trim()

  if (lower.endsWith('.json') || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(trimmed)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const obj = parsed as Record<string, unknown>
        if ('planned_values' in obj || 'terraform_version' in obj || 'format_version' in obj || 'resource_changes' in obj || 'resources' in obj) {
          return readTerraform(trimmed, availablePacks)
        }
        if ('kind' in obj || 'apiVersion' in obj) {
          return readKubernetes(trimmed)
        }
      }
      if (Array.isArray(parsed)) return readKubernetes(trimmed)
    } catch {
      // Fall through to YAML detection.
    }
  }

  if (lower.includes('compose')) return readCompose(text)
  if (/^\s*apiVersion\s*:/m.test(text) && /^\s*kind\s*:/m.test(text)) return readKubernetes(text)
  if (/^\s*services\s*:/m.test(text)) return readCompose(text)

  // Try Kubernetes first when documents have `---`, otherwise compose.
  if (/^---/m.test(text)) {
    const k8s = readKubernetes(text)
    if (k8s.ok) return k8s
  }
  const compose = readCompose(text)
  if (compose.ok) return compose
  const k8s = readKubernetes(text)
  if (k8s.ok) return k8s
  return { ok: false, error: 'Could not recognise this file as docker-compose YAML, Kubernetes manifests, or Terraform JSON.' }
}
