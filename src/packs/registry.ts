import { isRecord, isText } from '../model/guards.ts'
import { appliedPolicyPacks } from '../model/appliedPolicies.ts'
import type { Model, PackRef } from '../model/types.ts'
import { core } from './core/manifest.ts'
import type { PackManifest } from './types.ts'
import { validateManifest } from './validate.ts'

/** A pack folder in the build. Its manifest is fetched only when the registry first needs it. */
export type Bundled = { folder: string; load: () => Promise<unknown> }

type PackStatus =
  | { state: 'ready'; pack: PackManifest }
  | { state: 'broken'; problems: string[] }
  | { state: 'missing' }

/** One bundled pack in the packs menu: loaded, or described by what is wrong with it. `canRetry` marks one whose file was not fetched. */
export type BundledPack = { id: string; pack?: PackManifest; problems: string[]; canRetry?: true }

/** A pack a diagram lists that is not running, and why, as the end of the sentence 'The pack "x" …'. */
export type LeftOut = { id: string; reason: string; canRetry?: true }

type ActivePacks = { packs: PackManifest[]; leftOut: LeftOut[] }

export type Registry = {
  /** Loads every bundled pack, once. Nothing else can say which packs exist before this. */
  whenLoaded: () => Promise<void>
  /** Loads the packs again where a file was not fetched. Returns whether every pack's file is here now. */
  retry: () => Promise<boolean>
  /** The bundled packs, core first. */
  list: () => Promise<BundledPack[]>
  status: (id: string) => PackStatus
  /** The packs a diagram runs with: core, then every listed pack that can be used. */
  activeFor: (refs: readonly PackRef[] | undefined) => ActivePacks
}

/** The packs a diagram says it was drawn with, read without trusting the list to be well-formed. */
export function packRefsOf(diagram: unknown): PackRef[] {
  const listed = (diagram as { packs?: unknown } | null)?.packs
  if (!Array.isArray(listed)) return []

  return listed.flatMap((entry) => {
    if (typeof entry !== 'object' || entry === null) return []
    const { id, version } = entry as { id?: unknown; version?: unknown }
    if (!isText(id)) return []
    return [isText(version) ? { id, version } : { id }]
  })
}

/** What to tell someone whose diagram lists a pack that is not running. */
export function describeLeftOut(leftOut: LeftOut): string {
  return `The pack "${leftOut.id}" ${leftOut.reason}`
}

/** The packs a diagram lists besides core, which is always on and so never needs loading. */
export function besidesCore(refs: readonly PackRef[]): PackRef[] {
  return refs.filter((ref) => ref.id !== core.id)
}

/**
 * The packs a model runs with: core and every pack of its list that can be used, one made up for the block types
 * the drawing defines, and one for each policy applied to it. The registry is handed in, so a browser and a headless run read a drawing the same way while
 * each finds its packs its own way.
 */
export function packsFor(model: Model, registry: Registry): PackManifest[] {
  const { packs } = registry.activeFor(model.packs)
  const made = model.blocks !== undefined && model.blocks.length > 0
    ? [{ id: 'custom', name: 'Custom blocks', version: '1.0.0', description: 'Block types this drawing defines.', palette: model.blocks, rules: [] } as PackManifest]
    : []
  return [...packs, ...made, ...appliedPolicyPacks(model.policies)]
}

export function createRegistry(folders: readonly Bundled[]): Registry {
  let entries: BundledPack[] | undefined
  let loading: Promise<void> | undefined

  const whenLoaded = (): Promise<void> => {
    loading ??= loadAll(folders).then((loaded) => {
      entries = loaded
    })
    return loading
  }
  const entry = (id: string) => entries?.find((candidate) => candidate.id === id)
  const isAllFetched = () => !entries?.some((candidate) => candidate.canRetry)

  return {
    whenLoaded,

    retry: async () => {
      await whenLoaded()
      // What is known stays readable while the files are on their way, and two presses share one load.
      if (!isAllFetched()) {
        entries?.forEach((candidate) => delete candidate.canRetry)
        loading = undefined
      }
      await whenLoaded()
      return isAllFetched()
    },

    list: async () => {
      await whenLoaded()
      return [{ id: core.id, pack: core, problems: [] }, ...(entries ?? [])]
    },

    status: (id) => {
      if (id === core.id) return { state: 'ready', pack: core }
      const found = entry(id)
      if (!found) return { state: 'missing' }
      return found.pack ? { state: 'ready', pack: found.pack } : { state: 'broken', problems: found.problems }
    },

    activeFor: (refs) => {
      const packs: PackManifest[] = [core]
      const leftOut: LeftOut[] = []

      for (const { id } of refs ?? []) {
        // Core is always on, so its entry in the list needs no looking up.
        if (id === core.id) continue
        const found = entry(id)
        if (!found) {
          leftOut.push({ id, reason: 'is not installed in this copy of the app. Its blocks are shown as generic blocks and its questions are not asked.' })
          continue
        }
        if (!found.pack) {
          const reason = `could not be loaded: ${found.problems[0]}. Its blocks are shown as generic blocks and its questions are not asked.`
          leftOut.push({ id, reason, ...(found.canRetry ? { canRetry: true } : {}) })
          continue
        }
        // A question is put aside by rule id, so two rules cannot share one.
        const taken = packs.find((active) => active.rules?.some((rule) => found.pack?.rules?.some((other) => other.id === rule.id)))
        if (taken) {
          const repeated = taken.rules?.find((rule) => found.pack?.rules?.some((other) => other.id === rule.id))
          leftOut.push({ id, reason: `was not switched on: its rule "${repeated?.id}" has the same id as one in "${taken.name}".` })
          continue
        }
        packs.push(found.pack)
      }

      return { packs, leftOut }
    },
  }
}

async function loadAll(folders: readonly Bundled[]): Promise<BundledPack[]> {
  const loaded: BundledPack[] = []
  const ids = new Set([core.id])

  for (const { folder, load } of folders) {
    const manifest = await load().catch(() => undefined)
    const id = isRecord(manifest) && isText(manifest.id) ? manifest.id : folder

    // The folder is all that can be named when the pack has no usable id of its own.
    if (manifest === undefined) {
      loaded.push({ id, problems: ['its files could not be loaded'], canRetry: true })
      continue
    }
    const check = validateManifest(manifest)
    if (!check.ok) {
      loaded.push({ id, problems: check.errors })
      continue
    }
    if (ids.has(check.pack.id)) {
      loaded.push({ id: check.pack.id, problems: [`two packs have the id "${check.pack.id}"`] })
      continue
    }
    ids.add(check.pack.id)
    loaded.push({ id: check.pack.id, pack: check.pack, problems: [] })
  }

  return loaded
}
