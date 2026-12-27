import { isFromPartialSource, isServiceSetting, isUnknownSetting, settingStatus } from './serviceSettings.ts'
import type { EvidenceRecord, JsonValue, Props } from './types.ts'
import { defaultsOfNode, fieldsOfNode } from '../packs/properties.ts'
import { lineage } from '../packs/resolve.ts'
import type { PackManifest, PropField } from '../packs/types.ts'

/** One line under a block's name, saying the things about it that matter most. */

function count(value: unknown): number {
  return typeof value === 'number' ? value : 0
}

export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`
}

/** Returns `text`, or `unknown` when the source of the block never gave the setting. */
type Say = (key: string, text: string, unknown: string) => string

const summaries: Record<string, (props: Props, say: Say) => string> = {
  database: (props, say) =>
    [say('replicas', plural(count(props.replicas), 'replica'), 'Replicas unknown'), say('backups', props.backups === true ? 'backups' : 'no backups', 'Backups unknown'), props.stateful === false ? say('stateful', 'can be made again', '') : null]
      .filter(Boolean)
      .join(' · '),
  cache: (props, say) => [say('instances', plural(count(props.instances), 'instance'), 'Instances unknown'), say('ttlSeconds', typeof props.ttlSeconds === 'number' ? `TTL ${props.ttlSeconds}s` : 'no TTL', 'TTL unknown')].filter(Boolean).join(' · '),
  queue: (props, say) => [say('consumers', plural(count(props.consumers), 'consumer'), 'Consumers unknown'), say('deadLetter', props.deadLetter === true ? 'DLQ' : 'no DLQ', 'DLQ unknown')].filter(Boolean).join(' · '),
  loadBalancer: (props, say) => say('instances', plural(count(props.instances), 'instance'), 'Instances unknown'),
  externalSystem: (props) => (props.owned === true ? 'run by us' : 'run by others'),
  fileStore: (props, say) => [say('copies', count(props.copies) === 1 ? '1 copy' : `${count(props.copies)} copies`, 'Copies unknown'), props.rebuildable === true ? say('rebuildable', 'can be made again', '') : null].filter(Boolean).join(' · '),
  job: (props) => [props.restartable === true ? 'can start again' : null, props.watched === true ? 'watched' : null].filter(Boolean).join(' · '),
}

/**
 * One line under a block's name. A block says it in its own words when its entry has a line of
 * its own, and otherwise as the core block it extends. A property the block does not store reads
 * as its default unless the canvas asks for stated values only.
 */
export function blockSummary(packs: readonly PackManifest[], type: string, props: Props, evidence?: EvidenceRecord, mode: 'full' | 'stated' = 'full'): string {
  const chain = lineage(packs, type)
  const stated = mode === 'stated'
  const values = stated ? props : { ...defaultsOfNode(packs, type), ...props }

  const own = chain.find((entry) => entry.summary !== undefined)?.summary
  if (own !== undefined) {
    const status = (key: string) => {
      if (stated) return 'set'
      if (isServiceSetting(packs, type, key)) return settingStatus(key, props[key], evidence)
      return isUnknownSetting(packs, { type, props, evidence }, key) ? 'unknown' : 'set'
    }
    return fromTemplate(own, values, fieldsOfNode(packs, type), status)
  }

  const kind = chain.find((entry) => entry.type === 'service' || Object.hasOwn(summaries, entry.type))
  if (kind?.type === 'service') return serviceSummary(values, props, evidence, stated)
  if (stated && kind?.type === 'externalSystem' && props.owned === undefined) return ''
  const say: Say = (key, text, unknown) => {
    if (stated) return props[key] === undefined ? '' : text
    return isUnknownSetting(packs, { type, props, evidence }, key) ? unknown : text
  }
  return kind ? summaries[kind.type]!(values, say) : ''
}

/** Returns the summary without the parts that say a setting is unknown, for an audience that cannot fill them in. */
export function withoutUnknown(summary: string): string {
  return summary
    .split(' · ')
    .filter((part) => !/\bunknown\b/i.test(part))
    .join(' · ')
}

function serviceSummary(values: Props, stored: Props, evidence: EvidenceRecord | undefined, stated: boolean): string {
  const describe = (key: string, word: string, unknown: string) => {
    if (stated) return stored[key] === undefined ? '' : word
    const status = settingStatus(key, stored[key], evidence)
    if (status === 'unknown') return unknown
    return status === 'set' ? word : `${word} (${status})`
  }

  const parts = [
    describe('instances', plural(count(values.instances), 'instance'), 'Instances unknown'),
    describe('stateless', values.stateless === false ? 'stateful' : 'stateless', 'Statefulness unknown'),
  ]
  if (values.autoscaling === true || evidence?.autoscaling || (stored.autoscaling === false && isFromPartialSource(evidence))) {
    parts.push(describe('autoscaling', values.autoscaling === true ? 'autoscaling on' : 'autoscaling off', 'Autoscaling unknown'))
  }
  return parts.filter(Boolean).join(' · ')
}

/**
 * The line a block states, with each "{property}" replaced. A part with a property that is not set
 * goes as a whole, and so do the dots between the parts.
 */
function fromTemplate(
  template: string,
  values: Props,
  fields: readonly PropField[],
  statusOf: (key: string) => ReturnType<typeof settingStatus>,
): string {
  const parts = template.split(' · ').flatMap((part) => {
    let said = part
    const placeholders = [...part.matchAll(/\{(\w+)\}/g)]
    for (const [placeholder, key = ''] of placeholders) {
      const status = statusOf(key)
      const text = status === 'unknown' ? 'unknown' : textOf(values[key], fields.find((field) => field.key === key))
      if (text === '') return []
      const suffix = status === 'set' || status === 'unknown' ? '' : ` (${status})`
      said = placeholders.length === 1 ? said.replace(placeholder, text) + suffix : said.replace(placeholder, text + suffix)
    }
    return [said]
  })
  return parts.join(' · ')
}

/** A property as it reads on a block: the name of a chosen option, "on" or "off" for a yes or no, and nothing when it is not set. */
function textOf(value: JsonValue | undefined, field: PropField | undefined): string {
  if (value === undefined || value === null || value === '') return ''
  if (typeof value === 'boolean') return value ? 'on' : 'off'
  const option = field && 'options' in field ? field.options.find((candidate) => candidate.value === value) : undefined
  return option?.label ?? String(value)
}
