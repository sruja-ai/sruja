import { useCallback, useRef, useState } from 'react'
import { fetchDependants } from '../io/dependants.ts'
import type { Dependant } from '../io/dependants.ts'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { sharingOn } from '../io/share.ts'
import { formatCheckedDate } from '../model/checked.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useLinkedSystemNames } from '../state/linkedSystemNames.ts'
import { openTeamSystem } from '../state/openTeamSystem.ts'
import { visitOverview } from '../state/overviewNavigation.ts'
import { useTeamLinkRevision } from '../state/publishOffer.ts'
import { originOf } from '../state/teamLinks.ts'
import { useUi } from '../state/ui.ts'
import { teamOriginOf } from '../state/teamOrigin.ts'
import { dependantRefusalWords } from './dependantWords.ts'
import { followForAccount } from './followForAccount.ts'
import type { Followed } from './followForAccount.ts'
import { SignInButtons } from './SignInButtons.tsx'
import { useFollowing } from './useFollowing.ts'
import './workspace-directory.css'

/** How many systems are shown before the rest are asked for. */
const SHOWN_FIRST = 10

/** The other teams' systems that depend on the published system on show, in its Overview. Draws nothing for a system with no team link. */
export function DependantSystems({ rootId }: { rootId: string }) {
  const openId = useDiagrams((state) => state.id)
  // Publishing from here, or stopping the link, changes which link there is to ask about.
  useTeamLinkRevision()
  const share = (originOf(rootId) ?? teamOriginOf(openId))?.share
  if (share === undefined || !sharingOn() || !firebaseAuth().available) return null
  // Another link starts anew, so the systems of the last one are never shown under it.
  return <Dependants key={share} share={share} />
}

function Dependants({ share }: { share: string }) {
  const openId = useDiagrams((state) => state.id)
  const follow = useCallback((tell: (state: Followed<Dependant[] | null>) => void) => followForAccount((token) => fetchDependants(share, token), tell), [share])
  const { status, heard, refusal, refresh } = useFollowing(follow, { status: 'loading', heard: null, refusal: null })
  const heading = useRef<HTMLHeadingElement>(null)
  // The service has this switched off.
  if (status === 'ready' && heard === null) return null

  const retry = () => {
    // The button that was pressed goes away while the answer is on its way.
    heading.current?.focus()
    refresh()
  }
  const said =
    status === 'signed-out' ? 'Sign in to see which systems depend on this one.'
    : refusal !== null ? dependantRefusalWords(refusal)
    : heard === null ? 'Looking…'
    : heard.length === 0 ? 'None found. This system has to be in the directory too.'
    : ''
  return (
    <section className="overview__section" aria-labelledby="overview-dependants-heading">
      <h3 className="overview__subheading" id="overview-dependants-heading" ref={heading} tabIndex={-1}>
        Who depends on this system
      </h3>
      <p className="overview__note">Declared dependencies from systems you can open in the directory. Older systems appear after their next publish.</p>
      {import.meta.env.VITE_VERSION_REVIEW === '1' && !!heard?.length && teamOriginOf(openId)?.share === share && (
        <button type="button" className="button directory__more" onClick={() => {
          if (teamOriginOf(useDiagrams.getState().id)?.share === share) useUi.getState().setVersionReview(true)
        }}>Review this system with affected teams</button>
      )}
      <p className={refusal === null ? 'share__note' : 'share__note is-warning'} role="status">
        {said}
      </p>
      {(status === 'signed-out' || refusal === 'word' || refusal === 'team') && <SignInButtons googleOnly then={status === 'signed-out' ? undefined : retry} />}
      {refusal !== null && refusal !== 'word' && refusal !== 'team' && (
        <button type="button" className="button directory__more" onClick={retry}>
          Try again
        </button>
      )}
      {heard !== null && heard.length > 0 && <DependantList systems={heard} onGone={refresh} />}
    </section>
  )
}

function DependantList({ systems, onGone }: { systems: readonly Dependant[]; onGone: () => void }) {
  const [showsAll, setShowsAll] = useState(false)
  const opening = useLinkedSystemNames((state) => state.opening)
  const list = useRef<HTMLUListElement>(null)

  const open = async ({ id, title }: Dependant) => {
    if (opening !== null) return
    const isOpen = await openTeamSystem({
      link: id,
      title,
      goBack: async (from) => {
        await useDiagrams.getState().open(from)
        if (useDiagrams.getState().id === from) visitOverview()
      },
    })
    // The link may have been stopped, or closed to this person, since the list was read.
    if (!isOpen) onGone()
  }

  const showAll = () => {
    setShowsAll(true)
    // The button goes away, so the focus moves to the first system it added.
    requestAnimationFrame(() => list.current?.querySelectorAll<HTMLElement>('.directory__title')[SHOWN_FIRST]?.focus())
  }

  return (
    <>
      <ul className="directory__results" ref={list}>
        {(showsAll ? systems : systems.slice(0, SHOWN_FIRST)).map((system) => (
          <li key={system.id} className="directory__result">
            <button type="button" className="directory__title text-button" aria-disabled={opening !== null} onClick={() => void open(system)}>
              {system.title || 'Untitled system'}
            </button>
            <span className="directory__facts">
              {opening === system.id ? 'Opening…' : `Version ${system.version} · ${system.team || 'Team unknown'}${system.publishedAt === '' ? '' : ` · Published ${formatCheckedDate(system.publishedAt)}`}`}
            </span>
          </li>
        ))}
      </ul>
      {!showsAll && systems.length > SHOWN_FIRST && (
        <button type="button" className="button directory__more" onClick={showAll}>
          Show all {systems.length}
        </button>
      )}
    </>
  )
}
