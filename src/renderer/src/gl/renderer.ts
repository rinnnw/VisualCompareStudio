import { FRAG_DIFF, FRAG_SINGLE, FRAG_SLIDER, VERT } from './shaders'
import type { Cell, DiffSettings, DisplaySettings, Rect } from '../core/types'
import { IDENTITY, type Affine } from '../core/alignmath'
import { t as tr } from '../../../shared/i18n'

/** Anything that can be uploaded as a frame: a playing / paused element or a decoded VideoFrame. */
export type TexSource = HTMLVideoElement | HTMLImageElement | VideoFrame

export function sourceSize(el: TexSource): { w: number; h: number } {
  if (el instanceof HTMLVideoElement) return { w: el.videoWidth, h: el.videoHeight }
  if (el instanceof HTMLImageElement) return { w: el.naturalWidth, h: el.naturalHeight }
  return { w: el.displayWidth, h: el.displayHeight }
}

interface TextureEntry {
  tex: WebGLTexture
  w: number
  h: number
  el: TexSource
}

interface Program {
  prog: WebGLProgram
  loc: Record<string, WebGLUniformLocation | null>
}

export interface DrawCell extends Cell {
  /** On-screen rect of the media (CSS px), already including zoom / pan. */
  media: Rect
  /** Per texture: reference → texture image transform (alignment), or null for identity. */
  uv?: (Affine | null)[]
  /** Per texture: content rectangle (normalised), or null for the whole image. */
  clip?: ([number, number, number, number] | null)[]
}

const FULL = [0, 0, 1, 1]

/** Column-major mat3 for a 2×3 affine. */
function mat3(m: Affine | null | undefined): Float32Array {
  const a = m ?? IDENTITY
  return new Float32Array([a[0], a[3], 0, a[1], a[4], 0, a[2], a[5], 1])
}

export interface FrameParams {
  cells: DrawCell[]
  sliderPos: number
  diff: DiffSettings
  display: DisplaySettings
}

const CHANNELS: DisplaySettings['channel'][] = ['rgb', 'r', 'g', 'b', 'a', 'luma']
const BACKGROUNDS: DisplaySettings['background'][] = ['checker', 'black', 'white']

const GAP_COLOR: [number, number, number] = [0.09, 0.09, 0.1]

/**
 * Single WebGL2 context for all cells. Using one canvas (instead of one per cell) avoids
 * the browser's cap on live WebGL contexts (~16) and lets N cells share textures.
 */
