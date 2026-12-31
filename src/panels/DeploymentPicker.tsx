import { useRef } from 'react'
import type { useDeploymentFile } from './useDeploymentFile.ts'

type Props = { id: string; selection: ReturnType<typeof useDeploymentFile>; clearError: () => void }

export function DeploymentPicker({ id, selection, clearError }: Props) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <input
        ref={input}
        id={id}
        type="file"
        accept=".yml,.yaml,.json"
        hidden
        onChange={event => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (!file) return
          clearError()
          void selection.choose(file)
        }}
      />
      <button type="button" className="button" onClick={() => input.current?.click()}>
        {selection.reading ? `Reading ${selection.reading}…` : selection.file ? `Chosen: ${selection.file} (change…)` : 'Choose deployed file…'}
      </button>
    </>
  )
}
