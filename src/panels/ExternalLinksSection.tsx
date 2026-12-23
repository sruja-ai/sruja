import { useEffect, useId, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { Copy, ExternalLink as OpenIcon, Link2, Trash2, Waypoints } from 'lucide-react'
import { copyText } from '../io/systemClipboard.ts'
import { externalLinksOf, readExternalUrl } from '../model/externalLinks.ts'
import type { ExternalLinkTarget, ExternalUrlRefusal } from '../model/externalLinks.ts'
import type { ExternalLink } from '../model/types.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { ExternalLinkPlaces } from './ExternalLinkPlaces.tsx'
import { FormSection } from './fields.tsx'
import { IconButton } from './IconButton.tsx'
import './external-links.css'

const URL_REFUSED: Record<ExternalUrlRefusal, string> = {
  empty: 'Paste the address of the record.',
  scheme: 'Start the address with https:// or http://.',
  shape: 'This is not a whole web address. Copy it again from the page.',
  credentials: 'This address holds a user name or password. Remove the part before the @.',
}

/** The links from a block, a connection, a flow or the diagram to records kept elsewhere. Nothing is fetched: an address opens only when pressed. */
export function ExternalLinksSection({ target }: { target: ExternalLinkTarget }) {
  const links = useDiagram((state) => externalLinksOf(state.model, target))
  const [adding, setAdding] = useState(false)
  const addButton = useRef<HTMLButtonElement>(null)
  const focusAddButton = useRef(false)

  // The control that had the focus is gone after saving, cancelling or removing, so the focus goes to the add button.
  useEffect(() => {
    if (!focusAddButton.current) return
    focusAddButton.current = false
    addButton.current?.focus()
  })

  const closeForm = () => {
    focusAddButton.current = true
    setAdding(false)
  }
  const remove = (link: ExternalLink) => {
    focusAddButton.current = true
    useDiagram.getState().removeExternalLink(target, link.url)
    useUi.getState().toast('info', 'Link removed from the diagram. The record it led to is unchanged.')
  }

  return (
    <FormSection title="Links">
      {links.length > 0 && (
        <ul className="external-links">
          {links.map((link) => (
            <ExternalLinkRow key={link.url} link={link} target={target} onRemove={() => remove(link)} />
          ))}
        </ul>
      )}
      {adding ? (
        <AddExternalLink target={target} links={links} onClose={closeForm} />
      ) : (
        <button ref={addButton} type="button" className="button" onClick={() => setAdding(true)}>
          <Link2 size={14} aria-hidden="true" />
          Add a link
        </button>
      )}
    </FormSection>
  )
}

function ExternalLinkRow({ link, target, onRemove }: { link: ExternalLink; target: ExternalLinkTarget; onRemove: () => void }) {
  const read = readExternalUrl(link.url)
  if (!read.ok) return null
  const name = link.label ?? link.url
  const copy = async () => {
    const copied = await copyText(link.url)
    useUi.getState().toast(copied ? 'info' : 'error', copied ? 'The address is on the clipboard.' : 'The browser did not allow copying. Open the link and copy its address there.')
  }
  return (
    <li className="external-links__row">
      <a className="external-links__open" data-link={link.url} href={read.url} target="_blank" rel="noopener noreferrer">
        <span className="external-links__name">{name}</span>
        <span className="external-links__host">
          {read.host}
          <OpenIcon size={12} aria-hidden="true" />
        </span>
        <span className="visually-hidden">(opens in a new tab)</span>
      </a>
      <IconButton label={`Copy address of ${name}`} tip="Copy address" onClick={() => void copy()}>
        <Copy size={14} aria-hidden="true" />
      </IconButton>
      <IconButton label={`Remove link ${name}`} tip="Remove link" onClick={onRemove}>
        <Trash2 size={14} aria-hidden="true" />
      </IconButton>
      <ExternalLinkPlaces url={link.url} name={name} target={target} />
      <button
        type="button"
        className="external-links__touches link-button"
        aria-label={`What this link touches: ${name}`}
        onClick={(event) => {
          // Safari leaves a pressed button without the focus, and the sheet gives it back to what had it.
          event.currentTarget.focus()
          useUi.getState().setLinkImpact({ url: link.url, name })
        }}
      >
        <Waypoints size={14} aria-hidden="true" />
        What this link touches
      </button>
    </li>
  )
}

function AddExternalLink({ target, links, onClose }: { target: ExternalLinkTarget; links: readonly ExternalLink[]; onClose: () => void }) {
  const [url, setUrl] = useState('')
  const [label, setLabel] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const urlField = useRef<HTMLInputElement>(null)
  const id = useId()

  useEffect(() => urlField.current?.focus(), [])

  const add = () => {
    const read = readExternalUrl(url)
    const refused = !read.ok ? URL_REFUSED[read.reason] : links.some((link) => link.url === read.url) ? 'This address is already linked here.' : null
    if (refused !== null) {
      setProblem(refused)
      urlField.current?.focus()
      return
    }
    useDiagram.getState().addExternalLink(target, { url, label })
    onClose()
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return
    if (event.key !== 'Enter' && event.key !== 'Escape') return
    event.preventDefault()
    // Escape puts this form away, and not the selection or the sheet around it.
    event.stopPropagation()
    if (event.key === 'Enter') add()
    else onClose()
  }

  return (
    <div className="external-links__form">
      <label className="field">
        <span className="field__label">Address</span>
        <input
          ref={urlField}
          id={`${id}-url`}
          className="text-input"
          type="url"
          inputMode="url"
          autoComplete="off"
          placeholder="https://tracker.example.com/item/42"
          value={url}
          aria-invalid={problem !== null}
          aria-describedby={problem !== null ? `${id}-problem` : undefined}
          onChange={(event) => {
            setUrl(event.target.value)
            setProblem(null)
          }}
          onKeyDown={onKeyDown}
        />
      </label>
      {problem !== null && (
        <p id={`${id}-problem`} className="external-links__problem" role="alert">
          {problem}
        </p>
      )}
      <label className="field">
        <span className="field__label">Label (optional)</span>
        <input id={`${id}-label`} className="text-input" autoComplete="off" value={label} onChange={(event) => setLabel(event.target.value)} onKeyDown={onKeyDown} />
      </label>
      <div className="external-links__actions">
        <button type="button" className="button" onClick={add}>
          Add link
        </button>
        <button type="button" className="button" onClick={onClose}>
          Cancel
        </button>
      </div>
    </div>
  )
}