export class GLRenderer {
  private gl: WebGL2RenderingContext
  private vao: WebGLVertexArrayObject
  private programs: { single: Program; slider: Program; diff: Program }
  private textures = new Map<string, TextureEntry>()
  private dirty = new Set<string>()

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: true })
    if (!gl) throw new Error(tr('viewer.noWebgl'))
    this.gl = gl
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)

    const uniforms = ['u_rect', 'u_canvas', 'u_tex0', 'u_tex1', 'u_split', 'u_metric', 'u_amp', 'u_threshold', 'u_opacity', 'u_channel', 'u_bg', 'u_checker', 'u_uvm0', 'u_uvm1', 'u_clip0', 'u_clip1']
    this.programs = {
      single: this.makeProgram(VERT, FRAG_SINGLE, uniforms),
      slider: this.makeProgram(VERT, FRAG_SLIDER, uniforms),
      diff: this.makeProgram(VERT, FRAG_DIFF, uniforms)
    }

    const vao = gl.createVertexArray()!
    gl.bindVertexArray(vao)
    const buf = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    this.vao = vao
  }

  private makeProgram(vs: string, fs: string, uniforms: string[]): Program {
    const gl = this.gl
    const compile = (type: number, src: string): WebGLShader => {
      const sh = gl.createShader(type)!
      gl.shaderSource(sh, src)
      gl.compileShader(sh)
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) ?? 'shader error')
      return sh
    }
    const prog = gl.createProgram()!
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, vs))
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fs))
    gl.bindAttribLocation(prog, 0, 'a_pos')
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? 'link error')
    const loc: Program['loc'] = {}
    for (const u of uniforms) loc[u] = gl.getUniformLocation(prog, u)
    return { prog, loc }
  }

  /** Marks a track's texture as stale (new video frame, seek, …). */
  markDirty(id: string): void {
    this.dirty.add(id)
  }

  /** Drops textures for tracks that no longer exist. */
  prune(liveIds: Set<string>): void {
    for (const [id, t] of this.textures) {
      if (!liveIds.has(id)) {
        this.gl.deleteTexture(t.tex)
        this.textures.delete(id)
      }
    }
  }

  private texture(id: string, el: TexSource): TextureEntry | null {
    const gl = this.gl
    let entry = this.textures.get(id)
    if (entry && entry.el !== el) {
      // Source switched (e.g. paused exact frame ↔ playing element): keep the texture, re-upload.
      entry.el = el
      this.dirty.add(id)
    }
    if (el instanceof HTMLVideoElement && el.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return entry ?? null
    const { w, h } = sourceSize(el)
    if (!entry) {
      const tex = gl.createTexture()!
      gl.bindTexture(gl.TEXTURE_2D, tex)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      entry = { tex, w: 0, h: 0, el }
      this.textures.set(id, entry)
      this.dirty.add(id)
    }
    if (this.dirty.has(id) || entry.w !== w || entry.h !== h) {
      gl.bindTexture(gl.TEXTURE_2D, entry.tex)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, el)
      entry.w = w
      entry.h = h
      this.dirty.delete(id)
    }
    return entry
  }

  private bindTexture(unit: number, entry: TextureEntry, mediaDeviceWidth: number): void {
    const gl = this.gl
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, entry.tex)
    // Pixel-peeping: once a source pixel covers ≥2 device pixels show hard pixel edges.
    const filter = mediaDeviceWidth / entry.w >= 2 ? gl.NEAREST : gl.LINEAR
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter)
  }

  resize(cssW: number, cssH: number, dpr: number): void {
    const w = Math.max(1, Math.round(cssW * dpr))
    const h = Math.max(1, Math.round(cssH * dpr))
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w
      this.canvas.height = h
    }
  }

  render(frame: FrameParams, media: Map<string, TexSource>, dpr: number): void {
    const gl = this.gl
    const W = this.canvas.width
    const H = this.canvas.height
    gl.viewport(0, 0, W, H)
    gl.disable(gl.SCISSOR_TEST)
    gl.clearColor(...GAP_COLOR, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.enable(gl.SCISSOR_TEST)
    gl.bindVertexArray(this.vao)

    for (const cell of frame.cells) {
      const r = cell.rect
      const sx = Math.round(r.x * dpr)
      const sy = Math.round(r.y * dpr)
      const sw = Math.round((r.x + r.w) * dpr) - sx
      const sh = Math.round((r.y + r.h) * dpr) - sy
      gl.scissor(sx, H - sy - sh, sw, sh)
      gl.clearColor(0, 0, 0, 1)
      gl.clear(gl.COLOR_BUFFER_BIT)

      const entries = cell.trackIds.map((id) => {
        const el = media.get(id)
        return el ? this.texture(id, el) : null
      })
      if (entries.some((e) => !e)) continue

      const program =
        cell.kind === 'slider' ? this.programs.slider : cell.kind === 'diff' ? this.programs.diff : this.programs.single
      const { loc } = program
      gl.useProgram(program.prog)
      const m = cell.media
      gl.uniform4f(loc.u_rect, m.x * dpr, m.y * dpr, m.w * dpr, m.h * dpr)
      gl.uniform2f(loc.u_canvas, W, H)
      gl.uniform1i(loc.u_channel, CHANNELS.indexOf(frame.display.channel))
      gl.uniform1i(loc.u_bg, BACKGROUNDS.indexOf(frame.display.background))
      gl.uniform1f(loc.u_checker, 8 * dpr)
      gl.uniformMatrix3fv(loc.u_uvm0, false, mat3(cell.uv?.[0]))
      gl.uniformMatrix3fv(loc.u_uvm1, false, mat3(cell.uv?.[1]))
      gl.uniform4fv(loc.u_clip0, cell.clip?.[0] ?? FULL)
      gl.uniform4fv(loc.u_clip1, cell.clip?.[1] ?? FULL)
      entries.forEach((e, i) => {
        this.bindTexture(i, e!, m.w * dpr)
        gl.uniform1i(i === 0 ? loc.u_tex0 : loc.u_tex1, i)
      })
      if (cell.kind === 'slider') {
        gl.uniform1f(loc.u_split, (r.x + r.w * frame.sliderPos) * dpr)
      } else if (cell.kind === 'diff') {
        gl.uniform1i(loc.u_metric, frame.diff.metric === 'perceptual' ? 0 : 1)
        gl.uniform1f(loc.u_amp, frame.diff.amp)
        gl.uniform1f(loc.u_threshold, frame.diff.threshold)
        gl.uniform1f(loc.u_opacity, frame.diff.opacity)
      }
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }
  }

  dispose(): void {
    for (const t of this.textures.values()) this.gl.deleteTexture(t.tex)
    this.textures.clear()
  }
}
