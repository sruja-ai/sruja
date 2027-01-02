import { useEffect, useState } from 'react'
import type { reviewScene } from '../io/reviewOrbit.ts'
import './review-orbit.css'

type Scene = NonNullable<ReturnType<typeof reviewScene>>

export function Viewer({ scene, version, close }: { scene: Scene; version: number; close: () => void }) {
  const [playing, play] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [angle, turn] = useState(20)
  const [zoom, scale] = useState(1)
  const [phase, advance] = useState(0)
  const [focus, inspect] = useState(-1)
  useEffect(() => {
    if (!playing) return
    const timer = window.setInterval(() => {
      if (!document.hidden) advance(t => (t + 1) % 48)
    }, 50)
    return () => window.clearInterval(timer)
  }, [playing])
  const selected = scene.nodes[focus]
  const name = (id: string) => scene.nodes.find(n => n.id === id)?.name
  const svg = scene.frame(angle * Math.PI / 180 + 0.14 * Math.sin(phase / 48 * Math.PI * 2), phase / 48, focus)
  return <>
    <header><strong>Version {version} · 3D overview</strong><button onClick={close}>Close</button></header>
    <div className="orbit-stage">
      <img style={{ width: zoom * 100 + '%' }} alt="Illustrated connections between the published blocks" src={'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)} />
    </div>
    <footer>
      <button onClick={() => play(!playing)}>{playing ? 'Pause' : 'Play'}</button>
      <label>Rotate <input name="orbitAngle" type="range" min="-180" max="180" value={angle} onChange={e => turn(Number(e.target.value))} /></label>
      <label>Zoom <input name="orbitZoom" type="range" min="1" max="4" step=".1" value={zoom} onChange={e => scale(Number(e.target.value))} /></label>
      <button onClick={() => { turn(20); scale(1); inspect(-1) }}>Fit</button>
      <select name="orbitBlock" aria-label="Inspect block" value={focus} onChange={e => inspect(Number(e.target.value))}>
        <option value="-1">Inspect a block</option>
        {scene.nodes.map((n,i) => <option key={n.id} value={i}>{n.name}</option>)}
      </select>
    </footer>
    {selected && <ul>{scene.links.filter(e => e.from === selected.id || e.to === selected.id).map(e =>
      <li key={e.id}>{name(e.from)} → {name(e.to)} {e.label && '· ' + e.label}</li>)}</ul>}
    <p>Motion illustrates connection direction. Layout is simplified. Open the diagram for groups and notes.</p>
  </>
}
