// The popup has no opener. A same-origin signal only prompts an authenticated read.
// Never send the OAuth handoff, account or workspace through this channel.
function connectionChannel(share: string): BroadcastChannel | null {
  try {
    return new window.BroadcastChannel('sruja-slack-' + share)
  } catch {
    // Storage restrictions can block the channel. The owner can still use Check again.
    return null
  }
}

export function signalSlackConnection(share: string): void {
  const channel = connectionChannel(share)
  try {
    channel?.postMessage('refresh')
  } catch {
    // The service already confirmed the connection. The original tab can refresh manually.
  } finally {
    channel?.close()
  }
}

export function onSlackConnection(share: string, refresh: () => void): () => void {
  const channel = connectionChannel(share)
  if (channel) channel.onmessage = (event) => {
    if (event.data === 'refresh') refresh()
  }
  return () => channel?.close()
}
