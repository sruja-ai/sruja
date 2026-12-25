import { linkedSystemEntries } from '../model/linkedSystems.ts'
import { useDiagram } from './store.ts'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { useDiagrams } from './diagrams.ts'
import { useLinkedSystemNames } from './linkedSystemNames.ts'
import { openTeamSystem } from './openTeamSystem.ts'

/** Opens the system a block stands for, with a way back to the block. */
export async function openLinkedSystem(link: string, block: string): Promise<void> {
  const { names, opening, forget } = useLinkedSystemNames.getState()
  if (opening !== null) return
  const isOpen = await openTeamSystem({
    link,
    title: names[link]?.title,
    target: linkedSystemEntries(useDiagram.getState().model).find(entry => entry.block === block && entry.link === link)?.target,
    goBack: (id) => useDiagrams.getState().open(id, { selected: { nodes: [block], edges: [] } }),
  })
  // The name is looked up again, since access may have been taken away after it was read.
  if (!isOpen && firebaseAuth().current() !== null) await forget(link)
}
