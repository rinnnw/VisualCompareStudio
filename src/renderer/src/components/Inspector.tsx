import { useEffect, useMemo, useReducer, useRef } from 'react'
import { useStore } from '../store'
import { exactFrames } from '../core/exactframes'
import { currentSource, samplePatch } from '../core/pixels'
import { loupePosition, pixelAt, pixelCenterOnScreen, toHex } from '../core/inspect'
import { apply, type Affine } from '../core/alignmath'
import { deltaE2000, srgbToLab } from '../core/color'
import { sourceSize } from '../gl/renderer'
import type { SceneCell } from '../core/scene'
import type { Rect, TrackMeta } from '../core/types'
import { t as tr } from '../../../shared/i18n'

const R = 5 // loupe radius in source pixels → 11×11
const LOUPE = 132

interface Sample {
  id: string
  x: number
  y: number
  w: number
  h: number
  patch: ImageData
  rgba: [number, number, number, number]
}

export interface Hover {
  u: number
  v: number
}

function Loupe({ s, anchor, bounds, color, label, shift }: { s: Sample; anchor: { x: number; y: number }; bounds: Rect; color: string; label: string; shift: number }): React.JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current!
    const dpr = window.devicePixelRatio || 1
    c.width = LOUPE * dpr
    c.height = LOUPE * dpr
    const ctx = c.getContext('2d')!
    const tmp = new OffscreenCanvas(s.patch.width, s.patch.height)
    tmp.getContext('2d')!.putImageData(s.patch, 0, 0)
    // checkerboard under transparent pixels
    const cell = (LOUPE * dpr) / s.patch.width
    for (let y = 0; y < s.patch.height; y++)
      for (let x = 0; x < s.patch.width; x++) {
        ctx.fillStyle = (x + y) % 2 ? '#3a3a3f' : '#2a2a2e'
        ctx.fillRect(x * cell, y * cell, cell, cell)
      }
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(tmp, 0, 0, c.width, c.height)
    ctx.strokeStyle = 'rgba(0,0,0,0.25)'
    ctx.lineWidth = 1
    for (let i = 1; i < s.patch.width; i++) {
      ctx.beginPath()
      ctx.moveTo(i * cell, 0)
      ctx.lineTo(i * cell, c.height)
      ctx.moveTo(0, i * cell)
      ctx.lineTo(c.width, i * cell)
      ctx.stroke()
    }
    ctx.strokeStyle = '#fff'
    ctx.lineWidth = 2 * dpr
    ctx.strokeRect(R * cell, R * cell, cell, cell)
    ctx.strokeStyle = '#000'
    ctx.lineWidth = 1 * dpr
    ctx.strokeRect(R * cell - 1.5 * dpr, R * cell - 1.5 * dpr, cell + 3 * dpr, cell + 3 * dpr)
  }, [s])
  const pos = loupePosition(anchor, LOUPE, bounds)
  return (
    <div className="loupe" style={{ left: pos.x + shift, top: pos.y, borderColor: color }}>
      <canvas ref={ref} style={{ width: LOUPE, height: LOUPE }} />
      <span className="loupe-label" style={{ background: color }}>
        {label}
      </span>
    </div>
  )
}

/**
 * Pixel inspector: the hovered image point is located in every track (at each track's own
 * resolution), marked in every cell, magnified in loupes and listed with its values and the
 * CIEDE2000 difference from the reference.
 */
