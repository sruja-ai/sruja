import type { DiagramSummary } from '../io/storage.ts'
import { useUi } from '../state/ui.ts'
import './targetComparison.css'

type Props = {
  openName: string
  options: readonly DiagramSummary[]
  picked: DiagramSummary | null
  pick: (option: DiagramSummary) => void
  reverse: boolean
  swap: () => void
}

export function TargetPicker({ openName, options, picked, pick, reverse, swap }: Props) {
  const open = <div><strong>{openName}</strong> · open diagram</div>
  const choose = (
    <select name="comparison-design" className="text-input" aria-label={reverse ? 'Current diagram' : 'Target diagram'}
      value={picked?.id ?? ''} onChange={event => {
        const choice = options.find(option => option.id === event.target.value)
        if (choice) pick(choice)
      }}>
      <option value="" disabled>Choose a saved diagram</option>
      {options.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
    </select>
  )
  return (
    <div className="target-picker">
      {options.length > 0 && <>
        <div className="target-pair">
          <div><h3>Current</h3>{reverse ? choose : open}</div>
          <button type="button" className="button" onClick={swap}>Swap roles</button>
          <div><h3>Target</h3>{reverse ? open : choose}</div>
        </div>
        <p>Compare one diagram at a time. These roles describe your design intent. Neither drawing changes.</p>
      </>}
      {!picked && <>
        <p>Need a target? Duplicate the system in the Library, edit the copy, then compare it with the original. If the copy is open, swap roles.</p>
        <button type="button" className="button" onClick={() => {
          useUi.getState().setComparing(false)
          useUi.getState().setLibrary(true)
        }}>Open Library</button>
      </>}
    </div>
  )
}
