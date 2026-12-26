export const SUPPORTED_DIAGRAM_VERSION = 1

function stripControlChars(text: string): string {
  let out = ''
  for (const ch of text) {
    const code = ch.charCodeAt(0)
    out += code < 0x20 || (code >= 0x7f && code <= 0x9f) ? ' ' : ch
  }
  return out
}

function describeDetectedVersion(value: unknown): string {
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'not a finite number'
  if (typeof value === 'string') {
    const clean = stripControlChars(value.slice(0, 41))
    return JSON.stringify(clean.length > 40 ? `${clean.slice(0, 40)}…` : clean)
  }
  if (typeof value === 'boolean' || value === null) return JSON.stringify(value)
  if (Array.isArray(value)) return 'an array'
  if (typeof value === 'object') return 'an object'
  return String(value)
}

export function unsupportedVersionError(version: unknown): string {
  const detected = describeDetectedVersion(version)
  const recovery =
    typeof version === 'number' && Number.isInteger(version) && version > SUPPORTED_DIAGRAM_VERSION
      ? `Upgrade Sruja to a release that supports version ${detected}, or restore a backup saved in version ${SUPPORTED_DIAGRAM_VERSION}.`
      : typeof version === 'number' && Number.isInteger(version) && version < SUPPORTED_DIAGRAM_VERSION
        ? `Open it in a release that supports version ${detected} to upgrade a copy, or restore a backup saved in version ${SUPPORTED_DIAGRAM_VERSION}.`
        : `Check that it is a diagram file, upgrade Sruja if it came from a newer release, or restore a backup saved in version ${SUPPORTED_DIAGRAM_VERSION}.`
  return [
    `version: unsupported diagram version ${detected} (supported: ${SUPPORTED_DIAGRAM_VERSION}).`,
    `Keep the original file unchanged. ${recovery}`,
  ].join('\n')
}
