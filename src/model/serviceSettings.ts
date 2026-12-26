import { defaultsOfNode } from '../packs/properties.ts'
import { isKindOf, lineage } from '../packs/resolve.ts'
import type { PackManifest } from '../packs/types.ts'
import { isConfirmed, isPartialSource, needsConfirmation } from './evidence.ts'
import type { EvidenceRecord, JsonValue, ModelNode } from './types.ts'

export function isServiceSetting(packs: readonly PackManifest[], type: string, key: string): boolean {
  return (key === 'instances' || key === 'stateless' || key === 'autoscaling') && isKindOf(packs, type, 'service')
}

/** Whether a block came from an outline, a flowchart or a deployed file, so a setting it lacks was never given. */
export function isFromPartialSource(evidence: EvidenceRecord | undefined): boolean {
  return isPartialSource(evidence?.['']?.tool) || isPartialSource(evidence?.type?.tool)
}

export function settingStatus(key: string, value: JsonValue | undefined, evidence: EvidenceRecord | undefined) {
  const entry = evidence?.[key]
  if (isConfirmed(entry)) return 'confirmed'
  if (entry && needsConfirmation(entry)) return entry.origin === 'generated' ? 'generated' : 'inferred'
  if (value !== undefined) return 'set'
  return isFromPartialSource(evidence) ? 'unknown' : 'default'
}

/**
 * Whether the default shown for a setting is only an assumption, because the source of the block never
 * gave it. A cloud product that changes a default of the core block it extends states a fact about the
 * product, such as three copies in S3. A setting only the product has differs between deployments.
 */
export function isUnknownSetting(packs: readonly PackManifest[], { type, props, evidence }: Pick<ModelNode, 'type' | 'props' | 'evidence'>, key: string): boolean {
  if (settingStatus(key, props[key], evidence) !== 'unknown' || defaultsOfNode(packs, type)[key] === undefined) return false
  if (isServiceSetting(packs, type, key)) return true
  const isCore = (entryType: string) => packs.some((pack) => pack.id === 'core' && pack.palette?.some((entry) => entry.type === entryType))
  const declaring = lineage(packs, type).filter((entry) => entry.defaults?.[key] !== undefined).map((entry) => isCore(entry.type))
  return declaring[0] !== false || !declaring.includes(true)
}
