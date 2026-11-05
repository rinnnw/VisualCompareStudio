import type { TrackMeta } from '../src/renderer/src/core/types'

export function makeTrack(id: string, over: Partial<TrackMeta> = {}): TrackMeta {
  return {
    id,
    label: id.toUpperCase(),
    color: '#fff',
    name: `${id}.mp4`,
    kind: 'video',
    width: 1920,
    height: 1080,
    duration: 5,
    fps: 30,
    fpsSource: 'container',
    visible: true,
    thumbnail: '',
    sizeBytes: 1,
    path: null,
    offset: 0,
    exact: false,
    source: { container: 'mp4', codec: 'h264', plan: 'browser', colorSpace: null, bitDepth: 8, hasAudio: false },
    ...over
  }
}
