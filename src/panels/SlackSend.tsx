import { useState } from 'react'

type Props = {
  reviewer: string
  channels: string
  previews: boolean
  busy: string | null
  send: (preview: boolean, animated: boolean) => void
}

export function SlackSend({ reviewer, channels, previews, busy, send }: Props) {
  const [include, setInclude] = useState(false)
  const [animated, animate] = useState(false)
  return <>
    {previews && <label className="share__note">
      <input name="slackPreview" type="checkbox" checked={include} disabled={!!busy} onChange={event => { setInclude(event.target.checked); animate(false) }} />
      Include a diagram preview in Slack for {reviewer}. Slack may retain block names, connections and their labels after access is removed, even if the message never arrives.
    </label>}
    {previews && include && <label className="share__note">
      <input name="slackAnimation" type="checkbox" checked={animated} disabled={!!busy} onChange={event => animate(event.target.checked)} />
      Send an animated 3D overview instead. Motion illustrates connections. Unsupported diagrams send only the link.
    </label>}
    <button type="button" className="button" aria-label={`Notify ${reviewer} in ${channels}`} aria-disabled={!!busy} onClick={() => {
      if (busy) return
      setInclude(false)
      animate(false)
      send(previews && include, previews && include && animated)
    }}>
      {busy === reviewer ? 'Sending…' : 'Notify in ' + channels}
    </button>
  </>
}
