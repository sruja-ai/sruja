import { createContext } from 'react'

/** The mask in use on the canvas, which cuts the lines of connections under the words on them. Nothing when no connection has words, since then there is nothing to cut. */
export const LinkWords = createContext<string | null>(null)
