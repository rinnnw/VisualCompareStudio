import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { access, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { OpenedProject, ProjectFile, RecentProject } from '../shared/media-types'
import { t as tr } from '../shared/i18n'

const projectFilters = (): { name: string; extensions: string[] }[] => [{ name: tr('files.projectFilter'), extensions: ['vcsproj'] }]
const MAX_RECENT = 12

const userFile = (name: string): string => join(app.getPath('userData'), name)
const exists = (p: string): Promise<boolean> => access(p).then(
  () => true,
  () => false
)

/** Writes through a temp file so a crash mid-write never leaves a truncated project. */
async function writeAtomic(path: string, text: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const tmp = `${path}.${process.pid}.tmp`
  await writeFile(tmp, text, 'utf8')
  await rename(tmp, path)
}

async function readJson<T>(path: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as T
  } catch {
    return fallback
  }
}

// ---------------------------------------------------------------- recent projects

async function loadRecent(): Promise<RecentProject[]> {
  const list = await readJson<RecentProject[]>(userFile('recent-projects.json'), [])
  return Array.isArray(list) ? list.filter((r) => r && typeof r.path === 'string') : []
}

async function touchRecent(path: string, project: ProjectFile): Promise<void> {
  const entry: RecentProject = {
    path,
    name: basename(path).replace(/\.vcsproj$/i, ''),
    openedAt: new Date().toISOString(),
    // counts, so the start page can describe the project in the current language
    methods: project.dataset?.methods.length,
    tracks: project.tracks.length,
    summary: project.dataset ? tr('project.recentDataset', { n: project.dataset.methods.length }) : tr('project.recentTracks', { n: project.tracks.length })
  }
  const list = [entry, ...(await loadRecent()).filter((r) => r.path !== path)].slice(0, MAX_RECENT)
  await writeAtomic(userFile('recent-projects.json'), JSON.stringify(list, null, 2))
  app.addRecentDocument(path)
}

// ---------------------------------------------------------------- relative paths

const toRel = (dir: string, p: string): string | undefined => {
  const r = relative(dir, p)
  // A path on another drive stays absolute on Windows; it can't be expressed relatively.
  return r && !isAbsolute(r) ? r.split(sep).join('/') : undefined
}

/** Adds paths relative to the project file so a moved project folder still opens. */
function withRelativePaths(project: ProjectFile, file: string): ProjectFile {
  const dir = dirname(file)
  return {
    ...project,
    tracks: project.tracks.map((t) => ({ ...t, rel: toRel(dir, t.path) })),
    dataset: project.dataset && {
      ...project.dataset,
      methods: project.dataset.methods.map((m) => ({ ...m, rel: m.folder ? toRel(dir, m.folder) : undefined })),
      groups: project.dataset.groups?.map((g) => ({
        ...g,
        rel: Object.fromEntries(
          Object.entries(g.files).flatMap(([k, p]) => {
            const r = p ? toRel(dir, p) : undefined
            return r ? [[k, r] as const] : []
          })
        )
      }))
    }
  }
}

/** Resolves each path: absolute if it still exists, else relative to the project file. */
async function resolvePaths(project: ProjectFile, file: string): Promise<{ project: ProjectFile; missing: string[] }> {
  const dir = dirname(file)
  const missing: string[] = []
  const pick = async (abs: string, rel?: string): Promise<string> => {
    if (await exists(abs)) return abs
    if (rel) {
      const r = resolve(dir, rel)
      if (await exists(r)) return r
    }
    missing.push(abs)
    return abs
  }
  const tracks = await Promise.all(project.tracks.map(async (t) => ({ ...t, path: await pick(t.path, t.rel) })))
  const dataset = project.dataset && {
    ...project.dataset,
    methods: await Promise.all(project.dataset.methods.map(async (m) => ({ ...m, folder: m.folder ? await pick(m.folder, m.rel) : m.folder }))),
    groups:
      project.dataset.groups &&
      (await Promise.all(
        project.dataset.groups.map(async (g) => ({
          ...g,
          files: Object.fromEntries(await Promise.all(Object.entries(g.files).map(async ([k, p]) => [k, p ? await pick(p, g.rel?.[k]) : null] as const)))
        }))
      ))
  }
  return { project: { ...project, tracks, dataset }, missing }
}

