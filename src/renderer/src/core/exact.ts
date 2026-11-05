import { createFile, DataStream, Endianness, MP4BoxBuffer, type Movie } from 'mp4box'
import { buildFrameTable, decodeRange, frameIndexAt, type FrameTable, type SampleLike } from './frametable'
import type { ByteSource } from './source'

const PARSE_CHUNK = 1 << 20
const LOOKAHEAD = 10
const CACHE_LIMIT = 24

interface Job {
  index: number
  resolve: (f: VideoFrame | null) => void
}

/**
 * Frame-exact random access to an MP4/MOV video track with WebCodecs.
 *
 * mp4box parses only the sample table (the media data is never loaded into memory); individual
 * samples are read on demand from the ByteSource. A request for frame k decodes from the
 * preceding keyframe through k plus a short lookahead, and caches the results so stepping
 * forward is instant. Only the most recent request is honoured while the decoder is busy, so
 * scrubbing never builds up a backlog.
 *
 * Returned frames are clones owned by the caller, who must close() them.
 */
export class ExactDecoder {
  private decoder: VideoDecoder | null = null
  private cache = new Map<number, VideoFrame>()
  private pending: Job | null = null
  private running = false
  private closed = false
  private byTimestamp = new Map<number, number>()

  private constructor(
    private src: ByteSource,
    private samples: SampleLike[],
    readonly table: FrameTable,
    private config: VideoDecoderConfig,
    private timescale: number,
    readonly width: number,
    readonly height: number
  ) {
    table.frames.forEach((f, i) => this.byTimestamp.set(f.timestampUs, i))
  }

  /** Parses the container and checks decoder support. Resolves null when frame-exact access is unavailable. */
  static async open(src: ByteSource): Promise<ExactDecoder | null> {
    if (typeof VideoDecoder === 'undefined') return null
    const file = createFile(false)
    let movie: Movie | null = null
    file.onReady = (m) => (movie = m)
    file.onError = () => undefined
    let pos = 0
    try {
      while (!movie && pos < src.size) {
        const buf = await src.read(pos, Math.min(src.size, pos + PARSE_CHUNK))
        const next = file.appendBuffer(MP4BoxBuffer.fromArrayBuffer(buf, pos))
        pos = next > pos ? next : pos + buf.byteLength
      }
      if (!movie) file.flush()
    } catch {
      return null
    }
    const m = movie as Movie | null
    const vt = m?.videoTracks[0]
    if (!m || !vt) return null
    const trak = file.getTrackById(vt.id)
    const samples = trak.samples as unknown as SampleLike[]
    if (!samples?.length) return null

    // avcC / hvcC must be passed as `description`; VP9 and AV1 configure from the bitstream.
    const description = /^(avc|hvc|hev)/.test(vt.codec) ? descriptionOf(trak) : undefined
    const base: VideoDecoderConfig = {
      codec: vt.codec.startsWith('vp08') ? 'vp8' : vt.codec,
      codedWidth: vt.video?.width ?? vt.track_width,
      codedHeight: vt.video?.height ?? vt.track_height,
      ...(description ? { description } : {})
    }
    // Prefer software decoding: its frames live in CPU memory, so holding a cache of them never
    // starves a hardware decoder's small output pool. Fall back to hardware (needed for HEVC).
    let config: VideoDecoderConfig | null = null
    for (const hw of ['prefer-software', 'no-preference'] as const) {
      const c = { ...base, hardwareAcceleration: hw }
      try {
        if ((await VideoDecoder.isConfigSupported(c)).supported) {
          config = c
          break
        }
      } catch {
        // try the next option
      }
    }
    if (!config) return null
    const table = buildFrameTable(samples, vt.timescale)
    return new ExactDecoder(src, samples, table, config, vt.timescale, base.codedWidth!, base.codedHeight!)
  }

  get fps(): number {
    return this.table.fps
  }

  get frameCount(): number {
    return this.table.frames.length
  }

  indexAt(t: number): number {
    return frameIndexAt(this.table, t)
  }

  timeOf(index: number): number {
    return this.table.frames[Math.max(0, Math.min(index, this.table.frames.length - 1))]?.time ?? 0
  }

  /** Exact frame `index` (a clone the caller must close), or null if superseded by a newer request. */
  getFrame(index: number): Promise<VideoFrame | null> {
    if (this.closed) return Promise.resolve(null)
    const k = Math.max(0, Math.min(index, this.table.frames.length - 1))
    const hit = this.cache.get(k)
    if (hit) {
      this.touch(k, hit)
      return Promise.resolve(hit.clone())
    }
    return new Promise((resolve) => {
      this.pending?.resolve(null)
      this.pending = { index: k, resolve }
      void this.pump()
    })
  }

