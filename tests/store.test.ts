import { beforeEach, describe, expect, it } from 'vitest'
import { useStore } from '../src/renderer/src/store'
import type { TrackMeta } from '../src/renderer/src/core/types'

const track = (id: string, kind: TrackMeta['kind'] = 'video', duration = 5): TrackMeta => ({
  id,
  label: id.toUpperCase(),
  color: '#fff',
  name: id,
  kind,
  width: 100,
  height: 100,
  duration,
  fps: 30,
  fpsEstimated: false,
  visible: true,
  thumbnail: '',
  sizeBytes: 1
})

const initial = useStore.getState()
beforeEach(() => useStore.setState(initial, true))

describe('store', () => {
  it('sets reference and audio to the first tracks on import', () => {
    useStore.getState().addTracks([track('a', 'image'), track('b'), track('c')])
    const s = useStore.getState()
    expect(s.referenceId).toBe('a')
    expect(s.audioId).toBe('b')
  })

  it('caps the number of tracks at 16', () => {
    useStore.getState().addTracks(Array.from({ length: 20 }, (_, i) => track(`t${i}`)))
    expect(useStore.getState().tracks).toHaveLength(16)
    expect(useStore.getState().toast).toMatch(/16/)
  })

  it('enters the slider after Ctrl-clicking two cells and returns with Esc', () => {
    const s = useStore.getState()
    s.addTracks([track('a'), track('b'), track('c')])
    s.setMode('side')
    useStore.getState().toggleSelect('c')
    expect(useStore.getState().selection).toEqual(['c'])
    useStore.getState().toggleSelect('a')
    let st = useStore.getState()
    expect(st.mode).toBe('slider')
    expect(st.pair).toEqual(['c', 'a'])
    st.exitTransient()
    st = useStore.getState()
    expect(st.mode).toBe('side')
    expect(st.pair).toBeNull()
  })

  it('refuses the slider mode for three tracks without a pair', () => {
    useStore.getState().addTracks([track('a'), track('b'), track('c')])
    useStore.getState().setMode('slider')
    expect(useStore.getState().mode).toBe('grid')
  })

  it('drops the pair and reassigns reference when a track is removed', () => {
    const s = useStore.getState()
    s.addTracks([track('a'), track('b'), track('c')])
    s.openPair('a', 'b')
    useStore.getState().removeTrack('a')
    const st = useStore.getState()
    expect(st.pair).toBeNull()
    expect(st.mode).toBe('grid')
    expect(st.referenceId).toBe('b')
  })

  it('clamps seeks to the timeline and bumps the seek token', () => {
    const s = useStore.getState()
    s.addTracks([track('a', 'video', 3), track('b', 'video', 4)])
    s.seek(10)
    expect(useStore.getState().time).toBe(4)
    expect(useStore.getState().seekToken).toBe(1)
  })

  it('does not play when only images are loaded', () => {
    useStore.getState().addTracks([track('a', 'image', 0)])
    useStore.getState().togglePlay()
    expect(useStore.getState().playing).toBe(false)
  })

  it('reorders tracks', () => {
    useStore.getState().addTracks([track('a'), track('b'), track('c')])
    useStore.getState().moveTrack('c', 0)
    expect(useStore.getState().tracks.map((t) => t.id)).toEqual(['c', 'a', 'b'])
  })
})
