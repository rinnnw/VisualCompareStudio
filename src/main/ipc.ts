import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { isMediaFile } from '../shared/media-ext'
import { ExportManager } from './export'
import type { MediaService } from './media-service'
import type { ExportStartOptions, PrepareOptions } from '../shared/media-types'
import { registerProjectIpc } from './projects'
import { lpipsModelPath, type LpipsService } from './lpips-service'
import { t as tr } from '../shared/i18n'
import { setLang } from '../shared/i18n'

export function registerIpc(media: MediaService, exporter: ExportManager, lpips: LpipsService): void {
  const win = (e: Electron.IpcMainInvokeEvent): BrowserWindow | undefined =>
    BrowserWindow.fromWebContents(e.sender) ?? undefined

  registerProjectIpc()
  ipcMain.on('app:set-language', (_e, lang: unknown) => {
    if (lang === 'zh' || lang === 'en') setLang(lang)
  })

  // Figure → PDF: Chromium prints the figure's SVG (vector text with embedded fonts, any script).
  ipcMain.handle('figure:pdf', async (_e, svg: string, width: number, height: number) => {
    const dir = await mkdtemp(join(tmpdir(), 'vcs-figure-'))
    const html = join(dir, 'figure.html')
    const w = Math.max(1, Number(width))
    const h = Math.max(1, Number(height))
    await writeFile(
      html,
      `<!doctype html><meta charset="utf-8"><style>@page{size:${w}px ${h}px;margin:0}html,body{margin:0;padding:0}svg{display:block}</style>${String(svg)}`,
      'utf8'
    )
    const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } })
    try {
      await win.loadFile(html)
      // 96 px per inch, as CSS
      const pdf = await win.webContents.printToPDF({
        pageSize: { width: w / 96, height: h / 96 },
        margins: { top: 0, bottom: 0, left: 0, right: 0 },
        printBackground: true,
        preferCSSPageSize: true
      })
      return pdf.buffer.slice(pdf.byteOffset, pdf.byteOffset + pdf.byteLength)
    } finally {
      win.destroy()
      void rm(dir, { recursive: true, force: true })
    }
  })

  // LPIPS network and the onnxruntime WebAssembly binary (the renderer's fallback). Packaged: <resources>/models (see
  // electron-builder.yml extraResources); development: straight from the repository.
  let iqaAssets: Promise<{ model: ArrayBuffer; wasm: ArrayBuffer }> | null = null
  ipcMain.handle('iqa:assets', () => {
    iqaAssets ??= (async () => {
      const wasm = app.isPackaged
        ? join(process.resourcesPath, 'models', 'ort-wasm-simd-threaded.wasm')
        : join(app.getAppPath(), 'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm')
      const [m, w] = await Promise.all([readFile(lpipsModelPath()), readFile(wasm)])
      const ab = (b: Buffer): ArrayBuffer => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer
      return { model: ab(m), wasm: ab(w) }
    })()
    iqaAssets.catch(() => (iqaAssets = null))
    return iqaAssets
  })
  // LPIPS on the native runtime (the WebAssembly copy above is the fallback)
  ipcMain.handle('lpips:distance', (_e, a: ArrayBuffer, b: ArrayBuffer, w: number, h: number) => lpips.distance(a, b, Number(w), Number(h)))
  ipcMain.handle('media:prepare', (_e, path: string, opts?: PrepareOptions) => media.prepare(String(path), opts ?? {}))
  ipcMain.handle('media:proxy', (_e, path: string) => media.createProxy(String(path)))
  ipcMain.handle('media:save-temp', (_e, data: ArrayBuffer, name: string) => media.saveTemp(data, String(name)))
  ipcMain.handle('media:read-head', (_e, path: string, maxBytes: number) => media.readHead(String(path), Number(maxBytes)))
  ipcMain.handle('media:download', (_e, url: string) => media.download(String(url)))

  ipcMain.handle(
    'file:save',
    async (e, data: ArrayBuffer, suggestedName: string, filters: { name: string; extensions: string[] }[]) => {
      const w = win(e)
      const opts = { defaultPath: suggestedName, filters }
      const res = w ? await dialog.showSaveDialog(w, opts) : await dialog.showSaveDialog(opts)
      if (res.canceled || !res.filePath) return null
      await writeFile(res.filePath, Buffer.from(data))
      return res.filePath
    }
  )

  ipcMain.handle('export:start', async (e, opts: ExportStartOptions) => {
    const w = win(e)
    const dlg = { defaultPath: opts.suggestedName, filters: [{ name: tr('files.mp4Video'), extensions: ['mp4'] }] }
    const res = w ? await dialog.showSaveDialog(w, dlg) : await dialog.showSaveDialog(dlg)
    if (res.canceled || !res.filePath) return null
    return { exportId: exporter.start(opts, res.filePath), path: res.filePath }
  })
  ipcMain.handle('export:frame', (_e, id: string, rgba: ArrayBuffer) => exporter.frame(id, rgba))
  ipcMain.handle('export:finish', (_e, id: string) => exporter.finish(id))
  ipcMain.handle('export:cancel', (_e, id: string) => exporter.cancel(id))

  ipcMain.handle('dataset:pick', async (e) => {
    const w = win(e)
    const opts = { properties: ['openDirectory' as const, 'multiSelections' as const], title: tr('files.pickFolders') }
    const res = w ? await dialog.showOpenDialog(w, opts) : await dialog.showOpenDialog(opts)
    return res.canceled ? [] : res.filePaths
  })

  ipcMain.handle('dataset:scan', async (_e, folders: string[]) =>
    Promise.all(
      folders.map(async (folder) => {
        const entries = await readdir(String(folder), { withFileTypes: true }).catch(() => null)
        if (!entries) return { folder: String(folder), name: basename(String(folder)), files: [], subfolders: [], missing: true }
        const subfolders = entries.filter((d) => d.isDirectory() && !d.name.startsWith('.')).map((d) => join(String(folder), d.name))
        const files = await Promise.all(
          entries
            .filter((d) => d.isFile() && !d.name.startsWith('.') && isMediaFile(d.name))
            .map(async (d) => {
              const path = join(String(folder), d.name)
              return { name: d.name, path, size: (await stat(path)).size }
            })
        )
        return { folder: String(folder), name: basename(String(folder)), files, subfolders }
      })
    )
  )

  ipcMain.handle('fs:kinds', async (_e, paths: string[]) =>
    Promise.all(
      paths.map(async (p) => {
        try {
          return { path: String(p), directory: (await stat(String(p))).isDirectory() }
        } catch {
          return { path: String(p), directory: false }
        }
      })
    )
  )

  ipcMain.on('shell:show-item', (_e, path: string) => shell.showItemInFolder(String(path)))
}
