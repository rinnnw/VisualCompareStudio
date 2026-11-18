import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { rm } from 'node:fs/promises'
import { ffmpegPath } from './ffmpeg'
import type { ExportStartOptions } from '../shared/media-types'
import { t as tr } from '../shared/i18n'

interface Session {
  proc: ChildProcessWithoutNullStreams
  path: string
  frameBytes: number
  done: Promise<void>
}

/** Arguments for encoding raw top-down RGBA frames to H.264 MP4. */
export function exportArgs(opts: ExportStartOptions, out: string): string[] {
  const args = [
    '-hide_banner', '-nostats', '-y',
    '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${opts.width}x${opts.height}`, '-r', String(opts.fps), '-i', 'pipe:0'
  ]
  if (opts.audio) {
    args.push('-itsoffset', String(opts.audio.offset), '-i', opts.audio.path)
  }
  args.push(
    '-map', '0:v:0',
    ...(opts.audio ? ['-map', '1:a:0?', '-c:a', 'aac', '-b:a', '192k', '-shortest'] : []),
    // Convert RGB → YUV with the BT.709 matrix and tag it so players agree.
    '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '14', '-profile:v', 'high',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
    '-movflags', '+faststart',
    out
  )
  return args
}

export class ExportManager {
  private sessions = new Map<string, Session>()

  start(opts: ExportStartOptions, out: string): string {
    const id = randomUUID()
    const proc = spawn(ffmpegPath(), exportArgs(opts, out), { windowsHide: true })
    let tail = ''
    proc.stderr.setEncoding('utf8')
    proc.stderr.on('data', (d: string) => (tail = (tail + d).slice(-2000)))
    const done = new Promise<void>((resolve, reject) => {
      proc.on('error', reject)
      proc.on('close', (code) => (code === 0 ? resolve() : reject(new Error(tail.trim().split('\n').slice(-3).join('\n')))))
    })
    done.catch(() => undefined)
    this.sessions.set(id, { proc, path: out, frameBytes: opts.width * opts.height * 4, done })
    return id
  }

  async frame(id: string, rgba: ArrayBuffer): Promise<void> {
    const s = this.sessions.get(id)
    if (!s) throw new Error(tr('main.exportEnded'))
    if (rgba.byteLength !== s.frameBytes) throw new Error(tr('main.frameSize', { got: rgba.byteLength, want: s.frameBytes }))
    const ok = s.proc.stdin.write(Buffer.from(rgba))
    if (!ok) await new Promise<void>((r) => s.proc.stdin.once('drain', () => r()))
  }

  async finish(id: string): Promise<{ path: string }> {
    const s = this.sessions.get(id)
    if (!s) throw new Error(tr('main.exportEnded'))
    s.proc.stdin.end()
    try {
      await s.done
    } finally {
      this.sessions.delete(id)
    }
    return { path: s.path }
  }

  async cancel(id: string): Promise<void> {
    const s = this.sessions.get(id)
    if (!s) return
    this.sessions.delete(id)
    s.proc.kill('SIGKILL')
    await s.done.catch(() => undefined)
    await rm(s.path, { force: true })
  }

  cancelAll(): void {
    for (const id of [...this.sessions.keys()]) void this.cancel(id)
  }
}
