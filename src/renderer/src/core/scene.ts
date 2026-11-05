import { buildCells, type ModeInputs } from './modes'
import type { Cell, Rect, TrackMeta, ViewState } from './types'
import { mediaRect } from './view'

export interface SceneCell extends Cell {
  /** Track whose geometry drives the cell (slider: left, diff: target, single: itself). */
  primaryId: string
  media: Rect
}

export function primaryTrackId(cell: Cell): string {
  return cell.kind === 'diff' ? cell.trackIds[1] : cell.trackIds[0]
}

/** Cells plus the on-screen media rect of each, under the shared camera. */
export function buildScene(s: ModeInputs & { view: ViewState }, width: number, height: number): SceneCell[] {
  const byId = new Map<string, TrackMeta>(s.tracks.map((t) => [t.id, t]))
  return buildCells(s, width, height).map((cell) => {
    const primaryId = primaryTrackId(cell)
    const t = byId.get(primaryId)!
    return { ...cell, primaryId, media: mediaRect(cell.rect, t.width, t.height, s.view) }
  })
}

export function cellAt(cells: SceneCell[], x: number, y: number): SceneCell | undefined {
  return cells.find((c) => x >= c.rect.x && x <= c.rect.x + c.rect.w && y >= c.rect.y && y <= c.rect.y + c.rect.h)
}
