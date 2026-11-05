import type { PreparePlan, ProbeInfo } from '../shared/media-types'

const IMAGE_CODECS = new Set(['png', 'mjpeg', 'jpeg', 'webp', 'bmp', 'gif', 'tiff', 'jpegls', 'jpeg2000', 'av1_image'])
const IMAGE_DEMUXERS = /(_pipe|image2|gif)/

/** Parses the stderr of `ffmpeg -hide_banner -i <file>`. Pure, so it can be unit-tested. */
export function parseProbe(stderr: string): ProbeInfo {
  const container = /Input #0, (.+?), from /.exec(stderr)?.[1] ?? ''
  const dur = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(stderr)
  const duration = dur ? Number(dur[1]) * 3600 + Number(dur[2]) * 60 + Number(dur[3]) : 0

  const videoLine = /Stream #\d+:\d+[^\n]*?: Video: ([^\n]+)/.exec(stderr)?.[1] ?? null
  const audioLine = /Stream #\d+:\d+[^\n]*?: Audio: ([^\n]+)/.exec(stderr)?.[1] ?? null

  const info: ProbeInfo = {
    container,
    duration,
    hasVideo: videoLine !== null,
    hasAudio: audioLine !== null,
    videoCodec: null,
    audioCodec: audioLine ? (/^(\w+)/.exec(audioLine)?.[1] ?? null) : null,
    pixFmt: null,
    width: 0,
    height: 0,
    fps: null,
    bitDepth: 8,
    colorRange: null,
    colorSpace: null,
    rotation: 0,
    isImage: false
  }

  if (videoLine) {
    info.videoCodec = /^(\w+)/.exec(videoLine)?.[1] ?? null
    // Split on commas that are not inside parentheses.
    const parts: string[] = []
    let depth = 0
    let cur = ''
    for (const ch of videoLine) {
      if (ch === '(') depth++
      if (ch === ')') depth--
      if (ch === ',' && depth === 0) {
        parts.push(cur.trim())
        cur = ''
      } else cur += ch
    }
    parts.push(cur.trim())

    const pix = parts[1] ? /^(\w+)(?:\((.*)\))?/.exec(parts[1]) : null
    if (pix) {
      info.pixFmt = pix[1]
      const bits = /p(\d{2})(?:le|be)$/.exec(pix[1])
      if (bits) info.bitDepth = Number(bits[1])
      for (const tok of (pix[2] ?? '').split(/[,\s]+/).filter(Boolean)) {
        if (tok === 'tv' || tok === 'pc') info.colorRange = tok
        else if (!info.colorSpace) {
          const space = tok.split('/')[0]
          if (/^(bt\d|smpte|fcc|ycgco|bt2020)/.test(space)) info.colorSpace = space
        }
      }
    }
    const size = /(?:^|\s)(\d{2,5})x(\d{2,5})(?:\s|$|\[)/.exec(parts.slice(2).join(' '))
    if (size) {
      info.width = Number(size[1])
      info.height = Number(size[2])
    }
    const fps = /([\d.]+)(k?) fps/.exec(videoLine) ?? /([\d.]+)(k?) tbr/.exec(videoLine)
    if (fps) info.fps = Number(fps[1]) * (fps[2] ? 1000 : 1)
  }

  const rot = /rotation of (-?[\d.]+) degrees/.exec(stderr)
  if (rot) info.rotation = Math.round(Number(rot[1]))

  info.isImage =
    info.hasVideo &&
    !info.hasAudio &&
    (IMAGE_DEMUXERS.test(container) || IMAGE_CODECS.has(info.videoCodec ?? '')) &&
    duration <= 0.05
  return info
}

const ISO_BMFF = /mov|mp4/
/** Codecs Chromium's media stack and WebCodecs decode (HEVC only with hardware support, checked later). */
const WEB_CODECS = new Set(['h264', 'hevc', 'vp9', 'av1'])

/** Decides how to make a probed video playable and frame-exact in the renderer. */
export function choosePlan(p: ProbeInfo, forceTranscode = false): PreparePlan {
  if (forceTranscode) return 'transcode'
  const codecOk = p.videoCodec !== null && WEB_CODECS.has(p.videoCodec) && p.bitDepth <= 10
  if (!codecOk) return 'transcode'
  // Rotated footage: the frame-exact decoder sees unrotated samples, so bake the rotation in.
  if (p.rotation % 360 !== 0) return 'transcode'
  return ISO_BMFF.test(p.container) ? 'direct' : 'remux'
}

/** ffmpeg arguments that turn `input` into `output` according to `plan`. */
export function ffmpegArgs(plan: Exclude<PreparePlan, 'direct'>, input: string, output: string, p: ProbeInfo): string[] {
  const common = ['-hide_banner', '-nostats', '-progress', 'pipe:1', '-y', '-i', input, '-map', '0:v:0', '-map', '0:a:0?']
  const audio = p.hasAudio ? ['-c:a', 'aac', '-b:a', '192k'] : []
  if (plan === 'remux') {
    return [...common, '-c:v', 'copy', ...audio, '-movflags', '+faststart', output]
  }
  // Near-lossless intermediate that every Chromium build can decode (High profile, 8-bit 4:2:0).
  // Keep the source colour tags so the renderer converts colours the same way.
  const colorTags: string[] = []
  if (p.colorSpace) colorTags.push('-colorspace', p.colorSpace)
  if (p.colorRange) colorTags.push('-color_range', p.colorRange)
  return [
    ...common,
    '-c:v', 'libx264', '-preset', 'faster', '-crf', '4', '-pix_fmt', 'yuv420p', '-profile:v', 'high',
    ...colorTags,
    ...audio,
    '-movflags', '+faststart',
    output
  ]
}

/** Arguments for a small, fast-decoding proxy used when many videos play at once. */
export function proxyArgs(input: string, output: string, p: ProbeInfo, maxHeight = 540): string[] {
  const colorTags: string[] = []
  if (p.colorSpace) colorTags.push('-colorspace', p.colorSpace)
  return [
    '-hide_banner', '-nostats', '-progress', 'pipe:1', '-y', '-i', input,
    '-map', '0:v:0', '-map', '0:a:0?',
    '-vf', `scale=-2:'min(${maxHeight},ih)':flags=bicubic`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-g', '15',
    ...colorTags,
    ...(p.hasAudio ? ['-c:a', 'aac', '-b:a', '128k'] : []),
    '-movflags', '+faststart',
    output
  ]
}

/** Parses an `-progress pipe:1` chunk into seconds encoded so far, or null. */
export function parseProgressTime(chunk: string): number | null {
  const m = /out_time_(?:us|ms)=(\d+)/g
  let last: number | null = null
  for (let r = m.exec(chunk); r; r = m.exec(chunk)) last = Number(r[1]) / 1e6
  return last
}
