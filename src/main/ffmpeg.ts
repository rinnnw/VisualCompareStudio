import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { parseProbe, parseProgressTime } from './probe'
import type { ProbeInfo } from '../shared/media-types'
import { t as tr } from '../shared/i18n'

const require_ = createRequire(__filename)

/** Absolute path of the bundled ffmpeg binary (unpacked from the asar archive when packaged). */
export function ffmpegPath(): string {
  if (process.env['VCS_FFMPEG']) return process.env['VCS_FFMPEG']
  const p = require_('ffmpeg-static') as string | null
  if (!p) throw new Error(tr('main.noFfmpeg'))
  return p.replace(`app.asar${require_('node:path').sep}`, `app.asar.unpacked${require_('node:path').sep}`)
}

export async function probe(path: string): Promise<ProbeInfo> {
  const stderr = await new Promise<string>((resolve, reject) => {
    const proc = spawn(ffmpegPath(), ['-hide_banner', '-i', path], { windowsHide: true })
    let err = ''
    proc.stderr.setEncoding('utf8')
    proc.stderr.on('data', (d: string) => (err += d))
    proc.on('error', reject)
    // `ffmpeg -i` without an output always exits with code 1; the info is on stderr.
    proc.on('close', () => resolve(err))
  })
  if (!/Input #0/.test(stderr)) {
    const reason = stderr.split('\n').filter(Boolean).pop() ?? tr('main.unknownError')
    throw new Error(tr('main.cannotRead', { reason }))
  }
  return parseProbe(stderr)
}

export interface RunOptions {
  /** Media duration in seconds, used to turn ffmpeg's progress into a fraction. */
  duration: number
  onProgress?: (fraction: number) => void
  signal?: AbortSignal
}

/** Runs ffmpeg with `-progress pipe:1` already in `args`. Rejects with the last stderr lines on failure. */
export function runFfmpeg(args: string[], opts: RunOptions): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath(), args, { windowsHide: true })
    let tail = ''
    proc.stdout.setEncoding('utf8')
    proc.stdout.on('data', (d: string) => {
      const t = parseProgressTime(d)
      if (t !== null && opts.duration > 0) opts.onProgress?.(Math.min(1, t / opts.duration))
    })
    proc.stderr.setEncoding('utf8')
    proc.stderr.on('data', (d: string) => (tail = (tail + d).slice(-2000)))
    const onAbort = (): void => {
      proc.kill('SIGKILL')
    }
    opts.signal?.addEventListener('abort', onAbort, { once: true })
    proc.on('error', reject)
    proc.on('close', (code) => {
      opts.signal?.removeEventListener('abort', onAbort)
      if (opts.signal?.aborted) reject(new Error(tr('main.cancelled')))
      else if (code === 0) resolve()
      else reject(new Error(tail.trim().split('\n').slice(-3).join('\n') || tr('main.ffmpegExit', { code: String(code) })))
    })
  })
}
