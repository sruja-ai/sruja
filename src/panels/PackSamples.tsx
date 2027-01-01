import { useLayoutEffect, useRef, useState } from 'react'
import { packExamples } from '../packs/exampleCatalog.ts'
import { bundledPackExamples, openExample } from '../state/examples.ts'
import { SampleButton } from './SampleButton.tsx'
import { PART_UNAVAILABLE_MSG } from './lazyPart.ts'

export function PackSamples({ close }: { close: () => void }) {
  const [loading, setLoading] = useState('')
  const [unavailable, setUnavailable] = useState(false)
  const request = useRef(0)
  useLayoutEffect(() => () => { request.current++ }, [])

  async function choose(id: string, packId: string) {
    const current = ++request.current
    setLoading(id)
    setUnavailable(false)
    const samples = await bundledPackExamples().catch(() => [])
    // Closing the Library, collapsing Examples or picking another item cancels this choice.
    if (request.current !== current) return
    const sample = samples.find(item => item.id === id && item.packId === packId)
    if (!sample) {
      setLoading('')
      setUnavailable(true)
      return
    }
    close()
    await openExample(sample)
  }

  return (
    <>
      {packExamples.map(sample => (
        <SampleButton key={sample.id} sample={sample} busy={loading === sample.id} onOpen={() => void choose(sample.id, sample.packId)} />
      ))}
      {unavailable && <li role="alert">{PART_UNAVAILABLE_MSG}</li>}
    </>
  )
}
