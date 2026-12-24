import { copyText } from '../io/systemClipboard.ts'
import { useUi } from '../state/ui.ts'

/** Shows a link that was made after Share closed and that this browser could not keep, until it is dismissed. */
export function offerUnkeptLink(link: string, message = 'The link was made after Share closed, and this browser could not keep a note of it. Copy it now.'): void {
  useUi.getState().toast('error', message, {
    stays: true,
    detail: link,
    action: {
      label: 'Copy link',
      // The message goes away when its button is pressed, so a copy that was refused brings the address back.
      run: () => void copyText(link).then((copied) => {
        if (!copied) offerUnkeptLink(link, 'The browser would not let the link be copied. Select it here and copy it yourself.')
      }),
    },
  })
}
