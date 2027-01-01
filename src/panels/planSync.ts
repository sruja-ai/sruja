import { createContext } from 'react'
import type { PlanInfo } from '../io/accountPlans.ts'
import type { PlanBundle } from '../io/planBundle.ts'
import type { ImplementationItem } from '../model/implementationProgress.ts'

export const PlanSync = createContext<{
  identity: string
  busy: boolean
  bundle?: PlanBundle
  upload(bundle: PlanBundle, previous?: PlanInfo): void
  plans?: PlanInfo[]
  browse(): void
  persist(items: ImplementationItem[] | null): Promise<boolean>
} | null>(null)
