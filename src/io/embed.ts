import { linkTo, sharedLinkIn } from './shareAddress.ts'

/** Keep only the validated anonymous share, never editor navigation, team links or sign-in parameters. */
export function embedCode(address: string): string | null {
  if (!URL.canParse(address)) return null
  const url = new URL(address)
  const link = sharedLinkIn(url.hash)
  if (!link?.key || !['http:', 'https:'].includes(url.protocol)) return null
  return iframe(linkTo(new URL('./embed.html', url).href, link))
}

export function exampleEmbedCode(app: URL): string {
  const url = new URL('./embed.html', app)
  url.searchParams.set('example', app.searchParams.get('example') ?? '')
  return iframe(url.href)
}

function iframe(address: string): string {
  const src = address.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
  return `<iframe title="Sruja diagram" src="${src}" style="width:100%;aspect-ratio:16/10;min-height:440px;border:0;border-radius:16px" allowfullscreen loading="lazy" referrerpolicy="no-referrer"></iframe>`
}
