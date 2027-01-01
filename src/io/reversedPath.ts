/*
 * The one path rewrite the emitter needs beside the router's own: a run walked back is the same
 * line the other way, so the file carries the line once and its dot walks it in either direction.
 */

/**
 * The same line walked the other way, for a dot that goes back along it. The router writes only
 * the four commands the reader of a route accepts, and each is turned round by swapping its
 * control points with its ends.
 */
export function reversedPath(d: string): string {
  const commands: { letter: string; numbers: number[] }[] = []
  for (const [, letter, rest] of d.matchAll(/([MLQC])([^MLQC]+)/g)) commands.push({ letter: letter!, numbers: rest!.trim().split(/[\s,]+/).map(Number) })
  if (commands.length < 2) return d
  const endOf = (index: number): [number, number] => {
    const own = commands[index]!
    return own.letter === 'C' || own.letter === 'Q' ? [own.numbers.at(-2)!, own.numbers.at(-1)!] : [own.numbers[0]!, own.numbers[1]!]
  }
  const parts: string[] = []
  const [lastX, lastY] = endOf(commands.length - 1)
  parts.push(`M${lastX} ${lastY}`)
  for (let at = commands.length - 1; at >= 1; at -= 1) {
    const own = commands[at]!
    const [x, y] = endOf(at - 1)
    const numbers = own.numbers
    if (own.letter === 'C') parts.push(`C${numbers[2]} ${numbers[3]} ${numbers[0]} ${numbers[1]} ${x} ${y}`)
    else if (own.letter === 'Q') parts.push(`Q${numbers[0]} ${numbers[1]} ${x} ${y}`)
    else parts.push(`L${x} ${y}`)
  }
  return parts.join('')
}
