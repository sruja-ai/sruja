import { useLayoutEffect, useRef, useState } from 'react'

/** Reports whether a scrollable element has content above or below its visible frame. */
export function scrollEdgesOf(el: Pick<HTMLElement, 'scrollTop' | 'clientHeight' | 'scrollHeight'>): { above: boolean; below: boolean } {
  return {
    above: el.scrollTop > 1,
    below: el.scrollTop + el.clientHeight < el.scrollHeight - 1,
  }
}

/**
 * Brings a control focused by keyboard wholly into view, clear of the faded edges. Firefox leaves one that is partly
 * hidden where it is. A press of the pointer moves nothing, or the control would slide away under it.
 */
export function showFocusedControl(event: Pick<FocusEvent, 'target'>): void {
  const control = event.target
  if (control instanceof Element && control.matches(':focus-visible')) control.scrollIntoView({ block: 'nearest' })
}

/** Reports whether a horizontally scrollable element has content left or right of its visible frame. */
export function horizontalScrollEdgesOf(el: Pick<HTMLElement, 'scrollLeft' | 'clientWidth' | 'scrollWidth'>): { left: boolean; right: boolean } {
  return {
    left: el.scrollLeft > 1,
    right: el.scrollLeft + el.clientWidth < el.scrollWidth - 1,
  }
}

/**
 * Returns a ref for a horizontally scrollable element and edge flags indicating overflow on the left or right.
 * `contentKey` changes when the children do, so new items are measured.
 */
export function useHorizontalScrollCue<T extends HTMLElement>(contentKey = '') {
  const ref = useRef<T>(null)
  const [edges, setEdges] = useState({ left: false, right: false })

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => {
      const next = horizontalScrollEdgesOf(el)
      setEdges((prev) => (prev.left === next.left && prev.right === next.right ? prev : next))
    }
    measure()
    el.addEventListener('scroll', measure, { passive: true })
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null
    observer?.observe(el)
    for (const child of el.children) observer?.observe(child)
    return () => {
      el.removeEventListener('scroll', measure)
      observer?.disconnect()
    }
  }, [contentKey])

  return { ref, ...edges }
}

/**
 * Returns a ref for a scrollable element and the class names for the element around it, which fades the edges
 * that have more content past them. `contentKey` changes when the children do, so that new ones are measured.
 */
export function useScrollCue<T extends HTMLElement>(contentKey = '', enabled = true) {
  const ref = useRef<T>(null)
  const [edges, setEdges] = useState({ above: false, below: false })

  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !enabled) return
    const measure = () => {
      const next = scrollEdgesOf(el)
      setEdges((prev) => (prev.above === next.above && prev.below === next.below ? prev : next))
    }
    measure()
    el.addEventListener('scroll', measure, { passive: true })
    el.addEventListener('focusin', showFocusedControl)
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null
    observer?.observe(el)
    // The element keeps its height when a child grows inside it, so the children are observed too.
    for (const child of el.children) observer?.observe(child)
    return () => {
      el.removeEventListener('scroll', measure)
      el.removeEventListener('focusin', showFocusedControl)
      observer?.disconnect()
    }
  }, [contentKey, enabled])

  const className = ['scroll-cue', edges.above && 'is-more-above', edges.below && 'is-more-below'].filter(Boolean).join(' ')
  return { ref, className }
}