async function readProject(path: string, remember = true): Promise<OpenedProject> {
  const raw = JSON.parse(await readFile(path, 'utf8')) as ProjectFile
  if (raw?.app !== 'VisualCompareStudio') throw new Error(tr('project.notProject'))
  const { project, missing } = await resolvePaths({ ...raw, tracks: raw.tracks ?? [] }, path)
  if (remember) await touchRecent(path, project)
  return { path, project, missing }
}

/**
 * Finds moved files: for every missing path, looks in `folder` for the same trailing path
 * (c.png, b/c.png, a/b/c.png …), so picking either the new parent folder or the folder
 * itself works.
 */
async function relink(missing: string[], folder: string): Promise<Record<string, string>> {
  const found: Record<string, string> = {}
  for (const p of missing) {
    const parts = p.split(/[\\/]/).filter(Boolean)
    for (let k = 1; k <= Math.min(parts.length, 4); k++) {
      const candidate = join(folder, ...parts.slice(parts.length - k))
      if (await exists(candidate)) {
        found[p] = candidate
        break
      }
    }
    if (!found[p] && basename(folder) === parts[parts.length - 1]) found[p] = folder
  }
  return found
}

// ---------------------------------------------------------------- open requests from the OS

let pendingOpen: string | null = null
const isProjectPath = (a: string): boolean => /\.vcsproj$/i.test(a)

/** Must run before `ready`: macOS delivers Finder double-clicks via open-file. */
export function captureOpenRequests(): void {
  pendingOpen = process.argv.slice(1).find(isProjectPath) ?? null
  app.on('open-file', (e, path) => {
    if (!isProjectPath(path)) return
    e.preventDefault()
    deliverOpen(path)
  })
}

/** Called for a second instance's argv (Windows / Linux double-click while running). */
export function handleSecondInstance(argv: string[]): void {
  const path = argv.slice(1).find(isProjectPath)
  if (path) deliverOpen(path)
}

function deliverOpen(path: string): void {
  const [win] = BrowserWindow.getAllWindows()
  if (win && !win.webContents.isLoading()) win.webContents.send('project:open-request', path)
  else pendingOpen = path
}

// ---------------------------------------------------------------- IPC

export function registerProjectIpc(): void {
  const win = (e: Electron.IpcMainInvokeEvent): BrowserWindow | undefined => BrowserWindow.fromWebContents(e.sender) ?? undefined

  ipcMain.handle('project:save', async (e, project: ProjectFile, path: string | null, suggestedName: string) => {
    let target = path
    if (!target) {
      const w = win(e)
      const opts = { defaultPath: suggestedName, filters: projectFilters() }
      const res = w ? await dialog.showSaveDialog(w, opts) : await dialog.showSaveDialog(opts)
      if (res.canceled || !res.filePath) return null
      target = res.filePath
    }
    const out = withRelativePaths(project, target)
    await writeAtomic(target, JSON.stringify(out, null, 2))
    await touchRecent(target, out)
    return target
  })

  ipcMain.handle('project:open', async (e) => {
    const w = win(e)
    const opts = { filters: projectFilters(), properties: ['openFile' as const] }
    const res = w ? await dialog.showOpenDialog(w, opts) : await dialog.showOpenDialog(opts)
    if (res.canceled || !res.filePaths[0]) return null
    return readProject(res.filePaths[0])
  })

  ipcMain.handle('project:read', (_e, path: string) => readProject(String(path)))
  ipcMain.handle('project:relink', (_e, missing: string[], folder: string) => relink(missing.map(String), String(folder)))

  ipcMain.handle('project:recent', async () => {
    const list = await loadRecent()
    const alive = await Promise.all(list.map((r) => exists(r.path)))
    return list.map((r, i) => ({ ...r, missing: !alive[i] }))
  })
  ipcMain.handle('project:forget', async (_e, path: string) => {
    const list = (await loadRecent()).filter((r) => r.path !== path)
    await writeAtomic(userFile('recent-projects.json'), JSON.stringify(list, null, 2))
  })

  // The last quick-compare session (no project file), offered on the start page.
  ipcMain.handle('session:save', (_e, project: ProjectFile) => writeAtomic(userFile('last-session.json'), JSON.stringify(project)))
  ipcMain.handle('session:clear', () => rm(userFile('last-session.json'), { force: true }))
  ipcMain.handle('session:load', async () => {
    const p = userFile('last-session.json')
    if (!(await exists(p))) return null
    try {
      return await readProject(p, false).then((o) => ({ project: o.project, missing: o.missing }))
    } catch {
      return null
    }
  })

  ipcMain.handle('project:take-pending', () => {
    const p = pendingOpen
    pendingOpen = null
    return p
  })
}
