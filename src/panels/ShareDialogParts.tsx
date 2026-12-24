import type { ComponentProps } from 'react'
import { Dialog } from './Dialog.tsx'
import { lazyPart } from './lazyPart.ts'

const LinkAccess = lazyPart(() => import('./LinkAccessControl.tsx').then((module) => ({ default: module.LinkAccess })))
const Publish = lazyPart(() => import('./PublishSheet.tsx').then((module) => ({ default: module.PublishSheet })))
const Settings = lazyPart(() => import('./LinkSettings.tsx').then((module) => ({ default: module.LinkSettings })))

export function ShareLinkAccess(props: ComponentProps<typeof LinkAccess>) {
  return <LinkAccess {...props} />
}

export function PublishDialogPart(props: ComponentProps<typeof Publish>) {
  return <Publish {...props} renderUnavailable={(notice) => <Dialog title="Publish update" onClose={props.actions.close} opener={props.opener}>{notice}</Dialog>} />
}

export function LinkSettingsPart(props: ComponentProps<typeof Settings>) {
  return <Settings {...props} renderUnavailable={(notice) => <Dialog title="Link settings" onClose={props.onClose}>{notice}</Dialog>} />
}
