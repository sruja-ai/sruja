import type { JsonValue, Props } from './types.ts'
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

const summaries: Record<string, (props: Props) => string> = {
  service: (props) =>
    [plural(count(props.instances), 'instance'), props.stateless === false ? 'stateful' : 'stateless', props.autoscaling === true ? 'autoscaling' : null]
      .filter(Boolean)
      .join(' · '),
  database: (props) =>
    [plural(count(props.replicas), 'replica'), props.backups === true ? 'backups' : 'no backups', props.stateful === false ? 'can be made again' : null]
      .filter(Boolean)
      .join(' · '),
  cache: (props) => `${plural(count(props.instances), 'instance')} · ${typeof props.ttlSeconds === 'number' ? `TTL ${props.ttlSeconds}s` : 'no TTL'}`,
  queue: (props) => `${plural(count(props.consumers), 'consumer')} · ${props.deadLetter === true ? 'DLQ' : 'no DLQ'}`,
  loadBalancer: (props) => plural(count(props.instances), 'instance'),
  externalSystem: (props) => (props.owned === true ? 'run by us' : 'run by others'),
  fileStore: (props) => [count(props.copies) === 1 ? '1 copy' : `${count(props.copies)} copies`, props.rebuildable === true ? 'can be made again' : null].filter(Boolean).join(' · '),
  job: (props) => [props.restartable === true ? 'can start again' : null, props.watched === true ? 'watched' : null].filter(Boolean).join(' · '),
}

/**
 * One line under a block's name. A block says it in its own words when its entry has a line of
 * its own, and otherwise as the core block it extends. A property the block does not store reads
 * as its default.
 */
export function blockSummary(packs: readonly PackManifest[], type: string, props: Props): string {
  const chain = lineage(packs, type)
  const values = { ...defaultsOfNode(packs, type), ...props }

  const own = chain.find((entry) => entry.summary !== undefined)?.summary
  if (own !== undefined) return fromTemplate(own, values, fieldsOfNode(packs, type))

  const kind = chain.find((entry) => entry.type in summaries)
  return kind ? summaries[kind.type]!(values) : ''
}

/**
 * The line a block states, with each "{property}" replaced. A part with a property that is not set
 * goes as a whole, and so do the dots between the parts.
 */
function fromTemplate(template: string, values: Props, fields: readonly PropField[]): string {
  const parts = template.split(' · ').flatMap((part) => {
    let said = part
    for (const match of part.matchAll(/\{(\w+)\}/g)) {
      const key = match[1] ?? ''
      const text = textOf(values[key], fields.find((field) => field.key === key))
      if (text === '') return []
      said = said.replace(`{${key}}`, text)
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
