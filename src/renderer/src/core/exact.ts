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

  /** Opens an independent sequential reader (for export) starting at frame `startFrame`. */
  sequential(startFrame: number): SequentialDecoder {
    return new SequentialDecoder(this.src, this.samples, this.table, this.config, this.timescale, startFrame)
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

/**
 * Streams frames in presentation order for export: one continuous decode instead of a
 * keyframe-restart per frame. Request non-decreasing indices with frameAt(); frames before the
 * requested one are released as it goes.
 */
export class SequentialDecoder {
  private dec: VideoDecoder
  private next: number
  private out = new Map<number, VideoFrame>()
  private flushed = false
  private error: unknown = null
  private wake: (() => void) | null = null
  private floor: number
  private buf: { lo: number; hi: number; data: Uint8Array } | null = null
  private decodeToPresentation: Int32Array
  private byTimestamp = new Map<number, number>()

  constructor(
    private src: ByteSource,
    private samples: SampleLike[],
    private table: FrameTable,
    config: VideoDecoderConfig,
    private timescale: number,
    startFrame: number
  ) {
    this.decodeToPresentation = new Int32Array(samples.length)
    table.frames.forEach((f, p) => {
      this.decodeToPresentation[f.decodeIndex] = p
      this.byTimestamp.set(f.timestampUs, p)
    })
    const k0 = Math.max(0, Math.min(startFrame, table.frames.length - 1))
    let start = table.frames[k0].decodeIndex
    while (start > 0 && !samples[start].is_sync) start--
    this.next = start
    this.floor = k0
    this.dec = new VideoDecoder({
      output: (f) => {
        const k = this.byTimestamp.get(f.timestamp)
        if (k === undefined || k < this.floor || this.out.has(k)) f.close()
        else this.out.set(k, f)
        this.wake?.()
      },
      error: (e) => {
        this.error = e
        this.wake?.()
      }
    })
    this.dec.configure(config)
  }

  private waitForOutput(): Promise<void> {
    return new Promise((r) => {
      const t = setTimeout(() => done(), 50)
      const done = (): void => {
        clearTimeout(t)
        this.wake = null
        r()
      }
      this.wake = done
    })
  }

  private async sampleData(i: number): Promise<Uint8Array> {
    const s = this.samples[i]
    if (!this.buf || s.offset < this.buf.lo || s.offset + s.size > this.buf.hi) {
      // Read ahead: one request covering the next ~48 samples.
      let hi = s.offset + s.size
      for (let j = i; j < Math.min(this.samples.length, i + 48); j++) {
        const sj = this.samples[j]
        if (sj.offset < s.offset || sj.offset + sj.size - s.offset > 32 << 20) break
        hi = Math.max(hi, sj.offset + sj.size)
      }
      this.buf = { lo: s.offset, hi, data: new Uint8Array(await this.src.read(s.offset, hi)) }
    }
    return this.buf.data.subarray(s.offset - this.buf.lo, s.offset - this.buf.lo + s.size)
  }

  /** Exact frame `k` (a clone the caller must close). */
  async frameAt(k: number): Promise<VideoFrame> {
    k = Math.max(0, Math.min(k, this.table.frames.length - 1))
    // Requests never go back, so frames before k are no longer needed. Dropping them now (not only
    // once k arrives) matters when skipping ahead: otherwise the buffer fills with skipped frames
    // and the decoder waits forever for room.
    if (k > this.floor) {
      this.floor = k
      for (const [i, f] of this.out) if (i < k) (f.close(), this.out.delete(i))
    }
    for (;;) {
      if (this.error) throw this.error
      const hit = this.out.get(k)
      if (hit) {
        for (const [i, f] of this.out) if (i < k) (f.close(), this.out.delete(i))
        this.floor = k
        return hit.clone()
      }
      if (this.out.size > 24 || this.dec.decodeQueueSize > 8) {
        await this.waitForOutput()
        continue
      }
      if (this.next < this.samples.length) {
        const i = this.next++
        const s = this.samples[i]
        const p = this.table.frames[this.decodeToPresentation[i]]
        this.dec.decode(
          new EncodedVideoChunk({
            type: s.is_sync ? 'key' : 'delta',
            timestamp: p.timestampUs,
            duration: Math.round((s.duration / this.timescale) * 1e6),
            data: await this.sampleData(i)
          })
        )
        continue
      }
      if (!this.flushed) {
        this.flushed = true
        await this.dec.flush()
        continue
      }
      // Frame never produced (corrupt stream): fall back to the closest earlier one.
      const earlier = [...this.out.keys()].filter((i) => i <= k).sort((a, b) => b - a)[0]
      if (earlier !== undefined) return this.out.get(earlier)!.clone()
      throw new Error(`frame ${k} unavailable`)
    }
  }

  close(): void {
    for (const f of this.out.values()) f.close()
    this.out.clear()
    try {
      this.dec.close()
    } catch {
      // already closed
    }
  }
}
