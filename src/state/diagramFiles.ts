import { linkedDiagrams, rebasedBundle, systemsCovering } from '../io/diagrams.ts'
import { bundleText, diagramFile, downloadDiagrams, fileStem } from '../io/importExport.ts'
import { forgetFile, noteFile } from '../io/files/links.ts'
import { providerOf } from '../io/files/providers.ts'
import type { FileProvider, FileRef, Problem, SaveAsOptions } from '../io/files/types.ts'
import { hasExternalLinks } from '../model/externalLinks.ts'
import { hasLinkedSystems } from '../model/linkedSystems.ts'
import type { Model } from '../model/types.ts'
import { useDiagrams, diagramsKeptWithLive, keptSave, linkedFileFor } from './diagrams.ts'
import type { DiagramsContext, DiagramsState } from './diagrams.ts'
import { fileWriteConfirmed, forgetFileWrite, noteFileWrite } from './fileWrites.ts'
import type { StorageLike } from '../io/storage.ts'
import { pageStorage } from '../io/storage.ts'
import { useUi } from './ui.ts'
import { withInputWatched } from './watchForInput.ts'

/*
 * The open diagram's linked file on a provider: saving to it, saving to a new one, opening from one.
 * Provider failures are turned into the messages shown while the person waits.
 */

/** Said after a file is made, since a file can reach someone outside the Workspace. */
function keptLinks(diagrams: readonly { model: Model }[]): string | undefined {
  const teams = diagrams.some(({ model }) => hasLinkedSystems(model))
  const outside = diagrams.some(({ model }) => hasExternalLinks(model))
  if (outside) return teams
    ? 'This file keeps links to outside records and other teams’ systems.'
    : 'This file keeps links to outside records. They may contain private addresses.'
  return teams ? 'This file keeps the links from blocks to other teams’ systems, without their names.' : undefined
}

/**
 * How a linked file's save that did not go out is named, by what went wrong. A linked file is
 * reached through the command that served this page, and its next run serves a new address: what
 * the browser keeps here cannot be opened from there, so the person is not told it is kept.
 */
const UNSAVED_LINKED_FILE: Partial<Record<Problem, string>> = { denied: 'did not allow it', offline: 'could not be reached', unknown: 'could not save it' }

