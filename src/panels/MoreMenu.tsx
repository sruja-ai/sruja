import { ArrowLeft, Ellipsis, MessageSquare } from 'lucide-react'
import { Suspense, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { IconButton } from './IconButton.tsx'
import { Dialog } from './Dialog.tsx'
import { challengeSample } from '../challenges/open.ts'
import { useLocale } from '../i18n/localeStore.ts'
import { useT } from '../i18n/useT.ts'
import { availableProviders, providerOf } from '../io/files/providers.ts'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { sharingOn } from '../io/share.ts'
import { signedInAs, useAccount } from '../state/account.ts'
import { openExample } from '../state/examples.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useNoRoomForPanels, usePhoneWindow, useRoomForAssistant } from '../state/layout.ts'
import { usePublishOffer } from '../state/publishOffer.ts'
import { teamOriginOf } from '../state/teamOrigin.ts'
import { useUi } from '../state/ui.ts'
import type { MorePage } from '../state/ui.ts'
import { useViewOnlyChrome } from '../state/editingLock.ts'
import { choicesOf } from '../state/fileChoices.ts'
import { AccountPage } from './AccountMenu.tsx'
import { FileLinks } from './FileLinks.tsx'
import { lazyPart } from './lazyPart.ts'
import { ChallengeList } from './ChallengeList.tsx'
import { Popover } from './Popover.tsx'
import { carryOut, moreItems } from './more.ts'
import { usePopover } from './popover.ts'

const Assistant = import.meta.env.MODE === 'standalone' ? null : lazyPart(() => import('./AssistantPanel.tsx').then(part => ({ default: part.AssistantPanel })))
const OpenRouter = import.meta.env.MODE === 'standalone' ? null : lazyPart(() => import('./OpenRouterAsk.tsx').then(part => ({ default: part.OpenRouterAsk })))
const HelpSheet = lazyPart(() => import('./HelpSheet.tsx').then(part => ({ default: part.HelpSheet })))
const PrivateContext = lazyPart(() => import('./PrivateContext.tsx').then(part => ({ default: part.PrivateContext })))
const CHOOSE = 'Choose context for AI'
const ASK = 'Ask about this diagram'
const BrowserReview = lazyPart(() => import('./BrowserReview.tsx').then(part => ({ default: part.BrowserReview })))

/** What each page is called for someone who cannot see it. The rows are the sheet itself; the others are what they hold. */
const PAGE_NAMES = { 'file-links': 'Choose links for a copy', main: 'More', challenges: 'Challenges', shortcuts: 'Help and shortcuts', account: 'Account' } satisfies Record<MorePage, string>

/**
 * The sheet under the top bar's More button: everything that was taken off the bar so that the bar stays quiet.
 */
export function MoreMenu() {
  const [choosing, choose] = useState<import('./selectedContext.ts').Snapshot | null>(null)
  const [chat, setChat] = useState<'closed' | 'visible' | 'minimized'>('closed')
  const narrow = !useRoomForAssistant()
  const overview = useUi(state => state.overview)
  const drawing = useUi(state => state.drawingChat)
  const viewOnly = useViewOnlyChrome()
  const showChat = () => {
    if (drawing === 'visible') useUi.setState({ drawingChat: 'minimized' })
    setPage(null)
    setChat('visible')
  }
  const leaveChat = (end: boolean) => {
    setChat(end ? 'closed' : 'minimized')
    document.querySelector<HTMLButtonElement>('#assistant-toggle, button[aria-label="More"]')?.focus()
  }
  const [asking, setAsking] = useState(false)
  const page = useUi((state) => state.morePage)
  const setPage = useUi((state) => state.setMorePage)
  const cleared = useUi((state) => state.cleared)
  const openerId = useUi(state => state.moreOpenerId)
  const open = page !== null
  const popover = usePopover(useMemo(() => ({ open, openerId, setOpen: (on: boolean) => setPage(on ? 'main' : null) }), [open, openerId, setPage]))

  const back = (
    <button type="button" className="more__back" onClick={() => setPage('main')}>
      <ArrowLeft size={14} aria-hidden="true" />
      Back to more
    </button>
  )

  return <>
    {Assistant && !overview && (!viewOnly || drawing !== 'closed') && <IconButton id="drawing-toggle" label={drawing === 'visible' ? 'Hide drawing chat' : drawing === 'minimized' ? 'Resume drawing chat' : 'Drawing chat'}
      pressed={drawing === 'visible'} onClick={() => {
        if (chat === 'visible') setChat('minimized')
        useUi.setState({ drawingChat: drawing === 'visible' ? 'minimized' : 'visible' })
      }}><MessageSquare size={16} /></IconButton>}
    {Assistant && !overview && !narrow && <button id="assistant-toggle" type="button" className="button" aria-expanded={chat === 'visible'}
      onClick={() => chat === 'visible' ? leaveChat(false) : showChat()}>{chat === 'minimized' ? 'Resume AI' : 'Ask AI'}</button>}
    {Assistant && chat !== 'closed' && <Suspense fallback={<span role="status">Loading…</span>}>
      <Assistant visible={chat === 'visible' && !overview && drawing !== 'visible'} hide={() => leaveChat(false)} close={() => leaveChat(true)} />
    </Suspense>}
    <Popover popover={popover} label="More" sheetName={page ? PAGE_NAMES[page] : 'More'} icon={<Ellipsis size={16} />} wide>
      {Assistant && !overview && narrow && page === 'main' && <button type="button" className="more__row" onClick={showChat}>
        <span className="more__text"><span className="menu__label">{chat === 'minimized' ? 'Resume AI' : 'Ask AI'}</span>
          <span className="menu__hint">Ask a question or draft a diagram</span></span>
      </button>}
      {page === 'main' && <MoreRows choose={() => {
        document.querySelector<HTMLButtonElement>('button[aria-label="More"]')?.focus()
        choose({ id: useDiagrams.getState().id, model: useDiagram.getState().model })
        setPage(null)
      }} ask={() => { setPage(null); setAsking(true) }} />}
      {page === 'file-links' && <FileLinks />}
      {page === 'challenges' && (
        <>
          {back}
          <p className="popover__text">Fix a small system until every goal is met, then read why it matters.</p>
          {/* Opening one is the last thing the sheet does. */}
          <ChallengeList
            cleared={cleared}
            onOpen={(challenge) => {
              void openExample(challengeSample(challenge))
              setPage(null)
            }}
          />
        </>
      )}
      {page === 'shortcuts' && <Suspense fallback={<p role="status">Loading…</p>}><HelpSheet /></Suspense>}
      {page === 'account' && (
        <>
          {back}
          <AccountPage onDone={() => setPage(null)} />
        </>
      )}
    </Popover>
    {choosing && createPortal(
      <Dialog title={CHOOSE} wide onClose={() => choose(null)}>
        <Suspense fallback={<p role="status">Loading…</p>}><PrivateContext snapshot={choosing} close={choose} /></Suspense>
      </Dialog>, document.body)}
    {OpenRouter && asking && createPortal(
      <div className="open-router-dialog">
        <Dialog title={ASK} onClose={() => setAsking(false)}>
          <Suspense fallback={<p role="status">Loading…</p>}><OpenRouter onClose={() => setAsking(false)} /></Suspense>
        </Dialog>
      </div>, document.body)}
  </>
}

/** The rows of the sheet, worked out from what is on screen. */
function MoreRows({ ask, choose }: { ask: () => void; choose: () => void }) {
  const t = useT()
  const hasLayers = useDiagram((state) => (state.model.layers?.length ?? 0) > 0)
  const openId = useDiagrams((state) => state.id)
  const linkedFile = useDiagrams((state) => state.file)
  const file = linkedFile ? { name: linkedFile.name, label: providerOf(linkedFile.provider)?.label ?? linkedFile.provider } : null
  const { account } = useAccount()
  const hasNoAccountButton = useNoRoomForPanels()
  const sections = moreItems({
    hasLayers,
    hasFileLinks: Boolean(choicesOf(openId)?.length),
    layersShown: useUi((state) => state.layersShown),
    paletteOpen: useUi((state) => state.paletteOpen),
    panelOpen: useUi((state) => state.panelOpen),
    theme: useUi((state) => state.theme),
    miniMapShown: useUi((state) => state.miniMapShown),
    locale: useLocale((state) => state.locale),
    file,
    hasDriveProvider: availableProviders().some((provider) => provider.id === 'drive'),
    phone: usePhoneWindow(),
    account: !(hasNoAccountButton && sharingOn() && firebaseAuth().available) ? undefined
      : account.state === 'signed-out' ? { label: 'Sign in', hint: 'For team links, and your links on any device' }
        : { label: 'Account', hint: signedInAs(account)?.email ?? undefined },
    viewOnly: useViewOnlyChrome(),
    overviewOpen: useUi((state) => state.overview),
    sharing: sharingOn(),
    publishOffer: usePublishOffer(openId),
    discussion: import.meta.env.VITE_TEAM_DISCUSSION === '1' && teamOriginOf(openId) !== null,
    versionReview: import.meta.env.VITE_VERSION_REVIEW === '1' && teamOriginOf(openId) !== null,
  }, t)
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})

  return (
    <>
      {sections.map((section) => (
        <section key={section.key} aria-label={section.title}>
          {section.title && (
            section.fold ? (
              <button
                type="button"
                className="more__advanced"
                aria-expanded={!!expanded[section.key]}
                onClick={() => setExpanded((current) => ({ ...current, [section.key]: !current[section.key] }))}
              >
                {section.title}
              </button>
            ) : (
              <h3 className="help__heading">{section.title}</h3>
            )
          )}
          {(!section.fold || !!expanded[section.key]) && (
            <ul className={section.choices ? 'menu' : 'more'} role={section.choices ? 'radiogroup' : undefined} aria-label={section.title}>
              {section.items.map((item) => (
                <li key={item.action}>
                  <button
                    type="button"
                    role={section.choices ? 'radio' : undefined}
                    aria-checked={section.choices ? item.chosen === true : undefined}
                    className={section.choices ? `menu__option${item.chosen ? ' is-chosen' : ''}` : 'more__row'}
                    onClick={() => carryOut(item.action)}
                  >
                    <span className="more__text">
                      <span className="menu__label">{item.label}</span>
                      {item.hint && <span className="menu__hint">{item.hint}</span>}
                    </span>
                    {item.shortcut && <Keys shortcut={item.shortcut} />}
                  </button>
                </li>
              ))}
              {OpenRouter && section.key === 'advanced' && (
                <li>
                  <button type="button" className="more__row" aria-haspopup="dialog" onClick={ask}>
                    <span className="more__text">
                      <span className="menu__label">{ASK}</span>
                      <span className="menu__hint">Optional AI with your OpenRouter account</span>
                    </span>
                  </button>
                </li>
              )}
              {section.key === 'advanced' && <>
                <li>
                  <a className="more__row" href="?mcp=1#setup" target="_blank" rel="noreferrer">
                    <span className="more__text">
                      <span className="menu__label">Connect your AI assistant ↗</span>
                    </span>
                  </a>
                </li>
                <li>
                  <button type="button" className="more__row" aria-haspopup="dialog" onClick={choose}>
                    <span className="more__text">
                      <span className="menu__label">{CHOOSE}…</span>
                    </span>
                  </button>
                </li>
              </>}
              {section.key === 'tools' && typeof document !== 'undefined' && 'modelContext' in document && (
                <Suspense fallback={null}><BrowserReview /></Suspense>
              )}
            </ul>
          )}
        </section>
      ))}
    </>
  )
}

/** The keys of one shortcut, as chips: "Ctrl/Cmd+S" is two chips with the sign between them. */
function Keys({ shortcut }: { shortcut: string }) {
  return (
    <span className="more__keys">
      {shortcut.split('+').map((key, index) => (
        <span key={key}>
          {index > 0 && '+'}
          <kbd>{key}</kbd>
        </span>
      ))}
    </span>
  )
}
