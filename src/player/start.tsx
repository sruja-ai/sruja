import { createRoot } from 'react-dom/client'
import { Player } from './Player.tsx'
import { playerSource } from './source.ts'

const root = createRoot(document.getElementById('root')!)
playerSource(new URL(location.href)).then(source => root.render(<Player {...source} />)).catch(() => {
  root.render(<p role="alert">This drawing is unavailable. Check the link or ask the author for a new one.</p>)
})
