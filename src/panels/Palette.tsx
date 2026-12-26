import { GripVertical, Layers, Map as MapIcon, PanelLeftClose, PanelLeftOpen, Search, X } from 'lucide-react'
import { useReactFlow } from '@xyflow/react'
import { Fragment, useMemo, useRef, useState } from 'react'
import type { CSSProperties, DragEvent } from 'react'
import { BlockIcon } from '../canvas/icons.tsx'
import { centreOfView, showAdded } from '../canvas/focus.ts'
import { ShapeGlyph } from '../canvas/ShapeGlyph.tsx'
import { shapeOf } from '../model/blockShapes.ts'
import { startSizeOf } from '../model/blockText.ts'
import { isGroup } from '../model/groups.ts'
import { besideBlock, clearAt } from '../model/overlaps.ts'
import type { Model } from '../model/types.ts'
import { groupPalette, iconOf, paletteEntry, searchPalette, startersOf, suggestionsFor } from '../packs/resolve.ts'
import type { Offered } from '../packs/resolve.ts'
import type { PaletteEntry, Starter } from '../packs/types.ts'
import { paletteLooks, useNarrowWindow, useNoRoomForPanels, useTightWindow } from '../state/layout.ts'
import { useDiagram } from '../state/store.ts'
import { dropIn } from '../state/starters.ts'
import { useUi } from '../state/ui.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { hideBlocksPanel } from './blocksPanel.ts'
import { IconButton } from './IconButton.tsx'
import { MapPanel } from './MapPanel.tsx'
import { useScrollCue } from './scrollCue.ts'
import { MapRail } from './MapRail.tsx'
import { PaletteViewOnly } from './PaletteViewOnly.tsx'

/**
 * The block types of the active packs. Drag one onto the canvas, or click to add it in the middle
 * of the view, and typing in the box finds one by name.
 *
 * The categories never move, so that a second click where the first one added a block adds the same
 * kind of block again. What usually comes after the selected block, and the blocks used lately, are
 * listed after them; the header, which stays put while the list scrolls, says where the first is.
 */
