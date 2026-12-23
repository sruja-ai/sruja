import { useId } from 'react'
import { keepDialogFocus } from './keepDialogFocus.ts'
import { useDirectoryListing } from './useDirectoryListing.ts'
import './workspace-directory.css'

/** How many block names the preview shows before it says how many are left. */
const BLOCKS_SHOWN = 8

/**
 * Lets the owner of a team link list it in the directory of their Workspace, with a preview of what the directory shows.
 * Draws nothing for anyone else.
 */
export function DirectoryListingControl({ id }: { id: string }) {
  const heading = useId()
  const { listing, isSaving, trouble, setListed, retry } = useDirectoryListing(id)
  if (listing === null && trouble === null) return null

  return (
    <section ref={keepDialogFocus} tabIndex={-1} className="directory-listing" aria-labelledby={heading}>
      <h3 id={heading} className="directory-listing__heading">
        Workspace directory
      </h3>
      {listing === null ? (
        <p className="share__note is-warning" role="status">
          {trouble}{' '}
          <button
            type="button"
            className="text-button"
            onClick={(event) => {
              // This button goes away with the answer. The section stays, and keeps the keyboard in the sheet.
              event.currentTarget.closest('section')?.focus()
              retry()
            }}
          >
            Try again
          </button>
        </p>
      ) : (
        <>
          <p className="share__note" role="status">
            {listing.listed ? 'Listed. Anyone in your Workspace can find this system by its title, team or block names.' : 'Not listed. Teammates need the link to find this system.'}
          </p>
          <ListingPreview {...listing} />
          <p className="share__note">Listing does not change who can open the link: anyone signed in to your Workspace can, listed or not.</p>
          <div>
            {/* Not disabled while it saves: a disabled button loses the keyboard focus. */}
            <button type="button" className="button" aria-disabled={isSaving} onClick={() => setListed(!listing.listed)}>
              {isSaving ? 'Saving…' : listing.listed ? 'Remove from directory' : 'List in directory'}
            </button>
          </div>
          {trouble !== null && (
            <p className="share__note is-warning" role="status">
              {trouble}
            </p>
          )}
        </>
      )}
    </section>
  )
}

/** What the directory shows of the published version. */
function ListingPreview({ title, purpose, team, blocks }: { title: string; purpose: string; team: string; blocks: readonly string[] }) {
  const left = blocks.length - BLOCKS_SHOWN
  return (
    <dl className="directory-listing__preview">
      <dt>Title</dt>
      <dd>{title}</dd>
      <dt>Purpose</dt>
      <dd>{purpose || 'Not written in the published diagram'}</dd>
      <dt>Team</dt>
      <dd>{team || 'Unknown'}</dd>
      <dt>Blocks</dt>
      <dd>
        {blocks.length === 0 ? 'None' : blocks.slice(0, BLOCKS_SHOWN).join(', ')}
        {left > 0 && ` and ${left} more`}
      </dd>
    </dl>
  )
}
