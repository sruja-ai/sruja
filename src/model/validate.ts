import type { PackManifest } from '../packs/types.ts'
import type { ReadFlowsOptions } from './flowsRead.ts'
import type { ResourceMatchIssues } from './resourceMatches.ts'
import type { Model } from './types.ts'

/**
 * `warnings` say what was left out or moved for the diagram to hold together; the diagram itself is fine to use.
 * `responsibilityWarnings` and `policyRecordWarnings` are those of them about who is responsible and about records that
 * do not read. No question depends on either, so a reader that refuses a diagram with warnings has no reason to refuse it for these.
 */
export type ParseResult =
  | { ok: true; model: Model; warnings: string[]; resourceMatchIssues?: ResourceMatchIssues; responsibilityWarnings?: readonly string[]; policyRecordWarnings?: readonly string[] }
  | { ok: false; errors: string[] }

export type ParseOptions = ReadFlowsOptions & {
  /**
   * Keeps every block type of a diagram that defines more than the limit, instead of refusing it. For what is already in
   * use and cannot be corrected first: diagrams saved in this browser, and shared links.
   */
  keepExtraBlockTypes?: boolean
}

/**
 * Checks that something is a well-formed diagram, then completes it. On success the result is a
 * model with nothing missing. When it is not, it lists the problems in plain words and the
 * diagram that was on screen is never touched.
 *
 * A reference to something that is not there, such as a connection to a block that is not in the
 * file or a `parent` that is not a group, is not a reason to refuse the file: that one reference
 * is left out, the rest is loaded, and each one is said in a warning.
 *
 * Throws `CheckerUnavailableError` when the code that checks the diagram could not be loaded.
 */
export async function parseModel(input: unknown, packs: readonly PackManifest[], options?: ParseOptions): Promise<ParseResult> {
  const { parse } = await import('./diagramReader.ts').catch((cause: unknown) => {
    throw new CheckerUnavailableError(cause)
  })
  return parse(input, packs, options)
}

/**
 * Thrown when the code that checks a diagram could not be loaded, for example because the connection dropped or a new
 * version replaced the file. Nothing is known about the diagram then, so a caller must not treat it as a broken one.
 */
export class CheckerUnavailableError extends Error {
  constructor(cause: unknown) {
    super('The part of the app that checks diagrams could not be loaded.', { cause })
    this.name = 'CheckerUnavailableError'
  }
}
