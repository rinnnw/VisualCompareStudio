import { app, BrowserWindow, Menu, shell } from 'electron'
import { join } from 'node:path'
import { MediaService, registerMediaScheme } from './media-service'
import { ExportManager } from './export'
import { registerIpc } from './ipc'
import { LpipsService } from './lpips-service'
import { captureOpenRequests, handleSecondInstance } from './projects'
import { langForLocale, setLang } from '../shared/i18n'

// Without a usable GPU (VMs, Remote Desktop, blocklisted drivers) Chromium no longer falls back
// to software WebGL on its own, and the viewer needs WebGL2. The app only runs its own bundled
// code under a strict CSP, so enabling the SwiftShader fallback is safe here.
app.commandLine.appendSwitch('enable-unsafe-swiftshader')

registerMediaScheme()
const exporter = new ExportManager()
const lpips = new LpipsService()

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    show: false,
    backgroundColor: '#0e0e10',
    title: 'VisualCompare Studio',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  win.once('ready-to-show', () => win.show())

  // Never navigate the app window away; open external links in the browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e) => e.preventDefault())

  // VCS_DEBUG=1 exposes the store / media registry to devtools and automated tests.
  const debug = process.env['VCS_DEBUG'] === '1'
  if (!app.isPackaged && process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(process.env['ELECTRON_RENDERER_URL'] + (debug ? '?debug' : ''))
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'), debug ? { query: { debug: '1' } } : undefined)
  }
  return win
}

function buildMenu(): void {
  const isMac = process.platform === 'darwin'
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac ? [{ role: 'appMenu' as const }] : []),
    { role: 'fileMenu' },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' }
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  captureOpenRequests()
  app.on('second-instance', (_e, argv) => {
    handleSecondInstance(argv)
    const [win] = BrowserWindow.getAllWindows()
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })

  void app.whenReady().then(async () => {
    // until the window says otherwise (the user's saved choice), follow the system language
    setLang(langForLocale(app.getLocale()))
    const media = new MediaService((p) => {
      for (const w of BrowserWindow.getAllWindows()) w.webContents.send('job:progress', p)
    })
    await media.init()
    registerIpc(media, exporter, lpips)
    buildMenu()
    createWindow()
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('will-quit', () => {
    exporter.cancelAll()
    lpips.dispose()
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