export function Inspector({
  cells,
  hover,
  byId,
  order,
  refId,
  blindHidden,
  blindPos,
  transformFor
}: {
  cells: SceneCell[]
  hover: Hover | null
  byId: Map<string, TrackMeta>
  order: TrackMeta[]
  refId: string | null
  blindHidden: boolean
  blindPos: Map<string, number> | null
  transformFor: (id: string) => { m: Affine; clip: [number, number, number, number] | null } | null
}): React.JSX.Element | null {
  // Re-sample when a new exact frame arrives or playback advances.
  const [tick, bump] = useReducer((x: number) => x + 1, 0)
  const time = useStore((s) => s.time)
  useEffect(() => exactFrames.subscribe(bump), [])

  const samples = useMemo(() => {
    const out = new Map<string, Sample>()
    if (!hover) return out
    const ids = new Set(cells.flatMap((c) => c.trackIds))
    for (const id of ids) {
      const src = currentSource(id)
      if (!src) continue
      const { w, h } = sourceSize(src)
      if (!w || !h) continue
      // aligned tracks: the hovered reference point maps to a different spot in their own image
      const tr = transformFor(id)
      const [u, v] = tr ? apply(tr.m, hover.u, hover.v) : [hover.u, hover.v]
      const [cx0, cy0, cx1, cy1] = tr?.clip ?? [0, 0, 1, 1]
      if (u < cx0 || v < cy0 || u >= cx1 || v >= cy1) continue
      const { x, y } = pixelAt(u, v, w, h)
      const patch = samplePatch(src, x, y, R)
      const i = (R * patch.width + R) * 4
      out.set(id, { id, x, y, w, h, patch, rgba: [patch.data[i], patch.data[i + 1], patch.data[i + 2], patch.data[i + 3]] })
    }
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hover, cells, tick, time, transformFor])

  if (!hover || samples.size === 0) return null
  const tag = (t: TrackMeta): string => (blindHidden ? `#${blindPos?.get(t.id)}` : blindPos ? `#${blindPos.get(t.id)} ${t.label}` : t.label)
  const color = (t: TrackMeta): string => (blindHidden ? 'var(--blind)' : t.color)
  const ref = refId ? samples.get(refId) : undefined
  const refLab = ref ? srgbToLab(ref.rgba[0] / 255, ref.rgba[1] / 255, ref.rgba[2] / 255) : null
  const showAlpha = [...samples.values()].some((s) => s.rgba[3] < 255)
  const rows = order.filter((t) => samples.has(t.id))

  return (
    <>
      {cells.map((cell) => {
        const ids = cell.kind === 'diff' ? [cell.trackIds[1], cell.trackIds[0]] : cell.trackIds
        if (!ids.some((id) => samples.has(id))) return null
        // marker at the hovered pixel of the cell's layout geometry (the reference frame when aligned)
        const g = pixelAt(hover.u, hover.v, cell.geom.w, cell.geom.h)
        const anchor = pixelCenterOnScreen(cell.media, g.x, g.y, cell.geom.w, cell.geom.h)
        if (anchor.x < cell.rect.x || anchor.x > cell.rect.x + cell.rect.w || anchor.y < cell.rect.y || anchor.y > cell.rect.y + cell.rect.h) return null
        return (
          <div key={cell.key}>
            <div className="inspect-mark" style={{ left: anchor.x, top: anchor.y }} />
            {ids.map((id, i) => {
              const s = samples.get(id)
              const t = byId.get(id)
              if (!s || !t) return null
              return <Loupe key={id} s={s} anchor={anchor} bounds={cell.rect} color={color(t)} label={tag(t)} shift={i * (LOUPE + 6) * (anchor.x + 14 + 2 * LOUPE > cell.rect.x + cell.rect.w ? -1 : 1)} />
            })}
          </div>
        )
      })}
      <div className="inspector-panel" data-testid="inspector">
        <table>
          <thead>
            <tr>
              <th />
              <th>{tr('inspector.position')}</th>
              <th />
              <th>R</th>
              <th>G</th>
              <th>B</th>
              {showAlpha && <th>A</th>}
              <th>HEX</th>
              <th title={tr('inspector.deltaETip')}>ΔE</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => {
              const s = samples.get(t.id)!
              const [r, g, b, a] = s.rgba
              const de = refLab && t.id !== refId ? deltaE2000(refLab, srgbToLab(r / 255, g / 255, b / 255)) : null
              return (
                <tr key={t.id}>
                  <td>
                    <span className="badge" style={{ background: color(t) }}>
                      {tag(t)}
                    </span>
                  </td>
                  <td className="coord">
                    {s.x}, {s.y}
                  </td>
                  <td>
                    <span className="swatch" style={{ background: `rgba(${r},${g},${b},${a / 255})` }} />
                  </td>
                  <td>{r}</td>
                  <td>{g}</td>
                  <td>{b}</td>
                  {showAlpha && <td>{a}</td>}
                  <td className="hex">{toHex(r, g, b)}</td>
                  <td className={de === null ? 'ref' : de < 1 ? 'good' : de < 3 ? 'ok' : 'bad'}>{de === null ? (t.id === refId ? tr('common.reference') : '') : de.toFixed(2)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </>
  )
}
