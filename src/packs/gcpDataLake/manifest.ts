import type { PackManifest } from '../types.ts'
import { dataLakeExample } from './example.ts'
import { palette, propertyExtensions } from './palette.ts'
import { rules } from './rules.ts'
import { layers, starters, suggestions } from './starters.ts'

/**
 * A data lake on Google Cloud, as building blocks: the services to draw one with, the stages it is
 * drawn in, what tends to come after what, a piece to drop in whole, a sample, and seven questions
 * for its review. The questions are prompts for a conversation, and every reference in them is for
 * orientation only.
 */

/** The pack's manifest. A pack folder is picked up by its `manifest.ts` exporting `manifest` under this name. */
export const manifest: PackManifest = {
  id: 'gcp-data-lake',
  name: 'GCP data lake',
  version: '0.1.0',
  author: 'Sruja',
  description: 'Google Cloud data services for a data lake: sources, ingestion, storage in zones, processing, serving, and the governance across them.',
  licence: 'MIT',
  requires: ['core'],
  notice: 'Design prompts only. Service names and behaviours were checked against Google Cloud\u2019s documentation in December 2026; confirm them before you rely on them.',
  palette,
  propertyExtensions,
  rules,
  layers,
  suggestions,
  starters,
  examples: [dataLakeExample],
}