export function Palette() {
  const packs = useDiagram((state) => state.packs)
  const model = useDiagram((state) => state.model)
  const open = useUi((state) => state.paletteOpen)
  const paletteTab = useUi((state) => state.paletteTab)
  const compact = useUi((state) => state.paletteCompact)
  const namesByHand = useUi((state) => state.paletteNamesByHand)
  const mapByHand = useUi((state) => state.mapByHand)
  const narrowRail = useUi((state) => state.paletteNarrowRail)
  const panelOpen = useUi((state) => state.panelOpen)
  // A narrow window has no room for names, whatever is set. Nor has one 1440 wide or narrower while the right panel is open,
  // unless the person has asked for the names there.
  const narrow = useNarrowWindow()
  const tight = useTightWindow()
  const noRoom = useNoRoomForPanels()
  const viewOnly = useUi((state) => state.viewOnly)
  // The ask for the whole map in a narrow window is the Map tab's own: the whole tree shows there,
  // while the Blocks tab keeps following the window, whatever was asked of the map. The rail in a
  // narrow window is the header's own ask, for the visit alone.
  const iconsOnly = paletteLooks({ narrow, tight }, { compact, namesByHand, panelOpen, mapByHand: paletteTab === 'map' && mapByHand, narrowRail }) === 'icons'
  // Down to icons because the window has no room for the names, and not because the person set it so.
  // A window too narrow for two panels has no folding of its own: opened, the panel is with its names.
  const folded = !narrow && tight && panelOpen && !compact && !namesByHand
  // With its names, because the person asked for them in a window that would fold them away.
  const unfolded = !narrow && tight && panelOpen && !compact && namesByHand
  // The Map tab, down to icons, is not the blocks column narrowed but a rail of the way down.
  const rail = paletteTab === 'map' && iconsOnly
  const recent = useUi((state) => state.recent)
  const selected = useUi((state) => state.selected.nodes)
  const flow = useReactFlow()
  const { ref: list, className: cue } = useScrollCue<HTMLElement>('', open && iconsOnly && !rail)
  const header = useRef<HTMLElement>(null)
  const [query, setQuery] = useState('')
  // In the rail an icon alone cannot say why its block is there twice, so the blocks used lately are left to the full list.
  const groups = useMemo(() => groupPalette(packs, iconsOnly ? [] : recent), [packs, recent, iconsOnly])
  const matches = useMemo(() => searchPalette(packs, query), [packs, query])
  const starters = useMemo(() => startersOf(packs), [packs])
  // The search of the blocks belongs to the diagram it was typed for: a diagram opened empties it and
  // rebuilds the list, the way the whole panel once started afresh with each one (the App used to key
  // this component by the open diagram, which the map needs no more — its scroll and its tree stand).
  // The Map tab needs nothing of the kind here: its filter resets itself on a change of system
  // (MapPanel), and its folds are kept per system.
  const openId = useDiagrams((state) => state.id)
  const [queryFor, setQueryFor] = useState(openId)
  if (openId !== queryFor) {
    setQueryFor(openId)
    setQuery('')
  }

  // With one block selected, the palette lists what usually comes after it, and why, after the categories.
  const next = useMemo(() => {
    const node = selected.length === 1 ? model.nodes.find((candidate) => candidate.id === selected[0]) : undefined
    if (!node || isGroup(node)) return []
    const suggestions = suggestionsFor(packs, node.type).flatMap((suggestion) => {
      const entry = paletteEntry(packs, suggestion.type)
      return entry ? [{ entry, reasons: suggestion.reasons }] : []
    })
    // These are added beside the block picked and joined to it, which the buttons say in their own
    // names, so that they can be told apart from the same blocks of the categories by ear.
    return suggestions.map((suggestion) => ({ ...suggestion, joinedTo: node.name }))
  }, [model, selected, packs])

  if (!open) return null
  const packNames = packs.map((pack) => pack.name).join(', ')

  const add = (type: string) => {
    const middle = centreOfView(flow)
    const size = startSizeOf(model, packs, type)
    // In the middle of the view, or at the first clear place near it: blocks added one after another do not land on top of each other.
    const at = clearAt(model, { x: middle.x - size.w / 2, y: middle.y - size.h / 2 }, size)
    const id = useDiagram.getState().addBlock(type, at)
    // The view follows when the clear place was off screen, so the new block is never added out of sight.
    showAdded(flow, id)
    useUi.getState().select({ nodes: [id] })
    useUi.getState().noteUsed(type)
  }

  // A block that comes after the selected one lands beside it and joined to it.
  const addBeside = (type: string) => {
    const at = besideBlock(model, selected[0] ?? '', type, packs)
    if (!at) return add(type)
    const id = useDiagram.getState().addBlock(type, at, selected[0])
    // Beside a block near the edge of the view, it lands out of sight: the view moves to show it.
    showAdded(flow, id)
    useUi.getState().select({ nodes: [id] })
    useUi.getState().noteUsed(type)
  }

  // The button of the header. In a window too narrow for two panels it is the rail itself, for the
  // names there are not folded away by the window: pressing it changes the setting, kept from one
  // visit to the next. Where the window decides that the panel is a rail, it shows the names for
  // this visit; where the person set it to icons and the window would keep it so once they were
  // shown, both are changed. Otherwise it is the setting kept from one visit to the next, as it
  // always was.
  const pressHeader = () => {
    const ui = useUi.getState()
    // In a window too narrow for two panels the rail is for the visit alone: it does not follow the
    // person to a wider window, where the setting kept from one visit to the next stands as it was.
    if (narrow) return ui.togglePaletteNarrowRail()
    if (compact && tight && panelOpen) {
      ui.togglePaletteCompact()
      ui.setPaletteNamesByHand(true)
      return
    }
    if (folded) return ui.setPaletteNamesByHand(true)
    if (unfolded) return ui.setPaletteNamesByHand(false)
    ui.togglePaletteCompact()
  }

  // With the panel down to icons there is no room for the search, so nothing typed in it counts until there is.
  const searching = query.trim() !== '' && !iconsOnly

  // The list moves only when this is asked for: to what comes after the selected block, from the header that never moves.
  const showNext = () => {
    const aside = list.current
    const head = header.current
    const section = aside?.querySelector<HTMLElement>('[aria-label="Likely next"]')
    if (!aside || !head || !section) return
    const under = head.getBoundingClientRect().bottom + (Number.parseFloat(getComputedStyle(head).marginBottom) || 0)
    aside.scrollTo({ top: aside.scrollTop + section.getBoundingClientRect().top - under, behavior: 'smooth' })
  }

  const paletteTabs: readonly ('blocks' | 'map')[] = ['blocks', 'map']
  const onTabKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const index = paletteTabs.indexOf(paletteTab)
    if (index < 0) return
    let next = index
    if (event.key === 'ArrowRight') next = (index + 1) % paletteTabs.length
    else if (event.key === 'ArrowLeft') next = (index - 1 + paletteTabs.length) % paletteTabs.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = paletteTabs.length - 1
    else return
    event.preventDefault()
    const target = paletteTabs[next]!
    useUi.getState().setPaletteTab(target)
    document.getElementById(`palette-tab-${target}`)?.focus()
  }

  return (
    <aside ref={list} className={rail ? 'palette palette--rail' : iconsOnly ? `palette palette--compact ${cue}` : 'palette'} aria-label={paletteTab === 'map' ? 'System map' : 'Blocks'}>
      <header ref={header} className="palette__header">
        <div className="tabs quiet-scroll palette__tabs" role="tablist" aria-label="Left panel sections" onKeyDown={onTabKeyDown}>
          <button
            type="button"
            role="tab"
            id="palette-tab-blocks"
            aria-selected={paletteTab === 'blocks'}
            aria-controls="palette-tabpanel"
            tabIndex={paletteTab === 'blocks' ? 0 : -1}
            aria-label="Blocks"
            title="Blocks"
            className={paletteTab === 'blocks' ? 'tab is-active' : 'tab'}
            onClick={() => useUi.getState().setPaletteTab('blocks')}
          >
            <GripVertical size={14} aria-hidden="true" />
            <span className="palette__tab-text">Blocks</span>
          </button>
          <button
            type="button"
            role="tab"
            id="palette-tab-map"
            aria-selected={paletteTab === 'map'}
            aria-controls="palette-tabpanel"
            tabIndex={paletteTab === 'map' ? 0 : -1}
            aria-label="Map"
            title="Map"
            className={paletteTab === 'map' ? 'tab is-active' : 'tab'}
            onClick={() => useUi.getState().setPaletteTab('map')}
          >
            <MapIcon size={14} aria-hidden="true" />
            <span className="palette__tab-text">Map</span>
          </button>
        </div>
        <div className="palette__bar">
          <h2 className="panel-title">{paletteTab === 'map' ? 'Map' : 'Blocks'}</h2>
          <IconButton label={iconsOnly ? 'Show block names' : 'Show only icons'} onClick={pressHeader}>
            {iconsOnly ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          </IconButton>
          {/* In a window with no room for both panels the panel is put away again from here, as the
              canvas shows a button to open it there: the two are a pair. */}
          {noRoom && (
            <IconButton label="Hide the blocks panel" onClick={hideBlocksPanel}>
              <X size={16} />
            </IconButton>
          )}
        </div>

        {paletteTab === 'blocks' && !iconsOnly && !viewOnly && (
          <Fragment key={openId}>
            <p className="panel-hint palette__hint">
              {next.length > 0 ? (
                <button type="button" className="link-button palette__cue" onClick={showNext}>
                  What usually comes after it is at the end of this list.
                </button>
              ) : (
                'Drag onto the canvas, or click to add.'
              )}
            </p>
            <label className="palette__search">
              <Search size={14} aria-hidden="true" />
              <input id="palette-search" type="search" placeholder="Find a block" aria-label="Find a block" value={query} onChange={(event) => setQuery(event.target.value)} />
            </label>
          </Fragment>
        )}
      </header>

      <div id="palette-tabpanel" role="tabpanel" aria-labelledby={`palette-tab-${paletteTab}`}>
      {paletteTab === 'map' ? (
        rail ? (
          <MapRail onExpand={pressHeader} narrow={narrow} />
        ) : (
          <MapPanel />
        )
      ) : viewOnly ? (
        <PaletteViewOnly iconsOnly={iconsOnly} />
      ) : (
        <Fragment key={openId}>
          {searching ? (
            matches.length === 0 ? (
              <p className="palette__empty" role="status">
                No block matches "{query.trim()}".
              </p>
            ) : (
              <ul className="palette__items">
                {matches.map((entry) => (
                  <PaletteItem key={entry.type} entry={entry} model={model} onAdd={add} detail={entry.category} />
                ))}
              </ul>
            )
          ) : (
            <>
              {starters.length > 0 && (
                <section className="palette__group" aria-label="Start from a piece">
                  <h3 className="palette__category">Start from a piece</h3>
                  <ul className="palette__items">
                    {starters.map((starter) => (
                      <StarterItem key={`${starter.packId}:${starter.id}`} starter={starter} />
                    ))}
                  </ul>
                </section>
              )}

              {groups.map(([category, entries]) => (
                <section key={category} className="palette__group">
                  <h3 className="palette__category">{category}</h3>
                  <ul className="palette__items">
                    {entries.map((entry) => (
                      <PaletteItem key={`${category}:${entry.type}`} entry={entry} model={model} onAdd={add} />
                    ))}
                  </ul>
                </section>
              ))}

              {next.length > 0 && (
                <section className="palette__group palette__group--next" aria-label="Likely next">
                  <h3 className="palette__category">{iconsOnly ? 'Next' : 'Likely next'}</h3>
                  <ul className="palette__items">
                    {next.map(({ entry, reasons, joinedTo }) => (
                      <PaletteItem key={`next:${entry.type}`} entry={entry} model={model} onAdd={addBeside} detail={reasons[0]} tip={iconsOnly ? `Add ${entry.label}, joined to ${joinedTo}. ${reasons.join(' ')}` : reasons.join(' ')} aria={`Add ${entry.label}, joined to ${joinedTo}`} />
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}
        </Fragment>
      )}
      </div>
      <footer className="palette__packs">
        {!iconsOnly && `Packs: ${packNames} · `}
        <button
          type="button"
          className="link-button"
          title={iconsOnly ? `Change packs. Active packs: ${packNames}` : undefined}
          onClick={() => {
            const ui = useUi.getState()
            ui.select({ nodes: [], edges: [] })
            ui.setTab('properties')
            if (!ui.panelOpen) ui.togglePanel()
          }}
        >
          {iconsOnly ? 'Packs' : 'change'}
        </button>
      </footer>
    </aside>
  )
}

/** One block type: its icon, its name, and what it is for on hover. Drag it onto the canvas, or click to add. `aria` says the add in the button's own name, where this one differs from the others of the same block. */
function PaletteItem({ entry, model, onAdd, detail, tip, aria }: { entry: PaletteEntry; model: Model; onAdd: (type: string) => void; detail?: string; tip?: string; aria?: string }) {
  const packs = useDiagram((state) => state.packs)
  const shape = shapeOf(model, entry.type)
  const hover = tip ?? (entry.description ? `${entry.label}: ${entry.description}` : `Add a ${entry.label.toLowerCase()}`)
  return (
    <li
      className="palette__item"
      draggable
      onDragStart={(event: DragEvent) => {
        event.dataTransfer.setData('application/reactflow', entry.type)
        event.dataTransfer.effectAllowed = 'move'
        useUi.getState().setDragging(entry.type)
      }}
      onDragEnd={() => useUi.getState().setDragging(null)}
    >
      <button type="button" className="palette__button" onClick={() => onAdd(entry.type)} title={hover} aria-label={aria ?? `Add ${entry.label}`}>
        <span className="palette__icon" style={{ '--block': entry.colour } as CSSProperties}>
          {shape !== 'card' && <ShapeGlyph shape={shape} />}
          {entry.type === 'searchIndex' ? <Search size={16} aria-hidden="true" /> : <BlockIcon icon={iconOf(packs, entry.type)} size={16} />}
        </span>
        <span className="palette__text">
          <span className="palette__label">{entry.label}</span>
          {detail && <span className="palette__detail">{detail}</span>}
        </span>
      </button>
      <GripVertical className="palette__grip" size={14} aria-hidden="true" />
    </li>
  )
}

/** A piece of a diagram to drop in whole. Click to add it in the middle of the view. */
function StarterItem({ starter }: { starter: Offered<Starter> }) {
  const flow = useReactFlow()
  return (
    <li className="palette__item">
      <button
        type="button"
        className="palette__button"
        onClick={() => dropIn(starter, centreOfView(flow))}
        title={`${starter.name}: ${starter.description ?? ''}`}
        aria-label={`Add ${starter.name}`}
      >
        <span className="palette__icon palette__icon--piece">
          <Layers size={16} aria-hidden="true" />
        </span>
        <span className="palette__text">
          <span className="palette__label">{starter.name}</span>
          <span className="palette__detail">
            {starter.diagram.nodes.length} {starter.diagram.nodes.length === 1 ? 'block' : 'blocks'}
          </span>
        </span>
      </button>
    </li>
  )
}
