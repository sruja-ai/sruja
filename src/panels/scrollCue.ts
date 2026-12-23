import { useLayoutEffect, useRef, useState } from 'react'

/** Reports whether a scrollable element has content above or below its visible frame. */
export function scrollEdgesOf(el: Pick<HTMLElement, 'scrollTop' | 'clientHeight' | 'scrollHeight'>): { above: boolean; below: boolean } {
  return {
    above: el.scrollTop > 1,
    below: el.scrollTop + el.clientHeight < el.scrollHeight - 1,
  }
}

/**
 * Returns a ref for a scrollable element and the class names for the element around it, which fades the edges
 * that have more content past them. `contentKey` changes when the children do, so that new ones are measured.
 */
export function useScrollCue<T extends HTMLElement>(contentKey = '') {
  const ref = useRef<T>(null)
  const [edges, setEdges] = useState({ above: false, below: false })

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => {
      const next = scrollEdgesOf(el)
      setEdges((prev) => (prev.above === next.above && prev.below === next.below ? prev : next))
    }
    measure()
    el.addEventListener('scroll', measure, { passive: true })
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null
    observer?.observe(el)
    // The element keeps its height when a child grows inside it, so the children are observed too.
    for (const child of el.children) observer?.observe(child)
    return () => {
      el.removeEventListener('scroll', measure)
      observer?.disconnect()
    }
  }, [contentKey])

  const className = ['scroll-cue', edges.above && 'is-more-above', edges.below && 'is-more-below'].filter(Boolean).join(' ')
  return { ref, className }
}
