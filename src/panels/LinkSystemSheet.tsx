import type { DirectorySystem } from '../io/workspaceDirectory.ts'
import type { LinkedSystem } from '../model/types.ts'
import { linkedSystemEntries } from '../model/linkedSystems.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useLinkedSystemNames } from '../state/linkedSystemNames.ts'
import { useDiagram } from '../state/store.ts'
import { teamOriginOf } from '../state/teamOrigin.ts'
import { useUi } from '../state/ui.ts'
import { Dialog } from './Dialog.tsx'
import { DirectoryFinder } from './DirectoryFinder.tsx'
import { SignInButtons } from './SignInButtons.tsx'
import { resultIdOf } from './openDirectorySystem.ts'
import { useWorkspaceAccount } from './useWorkspaceAccount.ts'
import './linked-system.css'

const close = () => useUi.getState().setLinkingSystem(null)

/** Chooses the published system a block stands for, from the Workspace directory. */
export function LinkSystemSheet() {
  const block = useUi((state) => state.linkingSystem)
  const name = useDiagram((state) => state.model.nodes.find((node) => node.id === block)?.name)
  const account = useWorkspaceAccount()
  if (block === null || name === undefined) return null

  return (
    <Dialog title="Link to a published system" onClose={close} wide>
      {account.state === 'signed-out' && (
        <>
          <p className="share__note">Sign in with your Workspace account to find the systems other teams have published.</p>
          <SignInButtons googleOnly />
        </>
      )}
      {account.state === 'no-workspace' && <p className="share__note">{account.note}</p>}
      {account.state === 'ready' && (
        <DirectoryFinder
          key={account.owner}
          intro={`Choose the system “${name}” stands for. Search for a block by name to link directly to it. Only IDs are saved.`}
          drawResult={(system) => <SystemChoice key={system.id} system={system} block={block} />}
        />
      )}
    </Dialog>
  )
}

function SystemChoice({ system, block }: { system: DirectorySystem; block: string }) {
  const links = useDiagram(state => state.model.linkedSystems)
  const current = linkedSystemEntries({ linkedSystems: links }).find(item => item.block === block && item.link === system.id)
  const isChosen = current && !current.target
  const openId = useDiagrams((state) => state.id)
  const isThisDiagram = teamOriginOf(openId)?.share === system.id
  const title = system.title || 'Untitled system'

  const choose = (target?: LinkedSystem['target']) => {
    useLinkedSystemNames.getState().remember(system)
    useDiagram.getState().setLinkedSystem(block, system.id, target)
    close()
    // The button that opened this sheet may have been replaced, so the focus goes to the one in its place.
    requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-link-system]')?.focus())
  }

  return (
    <li className="directory__result">
      <strong>{title}</strong>
      <span className="directory__facts">{system.team || 'Team unknown'}</span>
      {system.purpose !== '' && <p className="directory__purpose">{system.purpose}</p>}
      {isThisDiagram || isChosen ? (
        <span className="directory__facts">{isThisDiagram ? 'This is the diagram you have open.' : 'This block stands for it now.'}</span>
      ) : (
        <button type="button" id={resultIdOf(system.id)} className="button" aria-label={`Link to ${title}, ${system.team || 'team unknown'}`} onClick={() => choose()}>
          Link to this system
        </button>
      )}
      {!isThisDiagram && system.matches.length > 0 && (
        <ul className="directory__matches" aria-label={`Matching blocks in ${title}`}>
          {system.matches.map(match => (
            <li key={(match.diagram ?? '') + ':' + match.block}>
              <button type="button" className="text-button"
                aria-pressed={current?.target?.block === match.block && current.target.diagram === match.diagram}
                onClick={() => choose(match)}>
                Link to {match.name} in {match.diagramName || title} ({match.diagram ? match.diagram + '/' : ''}{match.block})
              </button>
            </li>
          ))}
          {system.matchCount > system.matches.length && <li>Refine your search to see more matches.</li>}
        </ul>
      )}
    </li>
  )
}
