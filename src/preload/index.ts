import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { JobProgress, VcsApi } from '../shared/media-types'

const api: VcsApi = {
  platform: process.platform,
  isElectron: true,
  getPathForFile: (file) => webUtils.getPathForFile(file),
  prepareMedia: (path, opts) => ipcRenderer.invoke('media:prepare', path, opts),
  createProxy: (path) => ipcRenderer.invoke('media:proxy', path),
  saveTemp: (data, name) => ipcRenderer.invoke('media:save-temp', data, name),
  downloadUrl: (url) => ipcRenderer.invoke('media:download', url),
  readHead: (path, maxBytes) => ipcRenderer.invoke('media:read-head', path, maxBytes),
  pickFolders: () => ipcRenderer.invoke('dataset:pick'),
  scanFolders: (folders) => ipcRenderer.invoke('dataset:scan', folders),
  pathKinds: (paths) => ipcRenderer.invoke('fs:kinds', paths),
  onJobProgress: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, p: JobProgress): void => cb(p)
    ipcRenderer.on('job:progress', listener)
    return () => ipcRenderer.removeListener('job:progress', listener)
  },
  saveProject: (project, path, name) => ipcRenderer.invoke('project:save', project, path, name),
  openProject: () => ipcRenderer.invoke('project:open'),
  readProject: (path) => ipcRenderer.invoke('project:read', path),
  relinkPaths: (missing, folder) => ipcRenderer.invoke('project:relink', missing, folder),
  recentProjects: () => ipcRenderer.invoke('project:recent'),
  forgetRecent: (path) => ipcRenderer.invoke('project:forget', path),
  saveSession: (project) => ipcRenderer.invoke('session:save', project),
  clearSession: () => ipcRenderer.invoke('session:clear'),
  loadSession: () => ipcRenderer.invoke('session:load'),
  takePendingOpen: () => ipcRenderer.invoke('project:take-pending'),
  onOpenRequest: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, path: string): void => cb(path)
    ipcRenderer.on('project:open-request', listener)
    return () => ipcRenderer.removeListener('project:open-request', listener)
  },
  saveFile: (data, name, filters) => ipcRenderer.invoke('file:save', data, name, filters),
  exportStart: (opts) => ipcRenderer.invoke('export:start', opts),
  exportFrame: (id, rgba) => ipcRenderer.invoke('export:frame', id, rgba),
  exportFinish: (id) => ipcRenderer.invoke('export:finish', id),
  exportCancel: (id) => ipcRenderer.invoke('export:cancel', id),
  showItemInFolder: (path) => ipcRenderer.send('shell:show-item', path),
  iqaAssets: () => ipcRenderer.invoke('iqa:assets'),
  lpips: (a, b, w, h) => ipcRenderer.invoke('lpips:distance', a, b, w, h),
  figurePdf: (svg, width, height) => ipcRenderer.invoke('figure:pdf', svg, width, height),
  setLanguage: (lang) => ipcRenderer.send('app:set-language', lang)
}

contextBridge.exposeInMainWorld('vcs', api)
