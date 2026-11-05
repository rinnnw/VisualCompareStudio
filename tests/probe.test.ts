import { describe, expect, it } from 'vitest'
import { choosePlan, ffmpegArgs, parseProbe, parseProgressTime } from '../src/main/probe'

const WEBM = `Input #0, matroska,webm, from 'A_1080p.webm':
  Metadata:
    ENCODER         : Lavf60.16.100
  Duration: 00:00:05.01, start: -0.007000, bitrate: 2707 kb/s
  Stream #0:0: Video: vp9 (Profile 0), yuv420p(tv, progressive), 1920x1080, SAR 1:1 DAR 16:9, 30 fps, 30 tbr, 1k tbn
      Metadata:
        DURATION        : 00:00:05.000000000
  Stream #0:1: Audio: opus, 48000 Hz, mono, fltp`

const MP4_709 = `Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'I_h264_709.mp4':
  Duration: 00:00:05.00, start: 0.000000, bitrate: 4041 kb/s
  Stream #0:0[0x1](und): Video: h264 (High) (avc1 / 0x31637661), yuv420p(tv, bt709, progressive), 1920x1080 [SAR 1:1 DAR 16:9], 4037 kb/s, 29.97 fps, 29.97 tbr, 30k tbn (default)`

const PRORES = `Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'J_prores.mov':
  Duration: 00:01:02.50, start: 0.000000, bitrate: 12227 kb/s
  Stream #0:0[0x1]: Video: prores (Standard) (apcn / 0x6E637061), yuv422p10le(tv, bt709/bt709/bt709, progressive), 640x360, 12220 kb/s, SAR 1:1 DAR 16:9, 25 fps, 25 tbr, 12800 tbn (default)
  Stream #0:1[0x2]: Audio: pcm_s16le (sowt / 0x74776F73), 48000 Hz, stereo, s16, 1536 kb/s (default)`

const PNG = `Input #0, png_pipe, from 'E_still.png':
  Duration: N/A, bitrate: N/A
  Stream #0:0: Video: png, rgb24(pc, gbr/unknown/unknown), 1920x1080 [SAR 1:1 DAR 16:9], 25 fps, 25 tbr, 25 tbn`

const PHONE = `Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'IMG_0001.MOV':
  Duration: 00:00:03.20, start: 0.000000, bitrate: 9000 kb/s
  Stream #0:0[0x1](und): Video: hevc (Main) (hvc1 / 0x31637668), yuv420p(tv, bt709), 1920x1080, 8000 kb/s, 30 fps, 30 tbr, 600 tbn (default)
      Side data:
        displaymatrix: rotation of -90.00 degrees
  Stream #0:1[0x2](und): Audio: aac (LC) (mp4a / 0x6134706D), 44100 Hz, stereo, fltp, 96 kb/s (default)`

describe('parseProbe', () => {
  it('reads a WebM with VP9 and Opus', () => {
    const p = parseProbe(WEBM)
    expect(p).toMatchObject({
      container: 'matroska,webm',
      duration: 5.01,
      videoCodec: 'vp9',
      audioCodec: 'opus',
      pixFmt: 'yuv420p',
      width: 1920,
      height: 1080,
      fps: 30,
      bitDepth: 8,
      colorRange: 'tv',
      colorSpace: null,
      isImage: false,
      hasAudio: true
    })
  })

  it('reads colour tags and NTSC rates from an MP4', () => {
    const p = parseProbe(MP4_709)
    expect(p.colorSpace).toBe('bt709')
    expect(p.fps).toBe(29.97)
    expect(p.hasAudio).toBe(false)
  })

  it('reads 10-bit ProRes with a slash-separated colour description', () => {
    const p = parseProbe(PRORES)
    expect(p).toMatchObject({ videoCodec: 'prores', bitDepth: 10, colorSpace: 'bt709', width: 640, height: 360, duration: 62.5, audioCodec: 'pcm_s16le' })
  })

  it('recognises still images', () => {
    const p = parseProbe(PNG)
    expect(p.isImage).toBe(true)
    expect(p.colorSpace).toBeNull()
    expect(p.colorRange).toBe('pc')
  })

  it('reads display rotation', () => {
    expect(parseProbe(PHONE).rotation).toBe(-90)
  })
})

describe('choosePlan', () => {
  it('uses MP4/MOV with web codecs directly', () => {
    expect(choosePlan(parseProbe(MP4_709))).toBe('direct')
  })
  it('remuxes WebM so the frame-exact decoder can read it', () => {
    expect(choosePlan(parseProbe(WEBM))).toBe('remux')
  })
  it('transcodes codecs browsers cannot decode', () => {
    expect(choosePlan(parseProbe(PRORES))).toBe('transcode')
  })
  it('transcodes rotated footage', () => {
    expect(choosePlan(parseProbe(PHONE))).toBe('transcode')
  })
  it('honours forceTranscode', () => {
    expect(choosePlan(parseProbe(MP4_709), true)).toBe('transcode')
  })
})

describe('ffmpegArgs', () => {
  it('copies the video stream when remuxing', () => {
    const args = ffmpegArgs('remux', 'in.webm', 'out.mp4', parseProbe(WEBM))
    expect(args.join(' ')).toContain('-c:v copy')
    expect(args.join(' ')).toContain('-c:a aac')
  })
  it('keeps colour tags when transcoding', () => {
    const args = ffmpegArgs('transcode', 'in.mov', 'out.mp4', parseProbe(PRORES)).join(' ')
    expect(args).toContain('-c:v libx264')
    expect(args).toContain('-colorspace bt709')
    expect(args).toContain('-pix_fmt yuv420p')
  })
})

describe('parseProgressTime', () => {
  it('takes the last out_time in a chunk', () => {
    expect(parseProgressTime('frame=10\nout_time_us=1000000\nprogress=continue\nout_time_us=2500000\n')).toBe(2.5)
    expect(parseProgressTime('progress=end')).toBeNull()
  })
})
