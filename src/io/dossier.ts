import { ABOUT_FIELDS, aboutLinks, aboutValueOf, resolveAbout } from '../model/about.ts'
import type { AboutLinkKey } from '../model/about.ts'
import { isCheckedStale } from '../model/checked.ts'
import { markdownHref } from './markdownText.ts'
import type { DiagramLevel } from '../model/levels.ts'
import { LEVEL_LABEL } from '../model/levels.ts'
import { responsibilitiesOf, responsibilityLines } from '../model/responsibilities.ts'
import type { Model, ModelNode, Responsibility } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import { typeLabel } from '../packs/resolve.ts'
import type { StoredDiagram } from './storage.ts'
import { askedQuestions, systemDiagrams } from './systemMap.ts'
import { viewsOfBlock } from './systems.ts'
import { freshnessOf, freshnessWords } from './freshness.ts'
import { reviewStampOf } from './reviewDelta.ts'

/*
 * The system dossier (roadmap #164): every block of the system on show, diagram by diagram from the
 * top, with its resolved owner, its safe links and its open questions — the page a team reads, and
 * the Markdown that carries it into a wiki or a pull request. Read from the diagrams as they are
 * kept, nothing new is stored, so it can never disagree with the drawing.
 */

/** One link of a dossier entry, safe to open (see `safeHref`). */
export type DossierLink = { key: AboutLinkKey; label: string; href: string }

/** One named view of a dossier block: its label, and the diagram it shows (roadmap #199). */
export type DossierView = { label: string; diagramId: string; diagramName?: string }

/** One block of the dossier, with its resolved owner and how many questions are still open about it. */
export type DossierEntry = {
  id: string
  name: string
  /** What the block's type is called — its pack's label, or the type in words — and not the type's key. */
  type: string
  /** The owner the block answers to, when any source does. */
  owner?: string
  /** Where that owner was read from: a group by name, or the diagram's defaults. Left out for the block's own. */
  ownerFrom?: string
  links: DossierLink[]
  /** The diagrams this block carries beside the one inside, as named views (roadmap #199). */
  views?: DossierView[]
  questions: number
}

/** One diagram of the dossier, with its level and when it was last checked. */
export type DossierDiagram = {
  id: string
  name: string
  level?: DiagramLevel
  checked?: { by: string; at: string }
  stale?: boolean
  /** The freshness in words (roadmap #174): who reviewed it, what changed since, what the last import saw. */
  freshness?: string[]
  /** Who is responsible for each aspect. Left out when nobody is named. */
  responsibilities?: Responsibility[]
  blocks: DossierEntry[]
}

/** The whole system on show: its diagrams, the top first. */
export type Dossier = { name: string; diagrams: DossierDiagram[] }

/**
 * Builds the dossier of the system `focusId` hangs in, from the top down. The packs say what each
 * diagram asks, the way the map and the review count; a block's owner is the resolved one (roadmap
 * #166), with where it came from. A note is words beside the drawing, and is not listed.
 */
export function dossierOf(diagrams: readonly StoredDiagram[], focusId: string, packsOf: (model: Model) => readonly PackManifest[], liveId?: string): Dossier {
  const members = systemDiagrams(diagrams, focusId)
  const top = members[0]
  return {
    name: top?.name ?? '',
    diagrams: members.map((diagram) => diagramOf(diagram, members, packsOf, diagram.id === liveId)),
  }
}

