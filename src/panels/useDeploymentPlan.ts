import { useMemo } from 'react'
import { confirmAmbiguous, diffDeployed } from '../io/deployed/diff.ts'
import { deployedProposal } from '../io/deployed/proposal.ts'
import type { Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'

export function useDeploymentPlan(reviewBase: Model, deployed: Model | null, packs: readonly PackManifest[],
  deployedPacks: readonly PackManifest[], source: string | null, scopeName: string, chosen: Record<string, string>, filename: string) {
  const applyPacks = useMemo(
    () => [...packs, ...deployedPacks.filter((pack) => !packs.some((own) => own.id === pack.id))],
    [packs, deployedPacks],
  )
  const scope = scopeName.trim() === '' ? (source ?? 'deployed') : `${source ?? 'deployed'}:${scopeName.trim()}`
  const diff = useMemo(() => {
    if (!deployed) return null
    const raw = diffDeployed(reviewBase, deployed, applyPacks, reviewBase.deployed, scope)
    return Object.entries(chosen).reduce((read, [deployedName, currentId]) => confirmAmbiguous(read, deployedName, currentId), raw)
  }, [reviewBase, deployed, applyPacks, scope, chosen])
  const plan = useMemo(() => {
    if (!diff) return null
    return deployedProposal(reviewBase, diff, applyPacks, scope, filename)
  }, [reviewBase, diff, applyPacks, scope, filename])
  return { diff, plan, scope, applyPacks }
}
