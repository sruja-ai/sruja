/**
 * Returns a function that runs one request at a time and ignores another until the first has ended. Each request
 * reports from the state it started with, so one that ends late would put the sheet back on an older version.
 */
export function oneAtATime(): (request: () => Promise<void>) => void {
  let running = false
  return (request) => {
    if (running) return
    running = true
    void request().finally(() => {
      running = false
    })
  }
}
