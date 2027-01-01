import { describe, expect, it } from 'vitest'
import { downloadFailedWords } from './exportWords.ts'

// The sheet used to say "An SVG or Mermaid may still work" whatever the format, and to close, so a
// person exporting an SVG was told to try an SVG and had to open the sheet again to do it.
describe('what the export sheet says when a download fails', () => {
  it('names the format that was chosen and one that may still work', () => {
    expect(downloadFailedWords('animated-svg')).toBe('The animated SVG could not be made. A still SVG may still work.')
    expect(downloadFailedWords('svg')).toBe('The SVG could not be made. A PNG or Mermaid may still work.')
    expect(downloadFailedWords('png')).toBe('The PNG could not be made. An SVG or Mermaid may still work.')
  })

  it('offers the way on that is not a download when the text itself fails', () => {
    expect(downloadFailedWords('mermaid')).toBe('The text could not be made. Try the download again or copy it.')
  })
})
