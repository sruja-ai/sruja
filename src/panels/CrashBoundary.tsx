import { Component } from 'react'
import type { ErrorInfo, ReactNode } from 'react'
import { reportAppError } from '../io/errorReport.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { downloadOpenDiagram } from './crashActions.ts'
import { crashWords } from './crashWords.ts'
import './crash.css'

type CrashProps = { children: ReactNode }
type CrashState = { crashed: boolean }

/** The stores survive an App render error, so the fallback can export unsaved edits. */
export class CrashBoundary extends Component<CrashProps, CrashState> {
  override state: CrashState = { crashed: false }

  static getDerivedStateFromError(_error: unknown): CrashState {
    return { crashed: true }
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('The page went wrong while it was being drawn.', error, info.componentStack)
    reportAppError('render-crash', error)
  }

  override render(): ReactNode {
    if (!this.state.crashed) return this.props.children
    const { id, name } = useDiagrams.getState()
    return (
      <div className="crash" role="alert">
        <div className="crash__card">
          <h2 className="crash__title">The page went wrong</h2>
          <p className="crash__text">{crashWords(id ? name : null)}</p>
          <div className="crash__actions">
            {id && (
              <button type="button" className="button" onClick={downloadOpenDiagram}>
                Download it
              </button>
            )}
            <button type="button" className="button button--danger" onClick={() => window.location.reload()}>
              Reload
            </button>
          </div>
        </div>
      </div>
    )
  }
}