  private touch(k: number, f: VideoFrame): void {
    this.cache.delete(k)
    this.cache.set(k, f)
  }

  private async pump(): Promise<void> {
    if (this.running) return
    this.running = true
    try {
      while (this.pending && !this.closed) {
        const job = this.pending
        this.pending = null
        const cached = this.cache.get(job.index)
        if (cached) {
          job.resolve(cached.clone())
          continue
        }
        try {
          await this.decodeAround(job.index)
        } catch (e) {
          console.warn('exact decode failed', e)
          this.resetDecoder()
        }
        const f = this.cache.get(job.index)
        job.resolve(f ? f.clone() : null)
      }
    } finally {
      this.running = false
    }
  }

  private ensureDecoder(): VideoDecoder {
    if (this.decoder && this.decoder.state !== 'closed') return this.decoder
    this.decoder = new VideoDecoder({
      output: (frame) => this.onOutput(frame),
      error: (e) => console.warn('VideoDecoder error', e)
    })
    this.decoder.configure(this.config)
    return this.decoder
  }

  private resetDecoder(): void {
    try {
      this.decoder?.close()
    } catch {
      // already closed
    }
    this.decoder = null
  }

  private keepWindow: [number, number] = [0, 0]

  private onOutput(frame: VideoFrame): void {
    const k = this.byTimestamp.get(frame.timestamp)
    if (k === undefined || this.closed || k < this.keepWindow[0] || k > this.keepWindow[1] || this.cache.has(k)) {
      frame.close()
      return
    }
    this.cache.set(k, frame)
    while (this.cache.size > CACHE_LIMIT) {
      // Evict the least recently used frame that is outside the window just requested.
      const victim = [...this.cache.keys()].find((i) => i < this.keepWindow[0] || i > this.keepWindow[1]) ?? this.cache.keys().next().value!
      this.cache.get(victim)!.close()
      this.cache.delete(victim)
    }
  }

  private async decodeAround(k: number): Promise<void> {
    const { start, end } = decodeRange(this.table, this.samples, k, LOOKAHEAD)
    this.keepWindow = [Math.max(0, k - 2), k + LOOKAHEAD]
    const dec = this.ensureDecoder()
    // One contiguous read for the whole GOP span is much faster than per-sample requests.
    const first = this.samples[start]
    let lo = first.offset
    let hi = first.offset + first.size
    for (let i = start; i <= end; i++) {
      lo = Math.min(lo, this.samples[i].offset)
      hi = Math.max(hi, this.samples[i].offset + this.samples[i].size)
    }
    const span = hi - lo < 64 << 20 ? new Uint8Array(await this.src.read(lo, hi)) : null
    for (let i = start; i <= end; i++) {
      const s = this.samples[i]
      const data = span
        ? span.subarray(s.offset - lo, s.offset - lo + s.size)
        : new Uint8Array(await this.src.read(s.offset, s.offset + s.size))
      const presentation = this.table.frames[this.byDecodeIndex(i)]
      dec.decode(
        new EncodedVideoChunk({
          type: i === start ? 'key' : s.is_sync ? 'key' : 'delta',
          timestamp: presentation.timestampUs,
          duration: Math.round((s.duration / this.timescale) * 1e6),
          data
        })
      )
    }
    await dec.flush()
  }

  private decodeToPresentation: Int32Array | null = null
  private byDecodeIndex(i: number): number {
    if (!this.decodeToPresentation) {
      this.decodeToPresentation = new Int32Array(this.samples.length)
      this.table.frames.forEach((f, p) => (this.decodeToPresentation![f.decodeIndex] = p))
    }
    return this.decodeToPresentation[i]
  }

  close(): void {
    this.closed = true
    this.pending?.resolve(null)
    this.pending = null
    for (const f of this.cache.values()) f.close()
    this.cache.clear()
    this.resetDecoder()
  }
}

/** Serialises the codec configuration box (avcC / hvcC) WebCodecs expects as `description`. */
function descriptionOf(trak: ReturnType<ReturnType<typeof createFile>['getTrackById']>): Uint8Array | undefined {
  for (const entry of trak.mdia.minf.stbl.stsd.entries as unknown as Record<string, { write: (s: DataStream) => void }>[]) {
    const box = entry['avcC'] ?? entry['hvcC']
    if (box) {
      const stream = new DataStream(undefined, 0, Endianness.BIG_ENDIAN)
      box.write(stream)
      return new Uint8Array(stream.buffer, 8) // drop the box header
    }
  }
  return undefined
}
