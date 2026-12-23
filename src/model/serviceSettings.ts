import { isKindOf } from '../packs/resolve.ts'
import type { PackManifest } from '../packs/types.ts'
import { isConfirmed, needsConfirmation, OUTLINE_SOURCE } from './evidence.ts'
import type { EvidenceRecord, JsonValue } from './types.ts'

export function isServiceSetting(packs: readonly PackManifest[], type: string, key: string): boolean {
  return (key === 'instances' || key === 'stateless' || key === 'autoscaling') && isKindOf(packs, type, 'service')
}

export function isFromOutline(evidence: EvidenceRecord | undefined): boolean {
  return evidence?.['']?.tool === OUTLINE_SOURCE || evidence?.type?.tool === OUTLINE_SOURCE
}

export function serviceSettingStatus(key: string, value: JsonValue | undefined, evidence: EvidenceRecord | undefined) {
  const entry = evidence?.[key]
  if (isConfirmed(entry)) return 'confirmed'
  if (entry && needsConfirmation(entry)) return entry.origin === 'generated' ? 'generated' : 'inferred'
  if (value !== undefined) return 'set'
  return isFromOutline(evidence) ? 'unknown' : 'default'
}
