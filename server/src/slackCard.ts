/** A version link, with an optional private Slack file reference. */
const plain = (text: string) => ({ type: 'plain_text', text, emoji: false })
export const labels = { approve: 'Approve', changes: 'Request changes', comment: 'Comment' }
export type SlackAction = keyof typeof labels

export function reviewBlocks(version: number, url: string, target?: string, file?: string, animated = false) {
  return [
    { type: 'header', text: plain('Architecture review') },
    { type: 'section', text: { type: 'mrkdwn', text: `*Version ${version}*  •  Private review\n<${url.replaceAll('&', '&amp;')}|Open diagram in Sruja>`, verbatim: true } },
    ...(file ? [{ type: 'image', slack_file: { id: file }, alt_text: `Architecture diagram for version ${version}. Open in Sruja for details.` }] : []),
    ...(file && animated ? [
      { type: 'section', text: { type: 'mrkdwn', text: `<${url.replaceAll('&', '&amp;')}&amp;view=orbit|Explore in 3D> · Illustrative motion only`, verbatim: true } },
    ] : []),
    ...(target ? [
      { type: 'context', elements: [plain('Open the diagram first to enable Slack actions for this version.')] },
      { type: 'actions', elements: Object.entries(labels).map(([action, label]) => ({
        type: 'button', action_id: 'sruja_' + action, text: plain(label), value: target,
        ...(action === 'approve' ? { style: 'primary' } : {}),
      })) },
    ] : [{ type: 'context', elements: [plain('Review the diagram and record your decision in Sruja.')] }]),
  ]
}

export function actionModal(version: number, action: SlackAction, metadata: string) {
  return {
    type: 'modal', callback_id: 'sruja_review', private_metadata: metadata,
    title: plain('Architecture review'), submit: plain(labels[action]), close: plain('Cancel'),
    blocks: [
      { type: 'section', text: plain(`${labels[action]} · Version ${version}\nVisible to everyone with access to this link. ${action === 'comment' ? 'Your decision stays unchanged.' : 'This records your decision in Sruja.'}`) },
      { type: 'input', block_id: 'review', optional: action === 'approve',
        label: plain(action === 'changes' ? 'What needs to change?' : 'Comment'),
        element: { type: 'plain_text_input', action_id: 'body', multiline: true, max_length: 1000 } },
    ],
  }
}

export function resultModal(text: string) {
  return { type: 'modal', title: plain('Architecture review'), close: plain('Close'),
    blocks: [{ type: 'section', text: plain(text) }] }
}
