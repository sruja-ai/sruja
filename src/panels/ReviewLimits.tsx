import { useMemo } from 'react'
import type { ModelNode } from '../model/types.ts'
import { GENERAL_KIND } from '../packs/generalKind.ts'
import { isKindOf } from '../packs/resolve.ts'
import type { PackManifest } from '../packs/types.ts'
import { LIMITS } from './reviewLimits.ts'

/**
 * What the review does not check, said under its questions whether there are any or not (reviewLimits.ts). It is not
 * folded away: a review that asks nothing is when it matters most.
 */
export function ReviewLimits({ nodes, packs }: { nodes: readonly ModelNode[]; packs: readonly PackManifest[] }) {
  const generalCount = useMemo(() => nodes.filter((node) => isKindOf(packs, node.type, GENERAL_KIND)).length, [nodes, packs])
  return (
    <section className="review__limits">
      <h3 className="review__pack-name">What the review does not check</h3>
      <p>The rules cover only the cases they are written for. Beyond those, these are yours to raise:</p>
      <dl>
        {generalCount > 0 && (
          <div>
            <dt>{generalCount === 1 ? '1 General block' : `${generalCount} General blocks`} in this diagram</dt>
            <dd>Built-in questions do not cover {generalCount === 1 ? 'its type' : 'their types'}. Your team’s policies can.</dd>
          </div>
        )}
        {LIMITS.map(({ area, said }) => (
          <div key={area}>
            <dt>{area}</dt>
            <dd>{said}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
