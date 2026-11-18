import { buildCells, effectiveReference, type ModeInputs } from './modes'
import type { Affine } from './alignmath'
import type { Alignment, Cell, Rect, TrackMeta, ViewState } from './types'
import { mediaRect } from './view'
import { implicitAffine } from './geometry'

export interface SceneCell extends Cell {
  /** Track whose geometry drives the cell (slider: left, diff: target, single: itself). */
  primaryId: string
  /** Size the cell's media is laid out at: the primary track's, or the reference's when aligned. */
  geom: { w: number; h: number }
  media: Rect
  /** Per entry of `trackIds`: reference → track texture transform when aligned, else null. */
  uv: (Affine | null)[]
  /** Per entry of `trackIds`: the track's content rectangle when aligned (bars excluded), else null. */
  clip: (Clip | null)[]
}

export type Clip = [number, number, number, number]

/** Content rectangle of an aligned track (normalised, its own image), or null. */
export function activeClip(s: AlignInputs, id: string): Clip | null {
  return explicitAlignment(s, id) ? (s.alignments![id].clip ?? null) : null
}

export interface AlignInputs {
  alignOn?: boolean
  alignments?: Record<string, Alignment>
  referenceId: string | null
  tracks: TrackMeta[]
}

/** The user's (or auto) alignment of a track onto the current reference, if applied. */
export function explicitAlignment(s: AlignInputs, id: string): Affine | null {
  if (!s.alignOn || !s.alignments) return null
  const a = s.alignments[id]
  if (!a) return null
  const ref = effectiveReference(s)
  return ref && a.refId === ref && id !== ref ? a.m : null
}

/**
 * The transform a track is drawn and measured with (reference frame → its own image): its
 * alignment, else the pixel-for-pixel mapping for pictures a few pixels off or an integer factor
 * smaller than the reference (see geometry.ts), else null.
 */
export function activeAlignment(s: AlignInputs, id: string): Affine | null {
  const explicit = explicitAlignment(s, id)
  if (explicit) return explicit
  const ref = effectiveReference(s)
  if (!ref || ref === id) return null
  const t = s.tracks.find((x) => x.id === id)
  const r = s.tracks.find((x) => x.id === ref)
  if (!t || !r || t.missing || r.missing) return null
  return implicitAffine({ w: r.width, h: r.height }, { w: t.width, h: t.height })
}

/** Layout size of a track: aligned tracks are shown in the reference's frame. */
export function geometryOf(s: AlignInputs, id: string): { w: number; h: number } {
  const t = s.tracks.find((x) => x.id === id)
  if (activeAlignment(s, id)) {
    const ref = s.tracks.find((x) => x.id === effectiveReference(s))
    if (ref) return { w: ref.width, h: ref.height }
  }
  return { w: t?.width ?? 1, h: t?.height ?? 1 }
}

export function primaryTrackId(cell: Cell): string {
  return cell.kind === 'diff' ? cell.trackIds[1] : cell.trackIds[0]
}

/** Cells plus the on-screen media rect of each, under the shared camera. */
export function buildScene(s: ModeInputs & AlignInputs & { view: ViewState }, width: number, height: number): SceneCell[] {
  return buildCells(s, width, height).map((cell) => {
    const primaryId = primaryTrackId(cell)
    const geom = geometryOf(s, primaryId)
    return {
      ...cell,
      primaryId,
      geom,
      media: mediaRect(cell.rect, geom.w, geom.h, s.view),
      uv: cell.trackIds.map((id) => activeAlignment(s, id)),
      clip: cell.trackIds.map((id) => activeClip(s, id))
    }
  })
}

export function cellAt(cells: SceneCell[], x: number, y: number): SceneCell | undefined {
  return cells.find((c) => x >= c.rect.x && x <= c.rect.x + c.rect.w && y >= c.rect.y && y <= c.rect.y + c.rect.h)
}
