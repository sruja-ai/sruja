import { Component, createElement, lazy } from 'react'
import type { ComponentType, ReactNode } from 'react'

/** What a part that could not be fetched says in its own place. */
export const PART_UNAVAILABLE_MSG =
  'This part could not be loaded. Check the connection. Save or download any unsaved work before you reload the page.'

type BoundaryProps = { children?: ReactNode; fallback?: (notice: ReactNode) => ReactNode }
type BoundaryState = { unavailable: boolean }

/** Catches the error of a part whose code could not be fetched, so the diagram and the rest of the app stay. */
export class LazyPartBoundary extends Component<BoundaryProps, BoundaryState> {
  override state: BoundaryState = { unavailable: false }

  static getDerivedStateFromError(): BoundaryState {
    return { unavailable: true }
  }

  override render(): ReactNode {
    if (!this.state.unavailable) return this.props.children
    const notice = createElement('p', { className: 'form__notice is-warning', role: 'alert' }, PART_UNAVAILABLE_MSG)
    return this.props.fallback ? this.props.fallback(notice) : notice
  }
}

/** Keeps the part's own props and lets a caller place the notice in its shell. */
export function lazyPart<T extends ComponentType<never>>(load: () => Promise<{ default: T }>) {
  type Props = T extends ComponentType<infer P> ? P : never
  const Part = lazy(load as unknown as Parameters<typeof lazy>[0])
  return function LoadedPart({ renderUnavailable, ...props }: Props & { renderUnavailable?: BoundaryProps['fallback'] }) {
    return createElement(LazyPartBoundary, { fallback: renderUnavailable }, createElement(Part, props))
  }
}
