/** Ignore unrelated renders until the test edit reaches the model. */
export function throwOnSmokeEdit(nodeCount: number): void {
  const target = (globalThis as { srujaSmokeCrash?: number }).srujaSmokeCrash
  if (target === nodeCount) throw new Error('Simulated render error after adding a block')
}
