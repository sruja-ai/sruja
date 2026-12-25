import type { DirectorySystem } from '../io/workspaceDirectory.ts'
import { linkedSystemOf } from '../model/linkedSystems.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useLinkedSystemNames } from '../state/linkedSystemNames.ts'
import { useDiagram } from '../state/store.ts'
import { teamOriginOf } from '../state/teamOrigin.ts'
import { useUi } from '../state/ui.ts'
import { Dialog } from './Dialog.tsx'
import { DirectoryFinder } from './DirectoryFinder.tsx'
import { SignInWithGoogle } from './MyLinks.tsx'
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
          <SignInWithGoogle />
        </>
      )}
      {account.state === 'no-workspace' && <p className="share__note">{account.note}</p>}
      {account.state === 'ready' && (
        <DirectoryFinder
          key={account.owner}
          intro={`Choose the system “${name}” stands for. The block keeps its own name, and people who can open that system can go to it from the block.`}
          drawResult={(system) => <SystemChoice key={system.id} system={system} block={block} />}
        />
      )}
    </Dialog>
  )
}

function SystemChoice({ system, block }: { system: DirectorySystem; block: string }) {
  const isChosen = useDiagram((state) => linkedSystemOf(state.model, block) === system.id)
  const openId = useDiagrams((state) => state.id)
  const isThisDiagram = teamOriginOf(openId)?.share === system.id
  const title = system.title || 'Untitled system'

  const choose = () => {
    useLinkedSystemNames.getState().remember(system)
    useDiagram.getState().setLinkedSystem(block, system.id)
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
        <button type="button" id={resultIdOf(system.id)} className="button" aria-label={`Link to ${title}, ${system.team || 'team unknown'}`} onClick={choose}>
          Link to this system
        </button>
      )}
    </li>
  )
}
