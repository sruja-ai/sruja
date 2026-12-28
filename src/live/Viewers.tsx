import type { ViewerList } from '../io/liveSession.ts'

export function Viewers({ list }: { list: ViewerList | null | undefined }) {
  if (!list) return <span>{list === undefined ? 'Checking viewers…' : 'Viewer list unavailable'}</span>
  const unnamed = list.count - list.names.length
  return <details className="live-viewers">
    <summary>{list.count} viewing now</summary>
    {list.names.map((name, i) => <div key={i}><bdi>{name}</bdi></div>)}
    {unnamed > 0 && <div>{unnamed} viewing without a name</div>}
    {!list.count && <div>No readers have joined.</div>}
  </details>
}
