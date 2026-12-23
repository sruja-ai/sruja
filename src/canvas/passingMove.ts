/*
 * Moves of the camera made only to look at something, such as another place a link is used. The view of the diagram
 * stays saved as the person left it, so these are not kept (useKeptView.ts). Moving the view by hand afterwards is.
 */

let going = 0

/** Whether a move that is not to be kept is going on, or has ended and is still to be reported. */
export function isPassingMove(): boolean {
  return going > 0
}

/** Runs a move of the camera without its end being kept as the diagram's view. `move` settles when the camera stops, or is stopped. */
export async function movePassing(move: () => Promise<unknown>): Promise<void> {
  going += 1
  try {
    await move()
  } finally {
    // React Flow reports the end of a move in a timer it sets before the move settles, so this one runs after it.
    setTimeout(() => {
      going -= 1
    }, 0)
  }
}
