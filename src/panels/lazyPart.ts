import { Component, createElement, lazy } from 'react'
import type { ComponentType, ReactNode } from 'react'

/** What a part that could not be fetched says in its own place. */
export const PART_UNAVAILABLE_MSG =
  'This part could not be loaded. Check the connection, then reload the page. Your diagrams are kept in this browser.'

type BoundaryProps = { children: ReactNode }
type BoundaryState = { unavailable: boolean }

/** Catches the error of a part whose code could not be fetched, so the diagram and the rest of the app stay. */
export class LazyPartBoundary extends Component<BoundaryProps, BoundaryState> {
  override state: BoundaryState = { unavailable: false }

  static getDerivedStateFromError(): BoundaryState {
    return { unavailable: true }
  }

  override render(): ReactNode {
    if (!this.state.unavailable) return this.props.children
    return createElement('p', { className: 'form__notice is-warning', role: 'alert' }, PART_UNAVAILABLE_MSG)
  }
}

/** Returns the part's own props type, which React's `lazy` would widen. */
export function lazyPart<T extends ComponentType<never>>(load: () => Promise<{ default: T }>): T {
  const Part = lazy(load as unknown as Parameters<typeof lazy>[0])
  function LoadedPart(props: never) {
    return createElement(LazyPartBoundary, null, createElement(Part, props))
  }
  return LoadedPart as unknown as T
}
