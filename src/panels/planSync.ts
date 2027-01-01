import { createContext } from 'react'
import type { Selection } from '../io/selectiveRestore.ts'
import type { PlanInfo } from '../io/accountPlans.ts'
import type { PlanBundle } from '../io/planBundle.ts'
import type { ProgressSync } from '../io/progressSync.ts'

export const PlanSync = createContext<{
  identity: string
  busy: boolean
  editingDesign?: boolean
  bundle?: PlanBundle
  upload(bundle: PlanBundle, previous?: PlanInfo): void
  plans?: PlanInfo[]
  browse(): void
  engine?: ProgressSync
  restored?: 'device' | 'account'
  restoreRevision?: (id: string, selection?: readonly Selection[]) => Promise<void>
  remove(): Promise<boolean>
} | null>(null)
