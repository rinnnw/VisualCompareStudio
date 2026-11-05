import { BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { isMediaFile } from '../shared/media-ext'
import { ExportManager } from './export'
import type { MediaService } from './media-service'
import type { ExportStartOptions, PrepareOptions, ProjectFile } from '../shared/media-types'

const PROJECT_FILTERS = [{ name: 'VisualCompare 项目', extensions: ['vcsproj'] }]

export function registerIpc(media: MediaService, exporter: ExportManager): void {
  const win = (e: Electron.IpcMainInvokeEvent): BrowserWindow | undefined =>
    BrowserWindow.fromWebContents(e.sender) ?? undefined

  ipcMain.handle('media:prepare', (_e, path: string, opts?: PrepareOptions) => media.prepare(String(path), opts ?? {}))
  ipcMain.handle('media:proxy', (_e, path: string) => media.createProxy(String(path)))
  ipcMain.handle('media:save-temp', (_e, data: ArrayBuffer, name: string) => media.saveTemp(data, String(name)))
  ipcMain.handle('media:read-head', (_e, path: string, maxBytes: number) => media.readHead(String(path), Number(maxBytes)))
  ipcMain.handle('media:download', (_e, url: string) => media.download(String(url)))

  ipcMain.handle('project:save', async (e, project: ProjectFile, suggestedName: string) => {
    const w = win(e)
    const opts = { defaultPath: suggestedName, filters: PROJECT_FILTERS }
    const res = w ? await dialog.showSaveDialog(w, opts) : await dialog.showSaveDialog(opts)
    if (res.canceled || !res.filePath) return null
    await writeFile(res.filePath, JSON.stringify(project, null, 2), 'utf8')
    return res.filePath
  })

  ipcMain.handle('project:open', async (e) => {
    const w = win(e)
    const opts = { filters: PROJECT_FILTERS, properties: ['openFile' as const] }
    const res = w ? await dialog.showOpenDialog(w, opts) : await dialog.showOpenDialog(opts)
    if (res.canceled || !res.filePaths[0]) return null
    const path = res.filePaths[0]
    const project = JSON.parse(await readFile(path, 'utf8')) as ProjectFile
    if (project.app !== 'VisualCompareStudio') throw new Error('不是 VisualCompare 项目文件')
    return { path, project }
  })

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
    const dlg = { defaultPath: opts.suggestedName, filters: [{ name: 'MP4 视频', extensions: ['mp4'] }] }
    const res = w ? await dialog.showSaveDialog(w, dlg) : await dialog.showSaveDialog(dlg)
    if (res.canceled || !res.filePath) return null
    return { exportId: exporter.start(opts, res.filePath), path: res.filePath }
  })
  ipcMain.handle('export:frame', (_e, id: string, rgba: ArrayBuffer) => exporter.frame(id, rgba))
  ipcMain.handle('export:finish', (_e, id: string) => exporter.finish(id))
  ipcMain.handle('export:cancel', (_e, id: string) => exporter.cancel(id))

  ipcMain.handle('dataset:pick', async (e) => {
    const w = win(e)
    const opts = { properties: ['openDirectory' as const, 'multiSelections' as const], title: '选择方法文件夹（每个方法一个文件夹，可多选）' }
    const res = w ? await dialog.showOpenDialog(w, opts) : await dialog.showOpenDialog(opts)
    return res.canceled ? [] : res.filePaths
  })

  ipcMain.handle('dataset:scan', async (_e, folders: string[]) =>
    Promise.all(
      folders.map(async (folder) => {
        const entries = await readdir(String(folder), { withFileTypes: true })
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
