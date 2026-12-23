import { isKindOf } from '../packs/resolve.ts'
import type { PackManifest } from '../packs/types.ts'
import { isConfirmed, needsConfirmation, OUTLINE_SOURCE } from './evidence.ts'
import type { EvidenceRecord, JsonValue } from './types.ts'

export function isServiceSetting(packs: readonly PackManifest[], type: string, key: string): boolean {
  return (key === 'instances' || key === 'stateless' || key === 'autoscaling') && isKindOf(packs, type, 'service')
}

export function serviceSettingStatus(key: string, value: JsonValue | undefined, evidence: EvidenceRecord | undefined) {
  if (value === undefined) {
    return evidence?.['']?.tool === OUTLINE_SOURCE || evidence?.type?.tool === OUTLINE_SOURCE ? 'unknown' : 'default'
  }
  const entry = evidence?.[key]
  if (isConfirmed(entry)) return 'confirmed'
  if (entry && needsConfirmation(entry)) return entry.origin === 'generated' ? 'generated' : 'inferred'
  return 'set'
}