function diagramOf(diagram: StoredDiagram, members: readonly StoredDiagram[], packsOf: (model: Model) => readonly PackManifest[], live = false): DossierDiagram {
  const packs = packsOf(diagram.model)
  // The open diagram is asked afresh, like the map does (systemMap.factsOf): its savedAt lags behind the edits.
  const questions = askedQuestions(diagram.model, packs, live ? undefined : `${diagram.id}@${diagram.savedAt}`)
  const openAbout = (node: ModelNode) => questions.reduce((sum, question) => sum + question.findings.filter((finding) => finding.targetId === node.id).length, 0)
  const checked = reviewStampOf(diagram.model)
  const responsibilities = responsibilitiesOf(diagram.model.responsibilities)
  return {
    id: diagram.id,
    name: diagram.name,
    level: diagram.model.level,
    ...(checked ? { checked, stale: isCheckedStale(checked) } : {}),
    freshness: freshnessWords(freshnessOf(diagram.model, packs)),
    ...(responsibilities.length > 0 ? { responsibilities } : {}),
    blocks: diagram.model.nodes
      .filter((node) => node.type !== 'note')
      .map((node): DossierEntry => {
        const resolved = resolveAbout(diagram.model.nodes, diagram.model.about, node.id)
        const ownerValue = aboutValueOf(resolved, 'owner')
        const source = resolved.owner?.source
        const links = aboutLinks({ ...Object.fromEntries(ABOUT_FIELDS.map((field) => [field.key, aboutValueOf(resolved, field.key)])) } as Record<string, string | undefined>)
        const views = viewsOfBlock(diagram.id, node.id, members).map((shown): DossierView => ({
          label: node.views?.find((view) => view.diagram === shown.id)?.label ?? shown.name,
          diagramId: shown.id,
          diagramName: shown.name,
        }))
        return {
          id: node.id,
          name: node.name,
          // What the type is called, by the pack that defines it or in words: never the key.
          type: typeLabel(packs, node.type),
          ...(ownerValue !== undefined ? { owner: ownerValue, ...(source && source.kind !== 'block' ? { ownerFrom: source.kind === 'diagram' ? 'the diagram' : `group “${source.name}”` } : {}) } : {}),
          links,
          ...(views.length > 0 ? { views } : {}),
          questions: openAbout(node),
        }
      }),
  }
}

/** Turns `"` into `\"` and strips what would break a Markdown line, so the export cannot break or inject. */
function escapeMarkdown(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/([`*_[\]<>#|])/g, '\\$1').replace(/\r?\n/g, ' ')
}

/**
 * The dossier as deterministic Markdown (roadmap #164): the same system always reads the same, with
 * the dates as they are recorded, so it can go into a wiki or a pull request and stay comparable.
 */
export function dossierMarkdown(dossier: Dossier): string {
  const out: string[] = []
  if (dossier.name !== '') out.push(`# ${escapeMarkdown(dossier.name)}`, '')
  for (const diagram of dossier.diagrams) {
    const heading = [escapeMarkdown(diagram.name), diagram.level ? LEVEL_LABEL[diagram.level] : undefined].filter(Boolean).join(' · ')
    out.push(`## ${heading}`)
    if (diagram.checked) {
      out.push(`Checked by ${escapeMarkdown(diagram.checked.by)} on ${escapeMarkdown(diagram.checked.at)}${diagram.stale ? ' (over 90 days ago)' : ''}`)
    }
    for (const word of [...(diagram.freshness ?? []), ...responsibilityLines(diagram.responsibilities)]) out.push(`- ${escapeMarkdown(word)}`)
    out.push('')
    for (const entry of diagram.blocks) {
      out.push(`### ${escapeMarkdown(entry.name)} · ${escapeMarkdown(entry.type)}`)
      if (entry.owner !== undefined) {
        out.push(`- Owner: ${escapeMarkdown(entry.owner)}${entry.ownerFrom ? ` (from ${escapeMarkdown(entry.ownerFrom)})` : ''}`)
      }
      for (const link of entry.links) out.push(`- ${link.label}: ${markdownHref(link.href)}`)
      for (const view of entry.views ?? []) out.push(`- View: ${escapeMarkdown(view.label)} → ${escapeMarkdown(view.diagramName ?? view.diagramId)}`)
      if (entry.questions > 0) out.push(`- ${entry.questions} open question${entry.questions === 1 ? '' : 's'}`)
      out.push('')
    }
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n'
}

/**
 * The dossier narrowed to what a word matches — a block's name, its type, its owner, or who is responsible for the
 * diagram (roadmap #164). Diagrams left with no entries drop out; an empty needle is the whole reading. The reading
 * only: the Markdown export stays the whole system, since it is what leaves the app.
 */
export function filterDossier(dossier: Dossier, needle: string): Dossier {
  const word = needle.trim().toLowerCase()
  if (word === '') return dossier
  const diagrams = dossier.diagrams
    .map((diagram) => ({
      ...diagram,
      blocks: diagram.blocks.filter((entry) =>
        entry.name.toLowerCase().includes(word) ||
        entry.type.toLowerCase().includes(word) ||
        (entry.owner ?? '').toLowerCase().includes(word) ||
        (entry.views ?? []).some((view) => view.label.toLowerCase().includes(word) || (view.diagramName ?? '').toLowerCase().includes(word)),
      ),
    }))
    .filter((diagram) => diagram.blocks.length > 0 || diagram.responsibilities?.some((one) => [one.aspect, one.responsible].some((text) => text.toLowerCase().includes(word))))
  return { name: dossier.name, diagrams }
}
