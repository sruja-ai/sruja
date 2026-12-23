import type { ResourceInventory } from './resourceInventory.ts'
import type { ResourceMatches } from './matchResources.ts'
import type { MappingProblem, ResourcePropertyDifference } from './resourceProperties.ts'

/** Escapes controls and invisible formatting without changing the surrounding line or JSON syntax. */
export function resourceLineText(text: string, preserveLineBreaks = false): string {
  return text.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (character) => character === '\n' && preserveLineBreaks
    ? character
    : character.replace(/[\s\S]/g, (unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, '0')}`),
  )
}

const quote = (text: string): string => JSON.stringify(text)
const named = ({ name, id }: { name: string; id: string }): string => `${quote(name)} (${quote(id)})`

export function mappingProblemLine(problem: MappingProblem): string {
  switch (problem.kind) {
    case 'unknownBlockType': return `Resource type ${quote(problem.resourceType)} refers to block type ${quote(problem.blockType)}, which this diagram does not define.`
    case 'excludedBlockType': return `Resource type ${quote(problem.resourceType)} refers to block type ${quote(problem.blockType)}, which is outside the inventory comparison.`
    case 'unknownProperty': return `Resource type ${quote(problem.resourceType)} maps ${quote(problem.attribute)} to unknown property ${quote(problem.property)} on ${quote(problem.blockType)}.`
    case 'invalidTranslation': return `Resource type ${quote(problem.resourceType)} maps ${quote(problem.attribute)} to a value that property ${quote(problem.property)} on ${quote(problem.blockType)} cannot take.`
    case 'sensitiveAttribute': return `Resource ${quote(problem.resourceId)} marks attribute ${quote(problem.attribute)} as sensitive. Its value was skipped.`
    case 'invalidAttribute': return `Resource ${quote(problem.resourceId)} gives attribute ${quote(problem.attribute)} a value that property ${quote(problem.property)} cannot take.`
  }
}

function propertyLine(difference: ResourcePropertyDifference): string {
  if (difference.status === 'notStated') return `  ${quote(difference.property)}: attribute ${quote(difference.attribute)} not stated`
  const diagram = difference.diagram === undefined ? 'not set' : JSON.stringify(difference.diagram)
  return `  ${quote(difference.property)} differs: diagram ${diagram}, inventory ${JSON.stringify(difference.inventory)}`
}

const bindingProblemText = {
  missingBlock: 'the block is no longer in the diagram',
  wrongBlockType: 'the block is no longer of the mapped type',
  excludedBlock: 'the block is outside the inventory comparison',
  conflictingBindings: 'there are conflicting confirmations',
}

export function bindingProblemLine({ kind, resourceId, blocks }: ResourceMatches['bindingProblems'][number]): string {
  return `Confirmation for resource ${quote(resourceId)} (${blocks.map(quote).join(', ')}): ${bindingProblemText[kind]}.`
}

/** Formats the comparison for reading one line at a time. */
export function resourceMatchLines(result: ResourceMatches, inventory: Pick<ResourceInventory, 'source' | 'environment' | 'observedAt' | 'complete'>): string[] {
  const observation = inventory.complete === true ? 'complete' : 'partial'
  const scope = `Inventory ${quote(inventory.source)} / ${quote(inventory.environment)} observed at ${inventory.observedAt} (${observation})`
  const { freshness } = result
  return [
    scope,
    ...(freshness.status === 'old' ? [`The observation is older than ${freshness.maxAgeDays} days.`] : []),
    ...(freshness.status === 'olderThanConfirmed' ? [`The observation is older than a confirmed observation at ${freshness.confirmedObservedAt}.`] : []),
    ...result.matched.flatMap(({ resource, block, properties, nameChange }) => [
      `Matched ${named(resource)} → ${named(block)}`,
      ...(nameChange ? [`  Resource name changed from ${quote(nameChange.from)} to ${quote(nameChange.to)}`] : []),
      ...properties.map(propertyLine),
    ]),
    ...result.proposed.flatMap(({ resource, block, properties }) => [`Proposed ${named(resource)} → ${named(block)}`, ...properties.map(propertyLine)]),
    ...result.ambiguous.flatMap(({ resources, candidates }) => [
      'Ambiguous match',
      ...resources.map((resource) => `  Resource ${named(resource)}`),
      ...candidates.map((block) => `  Candidate ${named(block)}`),
    ]),
    ...result.notInDiagram.map((resource) => `Not in diagram ${named(resource)}`),
    ...result.absent.map(({ block, resourceId }) => `Absent from inventory ${named(block)}${resourceId === undefined ? '' : `, confirmed resource ${quote(resourceId)}`}`),
    ...result.unknown.map(({ block, resourceId }) => `Unknown from partial inventory ${named(block)}${resourceId === undefined ? '' : `, confirmed resource ${quote(resourceId)}`}`),
    ...result.unmappedTypes.map(({ type, count }) => `Unmapped resource type ${quote(type)} (${count})`),
    ...result.mappingProblems.map(mappingProblemLine),
    ...result.bindingProblems.map(bindingProblemLine),
  ].map((line) => resourceLineText(line))
}
