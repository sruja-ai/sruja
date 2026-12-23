import { LIMITS } from './reviewLimits.ts'

/**
 * What the review does not check, said under its questions whether there are any or not (reviewLimits.ts). It is not
 * folded away: a review that asks nothing is when it matters most.
 */
export function ReviewLimits() {
  return (
    <section className="review__limits">
      <h3 className="review__pack-name">What the review does not check</h3>
      <p>The rules cover only the cases they are written for. Beyond those, these are yours to raise:</p>
      <dl>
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
