import { CircleExclamationPoint, Package, RotateCw, Sparkles } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { core } from '../packs/core/manifest.ts'
import { READINESS_RULES, readinessProfileOn } from '../packs/core/readiness.ts'
import { packRegistry } from '../packs/appRegistry.ts'
import type { BundledPack, LeftOut } from '../packs/registry.ts'
import { describeLeftOut } from '../packs/registry.ts'
import { openExample } from '../state/examples.ts'
import { retryPacks } from '../state/packRetry.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { Switch } from './fields.tsx'

/*
 * The packs this diagram runs with: the switches, each pack's sample, and the questions a pack brings
 * that can be turned off. The diagram's own page holds them (the packs left the top bar), and both
 * the blocks panel's foot and the review's head are links here.
 */

/** What the model holds where no rule has been switched off: none. */
const NO_RULES: readonly string[] = []

export function PacksPanel() {
  const listed = useDiagram((state) => state.model.packs)
  const activePacks = useDiagram((state) => state.packs)
  const enabledRules = useDiagram((state) => state.model.enabledRules ?? NO_RULES)
  const optionalRules = activePacks.flatMap((pack) => (pack.rules ?? []).filter((rule) => rule.defaultOff === true))
  const readinessOn = useDiagram((state) => readinessProfileOn(state.model))
  const [bundled, setBundled] = useState<BundledPack[] | null>(null)
  const [unavailable, setUnavailable] = useState<LeftOut[]>([])
  const policiesHeadingId = useId()

  useEffect(() => {
    void packRegistry.list().then((packs) => {
      setBundled(packs)
      setUnavailable(packRegistry.activeFor(listed).leftOut)
    })
  // The active packs change when a retry brings one in, and the list is read again then.
  }, [listed, activePacks])

  const toggle = async (id: string, on: boolean) => {
    const result = await useDiagram.getState().setPackActive(id, on)
    if (!result.ok) useUi.getState().toast('error', result.error)
  }

  return (
    <section className="packs-panel" aria-label="Packs">
      <p className="share__note">
        <Package size={14} aria-hidden="true" /> A pack adds blocks, properties and questions. What you switch on is saved with the diagram, so whoever opens it is asked the same things.
      </p>

      {!bundled && <p className="share__note">Loading packs…</p>}
      {bundled && (
        <ul className="packs">
          {bundled.map((entry) => (
            <li key={entry.id} className="pack">
              <div className="pack__body">
                <span className="pack__name">
                  {entry.pack?.name ?? entry.id}
                  <span className="pack__version">{entry.pack?.version ?? ''}</span>
                </span>
                {entry.pack && <span className="pack__description">{entry.pack.description}</span>}
                {/* A pack with a sample diagram offers it here, whether or not it is switched on: the sample switches it on for its own diagram. */}
                {entry.pack?.examples?.map((example) => (
                  <button
                    key={example.id}
                    type="button"
                    className="pack__sample"
                    onClick={() => void openExample(example)}
                  >
                    <Sparkles size={14} aria-hidden="true" />
                    Open the sample: {example.name}
                  </button>
                ))}
                {entry.problems.length > 0 && (
                  <span className="pack__problem" role="status">
                    <CircleExclamationPoint size={12} aria-hidden="true" />
                    This pack could not be loaded: {entry.problems[0]}
                  </span>
                )}
                {entry.canRetry && (
                  <button type="button" className="pack__sample" aria-label={`Try loading ${entry.id} again`} onClick={() => void retryPacks()}>
                    <RotateCw size={14} aria-hidden="true" />
                    Try again
                  </button>
                )}
              </div>
              {entry.pack ? (
                <Switch
                  checked={entry.id === core.id || listed?.some((ref) => ref.id === entry.id) === true}
                  disabled={entry.id === core.id}
                  label={entry.id === core.id ? `${entry.pack.name} (always on)` : entry.pack.name}
                  onChange={(on) => void toggle(entry.id, on)}
                />
              ) : (
                <span className="pack__off" title="This pack cannot be switched on">
                  Off
                </span>
              )}
            </li>
          ))}
          {unavailable.map((leftOut) => (
            <li key={leftOut.id} className="pack pack--unavailable">
              <div className="pack__body">
                <span className="pack__name">{leftOut.id}</span>
                <span className="pack__description">{describeLeftOut(leftOut)}</span>
              </div>
            </li>
          ))}
        </ul>
      )}

      {READINESS_RULES.every((rule) => optionalRules.some((option) => option.id === rule)) && (
        <div className="packs__optional">
          <h3 className="packs__heading">Production readiness</h3>
          <ul className="packs">
            <li className="pack">
              <div className="pack__body">
                <span className="pack__name">Production readiness</span>
                <span className="pack__description">Who owns each component, where its runbook is, and where its health can be checked — the three together, for a system on its way to production. Each question stays available on its own below.</span>
              </div>
              <Switch checked={readinessOn} label="Production readiness" onChange={(on) => useDiagram.getState().setReadinessProfile(on)} />
            </li>
          </ul>
        </div>
      )}

      {optionalRules.length > 0 && (
        <div className="packs__optional">
          <h3 className="packs__heading">Optional questions</h3>
          <ul className="packs">
            {optionalRules.map((rule) => (
              <li key={rule.id} className="pack">
                <div className="pack__body">
                  <span className="pack__name">{rule.question}</span>
                  <span className="pack__description">{rule.why}</span>
                </div>
                <Switch
                  checked={enabledRules.includes(rule.id)}
                  label={rule.question}
                  onChange={(on) => useDiagram.getState().setRuleEnabled(rule.id, on)}
                />
              </li>
            ))}
          </ul>
        </div>
      )}

      <section className="packs__optional" aria-labelledby={policiesHeadingId}>
        <h3 id={policiesHeadingId} className="packs__heading">Company policies</h3>
        <div className="packs__policy">
          <p className="share__note">
            No code or pull request is needed. Create or import a policy for advisory design checks — they do not block CI (only pack invariants do). New or imported policies stay in this session until you add them to this diagram’s review to save them with the file.
          </p>
          <p className="share__note">
            Policy checks on the owner property read a block or connection’s owner property, separate from Owner in About (used by Production readiness).
          </p>
          <button
            type="button"
            className="button"
            onClick={() => useUi.getState().setChecking(true)}
          >
            Create or import a policy
          </button>
        </div>
      </section>

      <p className="share__note">
        <span className="pack__legend">Core is always on.</span> Built-in packs are part of the build and are added by pull request; use Company policies above for team checks without code.
      </p>
    </section>
  )
}
