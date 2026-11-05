import { describe, expect, it } from 'vitest'
import {
  availableModes,
  buildCells,
  effectiveReference,
  nextLabel,
  resolveMode,
  shuffled,
  sliderTracks,
  type ModeInputs
} from '../src/renderer/src/core/modes'
import type { TrackMeta } from '../src/renderer/src/core/types'
import { makeTrack } from './fixtures'

const track = (id: string, visible = true): TrackMeta => makeTrack(id, { visible })

const state = (over: Partial<ModeInputs> = {}): ModeInputs => ({
  tracks: [track('a'), track('b')],
  mode: 'grid',
  referenceId: 'a',
  pair: null,
  maximizedId: null,
  gridCols: 0,
  ...over
})

describe('mode availability', () => {
  it('allows every mode with exactly two tracks', () => {
    expect(availableModes(state())).toEqual({ grid: true, side: true, slider: true, difference: true })
  })

  it('disables the slider for N > 2 unless a pair is picked', () => {
    const tracks = [track('a'), track('b'), track('c')]
    expect(availableModes(state({ tracks })).slider).toBe(false)
    expect(resolveMode(state({ tracks, mode: 'slider' }))).toBe('grid')
    expect(sliderTracks(state({ tracks, pair: ['c', 'a'] }))).toEqual(['c', 'a'])
    expect(resolveMode(state({ tracks, mode: 'slider', pair: ['c', 'a'] }))).toBe('slider')
  })

  it('ignores a pair whose track is hidden', () => {
    const tracks = [track('a'), track('b'), track('c', false)]
    expect(sliderTracks(state({ tracks, pair: ['a', 'c'] }))).toEqual(['a', 'b'])
  })

  it('needs two tracks for difference', () => {
    expect(availableModes(state({ tracks: [track('a')] })).difference).toBe(false)
  })

  it('counts only visible tracks', () => {
    const tracks = [track('a'), track('b'), track('c', false)]
    expect(availableModes(state({ tracks })).slider).toBe(true)
  })
})

describe('effectiveReference', () => {
  it('falls back to the first active track when the reference is hidden', () => {
    expect(effectiveReference(state({ tracks: [track('a', false), track('b'), track('c')] }))).toBe('b')
  })
})

describe('buildCells', () => {
  const tracks = [track('a'), track('b'), track('c'), track('d')]

  it('builds one cell per active track in grid mode', () => {
    const cells = buildCells(state({ tracks }), 1600, 900)
    expect(cells.map((c) => c.trackIds[0])).toEqual(['a', 'b', 'c', 'd'])
    expect(cells.every((c) => c.kind === 'single')).toBe(true)
    expect(new Set(cells.map((c) => c.rect.w)).size).toBe(1)
  })

  it('puts everything in one row in side-by-side mode', () => {
    const cells = buildCells(state({ tracks, mode: 'side' }), 1600, 900)
    expect(new Set(cells.map((c) => c.rect.y))).toEqual(new Set([0]))
  })

  it('compares every other track against the reference in difference mode', () => {
    const cells = buildCells(state({ tracks, mode: 'difference', referenceId: 'c' }), 1600, 900)
    expect(cells.map((c) => c.trackIds)).toEqual([
      ['c', 'a'],
      ['c', 'b'],
      ['c', 'd']
    ])
    expect(cells.every((c) => c.kind === 'diff')).toBe(true)
  })

  it('builds one full-size slider cell for a picked pair', () => {
    const cells = buildCells(state({ tracks, mode: 'slider', pair: ['b', 'd'] }), 1600, 900)
    expect(cells).toHaveLength(1)
    expect(cells[0]).toMatchObject({ kind: 'slider', trackIds: ['b', 'd'], rect: { x: 0, y: 0, w: 1600, h: 900 } })
  })

  it('shows only the maximised track', () => {
    const cells = buildCells(state({ tracks, maximizedId: 'c' }), 1600, 900)
    expect(cells).toHaveLength(1)
    expect(cells[0].trackIds).toEqual(['c'])
  })

  it('honours a fixed column count', () => {
    const cells = buildCells(state({ tracks, gridCols: 1 }), 1600, 900)
    expect(new Set(cells.map((c) => c.rect.x))).toEqual(new Set([0]))
  })
})

describe('nextLabel', () => {
  it('reuses freed letters', () => {
    expect(nextLabel([track('a'), track('c')]).label).toBe('B')
  })
})

describe('blind test order', () => {
  it('shows active tracks in the shuffled order', () => {
    const tracks = [makeTrack('a'), makeTrack('b'), makeTrack('c')]
    const cells = buildCells(state({ tracks, blind: { on: true, order: ['c', 'a', 'b'] } }), 1600, 900)
    expect(cells.map((c) => c.trackIds[0])).toEqual(['c', 'a', 'b'])
  })

  it('always changes the order', () => {
    const items = ['a', 'b', 'c', 'd']
    for (let i = 0; i < 50; i++) expect(shuffled(items)).not.toEqual(items)
    expect(shuffled(['a', 'b'], () => 0.99)).toEqual(['b', 'a'])
    expect(new Set(shuffled(items))).toEqual(new Set(items))
  })
})
