import { Component } from 'react'
import type { ErrorInfo, ReactNode } from 'react'
import { useDiagrams } from '../state/diagrams.ts'
import { downloadOpenDiagram } from './crashActions.ts'
import { crashWords } from './crashWords.ts'
import './crash.css'

type CrashProps = { children: ReactNode }
type CrashState = { error: Error | null }

/**
 * The one net under the whole page: a crash while the drawing is put on screen lands here, in the
 * place of everything else, instead of leaving a blank page over a diagram someone was working on.
 * The card offers the two ways past it. The name and the drawing are read from the stores, which
 * live outside the page's tree, so the crash cannot take them — or the download they feed — with it.
 */
export class CrashBoundary extends Component<CrashProps, CrashState> {
  override state: CrashState = { error: null }

  static getDerivedStateFromError(error: Error): CrashState {
    return { error }
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('The page went wrong while it was being drawn.', error, info.componentStack)
  }

  override render(): ReactNode {
    const { error } = this.state
    if (error === null) return this.props.children
    const name = useDiagrams.getState().name
    return (
      <div className="crash" role="alert">
        <div className="crash__card">
          <h2 className="crash__title">The page went wrong</h2>
          <p className="crash__text">{crashWords(name)}</p>
          <div className="crash__actions">
            <button type="button" className="button" onClick={downloadOpenDiagram}>
              Download it
            </button>
            <button type="button" className="button button--danger" onClick={() => window.location.reload()}>
              Reload
            </button>
          </div>
        </div>
      </div>
    )
  }
}