function tellProblem(ctx: DiagramsContext, problem: Problem, provider: Pick<FileProvider, 'id' | 'label' | 'forceAllowed'>, doing: 'open' | 'save', ref?: FileRef): void {
    const { id, label } = provider
    if (problem === 'cancelled') return
    if (problem === 'unloaded') {
      useUi.getState().toast('error', `Part of Sruja could not be loaded, so nothing was ${doing === 'open' ? 'opened' : 'saved'}. Sruja may have been updated since this page was opened. Reload the page and try again.`, {
        detail: 'The diagram is still kept in this browser.',
      })
      return
    }
    if (doing === 'open') {
      if (problem === 'gone' || problem === 'notFound') {
        useUi.getState().toast('error', `That file is no longer on ${label}, or could not be found with the account signed in.`)
        return
      }
      if (problem === 'denied') {
        const message =
          id === 'drive'
            ? `${label} did not allow it, or its sign-in window was blocked. Allow pop-ups for this page and open again. Nothing was opened.`
            : `${label} did not allow it. Nothing was opened.`
        useUi.getState().toast('error', message)
        return
      }
      if (problem === 'folder') {
        useUi.getState().toast('error', 'That is a folder, not a diagram file. Open a .json diagram file instead. Nothing was opened.')
        return
      }
      // An open carries no file name, so the file is not named here.
      if (problem === 'large') {
        useUi.getState().toast('error', 'That file is larger than 5 MiB. Nothing was opened.')
        return
      }
      if (problem === 'forbidden') {
        const message =
          id === 'drive'
            ? `${label} does not let this account open that file. Nothing was opened.`
            : `${label} did not allow it. Nothing was opened.`
        useUi.getState().toast('error', message)
        return
      }
      useUi.getState().toast('error', `${label} could not be reached. The diagram is still kept in this browser.`)
      return
    }
    const target = ref ? `"${ref.name}"` : 'That file'
    const unsaved = id === 'link' ? UNSAVED_LINKED_FILE[problem] : undefined
    if (unsaved !== undefined) {
      useUi.getState().toast('error', `${label} ${unsaved}. Nothing was saved.`, {
        detail: 'Unsaved work is only on this page: download a copy before you close it.',
        action: { label: 'Download a copy', run: () => ctx.current().saveAs() },
      })
      return
    }
    if (problem === 'conflict' && ref) {
      // A place that never writes over another version, as the local link does not, has no "Save over it" to offer.
      const overwrite = provider.forceAllowed !== false
      useUi.getState().toast('error', `"${ref.name}" was changed on ${label} after it was opened here.`, {
        detail: overwrite ? 'Choose "Save to…" to keep both.' : 'Nothing was written over it. Your changes are still in this editor; choose "Save to…" to keep a copy.',
        ...(overwrite ? { action: { label: 'Save over it', run: () => void ctx.current().save(true) } } : {}),
      })
      return
    }
    if (problem === 'gone') {
      useUi.getState().toast('error', `${target} is no longer on ${label}, or this browser lost its way to it. Choose "Save to…" to keep the diagram there again.`)
      return
    }
    if (problem === 'notFound') {
      useUi.getState().toast('error', `${target} could not be found on ${label} with the account signed in. Sign in with the account that has it, or choose "Save to ${label}…" to keep a new copy there.`)
      return
    }
    if (problem === 'denied') {
      const message =
        id === 'drive'
          ? `${label} did not allow it, or its sign-in window was blocked. Allow pop-ups for this page and save again. The diagram is still kept in this browser.`
          : `${label} did not allow it. Nothing was saved there, and the diagram is still kept in this browser.`
      useUi.getState().toast('error', message)
      return
    }
    if (problem === 'forbidden') {
      const message =
        id === 'drive'
          ? ref
            ? `"${ref.name}" on ${label} cannot be changed by this account. Choose "Save to ${label}…" to keep a copy of your own. The diagram is still kept in this browser.`
            : `${label} does not let this account save there. Choose a folder you can edit, or save to My Drive instead. The diagram is still kept in this browser.`
          : `${label} did not allow it. Nothing was saved there, and the diagram is still kept in this browser.`
      useUi.getState().toast('error', message)
      return
    }
    useUi.getState().toast('error', `${label} could not be reached. The diagram is still kept in this browser.`)
  }

/** Whether the open diagram's linked file has what is on screen now: the owner link is read from what is kept, the open diagram read live, so an edit the autosave has not kept yet says not. The marks compared are the ones a confirmed write left. */
export function fileWriteCurrent(openId: string, open: Model, storage: StorageLike = pageStorage()): boolean {
  const saved = keptSave()
  const linked = linkedFileFor(saved, openId, storage)
  if (linked === null) return false
  const live = { ...saved, diagrams: diagramsKeptWithLive(openId, open) }
  return fileWriteConfirmed(linked.owner, linkedDiagrams(live, linked.owner), storage)
}

