import { Suspense, useEffect, useState } from 'react'
import { firebaseAuth, ownerOf } from '../io/firebaseAuth.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useUi } from '../state/ui.ts'
import { LinkSettingsPart } from './ShareDialogParts.tsx'
import { ShareForm } from './ShareForm.tsx'

export function ShareDialog() {
  const activeDiagram = useDiagrams((state) => state.id)
  const sharing = useUi((state) => state.sharing)
  const publishing = useUi((state) => state.publishing)
  const settingsFor = useUi((state) => state.linkSettings)
  const [person, setPerson] = useState(() => ownerOf(firebaseAuth().current()))
  useEffect(() => {
    if (sharing || publishing) return firebaseAuth().whenChanged((who) => setPerson(ownerOf(who)))
  }, [sharing, publishing])
  if (settingsFor !== null) return (
    <Suspense fallback={null}>
      <LinkSettingsPart key={JSON.stringify([activeDiagram, settingsFor.id])} row={settingsFor} onClose={() => useUi.getState().setLinkSettings(null)} />
    </Suspense>
  )
  if (!sharing && !publishing) return null
  // Not keyed by the diagram: Reload the latest opens another one under the open sheet. Any other move closes the sheet.
  return <ShareForm key={person} />
}
