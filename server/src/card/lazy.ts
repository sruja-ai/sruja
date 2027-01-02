import type { CardDrawer } from './drawer.ts'

/*
 * The instance's one drawer, made the first time anything is drawn and never at a start: a card published
 * behind SHOWCASE and an opt-in Slack preview share its line, so never two children at once.
 */
let made: Promise<CardDrawer> | undefined

export function theDrawer(): Promise<CardDrawer> {
  return made ??= import('./drawer.ts').then((module) => module.cardDrawer())
}