export function fileActions(ctx: DiagramsContext): Pick<DiagramsState, 'file' | 'saveAs' | 'openRemote' | 'saveRemoteAs' | 'save'> {
  // Whether a linked file is being written now, and whether another Ctrl+S arrived in the meantime.
  let saving = false
  let again = false
  let againForce = false

  return {
    file: null,
    saveAs: () => {
      const saved = ctx.settled()
      const linked = linkedDiagrams(saved, ctx.current().id)
      const bundle = rebasedBundle(ctx.followedDiagrams(linked), systemsCovering(linked, Object.values(saved.systems)), saved.diagrams)
      if (!downloadDiagrams(bundle.diagrams, ctx.current().name, bundle.systems)) return false
      const message = keptLinks(bundle.diagrams)
      if (!message) return true
      const id = ctx.current().id
      useUi.getState().toast('info', message, { action: { label: 'Download a copy to share', run: () => {
        if (ctx.current().id === id) ctx.current().downloadShared()
        else useUi.getState().toast('info', 'Open the original diagram again to download its copy.')
      } } })
      return true
    },

    openRemote: (providerId) => withInputWatched(async (isHeard) => {
      const provider = providerOf(providerId)
      if (!provider) return false
      const opened = await provider.open()
      if (!opened.ok) {
        tellProblem(ctx, opened.problem, provider, 'open')
        return false
      }
      const mainId = await ctx.importText(opened.text, opened.ref.name, isHeard)
      if (mainId === null) return false
      noteFile(mainId, opened.ref, ctx.storage())
      // What was opened is what the file carries, so the write stands confirmed until a change moves it.
      noteFileWrite(mainId, linkedDiagrams(keptSave(), mainId), ctx.storage())
      if (ctx.current().id === mainId) useDiagrams.setState({ file: opened.ref })
      return true
    }),

    saveRemoteAs: async (providerId, options) => {
      const provider = providerOf(providerId)
      if (!provider) return false
      const { id, name } = ctx.current()
      const saved = ctx.settled()
      const linked = linkedDiagrams(saved, id)
      const bundle = rebasedBundle(ctx.followedDiagrams(linked), systemsCovering(linked, Object.values(saved.systems)), saved.diagrams)
      const text = bundleText(bundle.diagrams, bundle.systems)
      if (!diagramFile(text, name)) return false
      const suggested = options?.filename?.trim() || fileStem(name)
      const saveOptions: SaveAsOptions = {}
      if (options?.pickFolder !== undefined) saveOptions.pickFolder = options.pickFolder
      if (options?.newFolder?.trim()) saveOptions.newFolder = options.newFolder.trim()
      const written =
        Object.keys(saveOptions).length > 0 ? await provider.saveAs(suggested, text, saveOptions) : await provider.saveAs(suggested, text)
      if (!written.ok) {
        tellProblem(ctx, written.problem, provider, 'save')
        return false
      }
      noteFile(id, written.ref, ctx.storage())
      // The write went out: what the file was told is remembered, so "Saved to" says a write and not a link.
      noteFileWrite(id, linked, ctx.storage())
      if (ctx.current().id === id) useDiagrams.setState({ file: written.ref })
      useUi.getState().toast('success', `Saved to "${written.ref.name}" on ${provider.label}.`, { detail: keptLinks(bundle.diagrams) })
      return true
    },

    save: async (force = false) => {
      if (saving) {
        again = true
        againForce = againForce || force
        return false
      }
      saving = true
      let nextForce = force
      try {
        while (true) {
          const { id } = ctx.current()
          const saved = ctx.settled()
          const linked = linkedFileFor(saved, id, ctx.storage())
          if (!linked) return ctx.current().saveAs()
          const provider = providerOf(linked.ref.provider)
          if (!provider || !provider.available()) {
            const label = provider?.label ?? (linked.ref.provider === 'drive' ? 'Google Drive' : 'this computer')
            if (!ctx.current().saveAs()) return false
            useUi.getState().toast('info', `${label} is not set up on this page, so the diagram was downloaded instead.`)
            return true
          }
          const ownerLinked = linkedDiagrams(saved, linked.owner)
          const bundle = rebasedBundle(ctx.followedDiagrams(ownerLinked), systemsCovering(ownerLinked, Object.values(saved.systems)), saved.diagrams)
          const text = bundleText(bundle.diagrams, bundle.systems)
          if (!diagramFile(text, ownerLinked[0]?.name)) return false
          const written = await provider.save(linked.ref, text, nextForce)
          if (!written.ok) {
            if (written.problem === 'gone') {
              forgetFile(linked.owner, ctx.storage())
              forgetFileWrite(linked.owner, ctx.storage())
              if (ctx.current().id === id) useDiagrams.setState({ file: null })
            }
            tellProblem(ctx, written.problem, provider, 'save', linked.ref)
            return false
          }
          noteFile(linked.owner, written.ref, ctx.storage())
          // The write went out: what the file was told is remembered, so "Saved to" says a write and not a link.
          noteFileWrite(linked.owner, ownerLinked, ctx.storage())
          if (ctx.current().id === id) useDiagrams.setState({ file: written.ref })
          if (again) {
            again = false
            nextForce = againForce
            againForce = false
            continue
          }
          useUi.getState().toast('success', `Saved to "${written.ref.name}" on ${provider.label}.`)
          return true
        }
      } finally {
        saving = false
        again = false
        againForce = false
      }
    },


  }
}
