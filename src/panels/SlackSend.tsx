import { useState } from 'react'

type Props = {
  reviewer: string
  channels: string
  previews: boolean
  busy: string | null
  send: (preview: boolean) => void
}

export function SlackSend({ reviewer, channels, previews, busy, send }: Props) {
  const [include, setInclude] = useState(false)
  return <>
    {previews && <label className="share__note">
      <input name="slackPreview" type="checkbox" checked={include} disabled={!!busy} onChange={event => setInclude(event.target.checked)} />
      Include a diagram preview in Slack for {reviewer}. Slack may retain block names, connections and their labels after access is removed, even if the message never arrives.
    </label>}
    <button type="button" className="button" aria-label={`Notify ${reviewer} in ${channels}`} aria-disabled={!!busy} onClick={() => {
      if (busy) return
      setInclude(false)
      send(previews && include)
    }}>
      {busy === reviewer ? 'Sending…' : 'Notify in ' + channels}
    </button>
  </>
}
