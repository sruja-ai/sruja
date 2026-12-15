import { CircleExclamationPoint, Package, Sparkles } from 'lucide-react'
import { useReactFlow } from '@xyflow/react'
import { useEffect, useState } from 'react'
import type { BundledPack, LeftOut } from '../packs/registry.ts'
import { describeLeftOut, packRegistry } from '../packs/registry.ts'
import { core } from '../packs/core/manifest.ts'
import { openSample } from '../canvas/focus.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { Switch } from './fields.tsx'
import { Popover } from './Popover.tsx'
import { usePopover } from './popover.ts'

/** What a diagram with no rule choices of its own is read against. Kept outside the component: a fresh array in the
   selector would differ from the last on every store call, and the menu would re-render forever. */
const NO_RULES: readonly string[] = []

/**
 * The menu of packs: what each one adds, and a switch that turns it on or off for this diagram.
 * Core is always on. The bundled packs are loaded the first time the menu opens.
 */
export function PacksMenu() {
  const popover = usePopover()
  const flow = useReactFlow()
  const listed = useDiagram((state) => state.model.packs)
  const activePacks = useDiagram((state) => state.packs)
  const enabledRules = useDiagram((state) => state.model.enabledRules ?? NO_RULES)
  const optionalRules = activePacks.flatMap((pack) => (pack.rules ?? []).filter((rule) => rule.defaultOff === true))
  const [bundled, setBundled] = useState<BundledPack[] | null>(null)
  const [unavailable, setUnavailable] = useState<LeftOut[]>([])

  useEffect(() => {
    if (!popover.open) return
    void packRegistry.list().then((packs) => {
      setBundled(packs)
      setUnavailable(packRegistry.activeFor(listed).leftOut)
    })
  }, [popover.open, listed])

  const toggle = async (id: string, on: boolean) => {
    const result = await useDiagram.getState().setPackActive(id, on)
    if (!result.ok) useUi.getState().toast('error', result.error)
  }

  return (
    <Popover popover={popover} label="Packs" icon={<Package size={16} />} wide>
      <h2 className="popover__title">Packs</h2>
      <p className="popover__text">
        A pack adds blocks, properties and questions. What you switch on is saved with the diagram, so whoever opens it is asked the same things.
      </p>

      {!bundled && <p className="popover__text">Loading packs…</p>}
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
                    onClick={() => {
                      openSample({ ...example, packId: entry.id, packName: entry.pack?.name ?? entry.id }, flow)
                      popover.close()
                    }}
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

      <p className="popover__foot">
        <span className="pack__legend">Core is always on.</span> Packs are part of the build and are added by pull request.
      </p>
    </Popover>
  )
}
