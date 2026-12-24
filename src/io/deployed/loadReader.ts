/** Fetches the reader of deployment files, which is not part of the first load. Rejects with a message to show when it cannot be fetched. */
export async function loadDeployedReader() {
  try {
    return (await import('./readDeployed.ts')).readDeployedFile
  } catch {
    throw new Error('Part of the app that reads this file could not be loaded. Check the connection, then reload the page.')
  }
}
