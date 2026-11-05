import { contextBridge } from 'electron'

// Minimal, read-only surface for the renderer. File access in P1 goes through
// standard File / Blob URLs, so no filesystem APIs are exposed.
const api = {
  platform: process.platform,
  isElectron: true
}

contextBridge.exposeInMainWorld('vcs', api)

export type VcsApi = typeof api
