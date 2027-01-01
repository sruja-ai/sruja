import type { ExportFormat } from '../io/exportFile.ts'

/**
 * What the export sheet says when a download could not be made: the format that was chosen, and a
 * way on that is not that format. Kept apart from the sheet so each format's words are read together.
 */
const DOWNLOAD_COULD_NOT_BE_MADE: Record<ExportFormat, string> = {
  svg: 'The SVG could not be made. A PNG or Mermaid may still work.',
  png: 'The PNG could not be made. An SVG or Mermaid may still work.',
  mermaid: 'The text could not be made. Try the download again or copy it.',
  'animated-svg': 'The animated SVG could not be made. A still SVG may still work.',
}

/** The toast for a download of `format` that could not be made, naming a format that may still work. */
export function downloadFailedWords(format: ExportFormat): string {
  return DOWNLOAD_COULD_NOT_BE_MADE[format]
}
