import { useRef, useState } from 'react'
import { compareResourceInventory, resourceReportFits, RESOURCE_REPORT_SIZE_GUIDANCE } from '../io/resources/resourceComparison.ts'
import type { ResourceComparisonReport } from '../io/resources/resourceComparison.ts'
import { MAX_RESOURCE_FILE_BYTES, parseResourceText } from '../io/resources/resourceFile.ts'
import type { ResourceFileResult } from '../io/resources/resourceFile.ts'
import { parseResourceInventory } from '../io/resources/resourceInventory.ts'
import type { ResourceInventory } from '../io/resources/resourceInventory.ts'
import type { ResourceMapping } from '../io/resources/resourceMapping.ts'
import type { ResourceMatchConflict } from '../model/resourceMatches.ts'
import type { Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'

type SelectedFile<T> = { name: string; request: number; result?: ResourceFileResult<T> }

export async function readBrowserResourceFile<T>(file: File, parse: (input: unknown) => ResourceFileResult<T>): Promise<ResourceFileResult<T>> {
  const limit = { ok: false as const, errors: ['A file can be up to 5 MiB.'] }
  if (file.size > MAX_RESOURCE_FILE_BYTES) return limit
  let bytes: ArrayBuffer
  try {
    bytes = await file.arrayBuffer()
  } catch {
    return { ok: false, errors: ['Could not read this file.'] }
  }
  if (bytes.byteLength > MAX_RESOURCE_FILE_BYTES) return limit
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return { ok: false, errors: ['This file is not UTF-8 text.'] }
  }
  return parseResourceText(text, parse)
}

/** Keeps the newest selection if reads finish out of order. */
export function useResourceFile<T>(parse: (input: unknown) => ResourceFileResult<T>) {
  const latest = useRef(0)
  const [file, setFile] = useState<SelectedFile<T> | null>(null)
  return {
    file,
    isCurrent: () => file?.request === latest.current,
    choose: async (selected: File) => {
      const request = ++latest.current
      const pending = { name: selected.name, request }
      setFile(pending)
      const result = await readBrowserResourceFile(selected, parse)
      if (latest.current === request) setFile({ ...pending, result })
    },
  }
}

/** Reads an inventory and retains only non-sensitive attributes after validation. */
export function parseBrowserInventory(input: unknown): ResourceFileResult<ResourceInventory> {
  const result = parseResourceInventory(input)
  return result.ok ? { ok: true, value: redactResourceInventory(result.value) } : result
}

function redactResourceInventory(inventory: ResourceInventory): ResourceInventory {
  return { ...inventory, resources: inventory.resources.map((resource) => {
    if (!resource.attributes || !resource.sensitive?.length) return resource
    const sensitive = new Set(resource.sensitive)
    return { ...resource, attributes: Object.fromEntries(Object.entries(resource.attributes).filter(([key]) => !sensitive.has(key))) }
  }) }
}

const oversized = { errors: [`The result is too large to display. ${RESOURCE_REPORT_SIZE_GUIDANCE}`] }

/** Compares the selected files with the actual diagram, its available packs and the conflicting confirmations its file held. */
export function compareBrowserResources(
  model: Model, packs: readonly PackManifest[], mapping: ResourceMapping, inventory: ResourceInventory,
  fileConflicts: readonly ResourceMatchConflict[] = [],
): { errors: string[]; report?: never } | { report: ResourceComparisonReport; errors?: never } {
  const missing = model.packs.filter(({ id }) => !packs.some((pack) => pack.id === id))
  if (missing.length > 0) return { errors: missing.map(({ id }) => `The diagram uses an unavailable pack “${id}”.`) }
  const result = compareResourceInventory({ model, packs, mapping, inventory, fileConflicts })
  if (result.kind === 'mapping') return { errors: result.errors }
  if (result.kind === 'oversized' || !resourceReportFits(result.report)) return oversized
  return { report: result.report }
}
