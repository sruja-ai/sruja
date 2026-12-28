import { useRef, useState } from 'react'

export function EmbedCode({ code }: { code: string }) {
  const field = useRef<HTMLTextAreaElement>(null)
  const [status, setStatus] = useState('')
  return <>
    <textarea ref={field} name="embed-code" className="text-input" aria-label="Player HTML" rows={4} readOnly value={code} onFocus={event => event.currentTarget.select()} />
    <button className="button" type="button" onClick={async () => {
      try {
        await navigator.clipboard.writeText(code)
        setStatus('Copied')
      } catch {
        field.current?.select()
        setStatus('Copy the selected HTML manually.')
      }
    }}>Copy embed code</button>
    <span role="status">{status}</span>
  </>
}
