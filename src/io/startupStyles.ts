/** A rejected stylesheet request can still leave a sheet object with no readable rules. */
function hasStartupRules(link: HTMLLinkElement): boolean {
  try {
    return (link.sheet?.cssRules.length ?? 0) > 0
  } catch {
    return false
  }
}

/** Waits for the entry styles before mounting the canvas, whose measurements are saved. */
export async function requireStartupStyles(): Promise<void> {
  const links = [...document.head.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')]
  if (links.every(hasStartupRules)) return
  if (document.readyState !== 'complete') {
    await new Promise<void>((resolve) => window.addEventListener('load', () => resolve(), { once: true }))
  }
  if (!links.every(hasStartupRules)) {
    throw new Error('A stylesheet needed to start the app could not be loaded.')
  }
}
