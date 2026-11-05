import { loadSources, pastedName, sourceFromUrl, type SourceInput } from './media'
import { useStore } from '../store'
import { openProjectPath } from './project'

export async function importSources(inputs: SourceInput[]): Promise<void> {
  if (inputs.length === 0) return
  const s = useStore.getState()
  s.showToast(`正在导入 ${inputs.length} 个文件…`)
  const { tracks, errors } = await loadSources(inputs, useStore.getState().tracks)
  useStore.getState().addTracks(tracks)
  const after = useStore.getState()
  if (errors.length) after.showToast(errors.join('\n'))
  else if (after.toast?.startsWith('正在导入')) after.showToast(null)
}

export function importFiles(files: File[]): Promise<void> {
  return importSources(files.map((file) => ({ name: file.name, file })))
}

const URL_RE = /^https?:\/\/\S+$/i

export async function importUrls(urls: string[]): Promise<void> {
  const s = useStore.getState()
  const inputs: SourceInput[] = []
  const errors: string[] = []
  for (const url of urls) {
    try {
      inputs.push(await sourceFromUrl(url))
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      errors.push(`${url}：${window.vcs ? msg : `${msg}（网页版受跨域限制，桌面版可直接下载）`}`)
    }
  }
  if (errors.length) s.showToast(errors.join('\n'))
  await importSources(inputs)
}

/**
 * Imports whatever is on the clipboard: files / image data, or one or more URLs (one per line).
 * Pass the paste event's DataTransfer when available; otherwise the async Clipboard API is used.
 */
export async function importClipboard(data?: DataTransfer | null): Promise<boolean> {
  let files: File[] = []
  let text = ''
  if (data) {
    files = Array.from(data.files)
    text = data.getData('text/plain')
  } else {
    try {
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((t) => t.startsWith('image/'))
        if (type) files.push(new File([await item.getType(type)], `image.${type.split('/')[1]}`, { type }))
      }
      if (!files.length) text = await navigator.clipboard.readText()
    } catch {
      useStore.getState().showToast('无法读取剪贴板，请直接按 Ctrl/⌘ + V')
      return false
    }
  }
  if (files.length) {
    await importSources(files.map((file, i) => ({ name: pastedName(file, i), file })))
    return true
  }
  const urls = text
    .split(/\s+/)
    .map((x) => x.trim())
    .filter((x) => URL_RE.test(x))
  if (urls.length) {
    await importUrls(urls)
    return true
  }
  if (!data) useStore.getState().showToast('剪贴板里没有图片、文件或网址')
  return false
}

/**
 * Dataset import: scans the folders (one per method) and opens the confirmation dialog. A single
 * folder without media but with sub-folders (e.g. results/ containing GT/, RCAN/, EDSR/) is
 * expanded into its sub-folders.
 */
export async function importFolders(paths?: string[]): Promise<void> {
  const vcs = window.vcs
  const s = useStore.getState()
  if (!vcs) {
    s.showToast('数据集模式需要桌面版')
    return
  }
  const folders = paths ?? (await vcs.pickFolders())
  if (!folders.length) return
  let scans = await vcs.scanFolders(folders)
  if (scans.length === 1 && scans[0].files.length === 0 && scans[0].subfolders.length > 0) {
    scans = (await vcs.scanFolders(scans[0].subfolders)).filter((f) => f.files.length > 0)
  }
  scans = scans.filter((f) => f.files.length > 0)
  if (scans.length === 0) {
    s.showToast('这些文件夹里没有找到图片或视频')
    return
  }
  s.setDatasetDialog(scans.map(({ folder, name, files }) => ({ folder, name, files })))
}

/** Splits dropped paths into folders (→ dataset) and files (→ normal import). */
export async function importDropped(files: File[]): Promise<void> {
  const vcs = window.vcs
  if (!vcs) return importFiles(files)
  const paths = files.map((f) => vcs.getPathForFile(f))
  const proj = paths.find((p) => /\.vcsproj$/i.test(p))
  if (proj) {
    return openProjectPath(proj)
  }
  const kinds = paths.some(Boolean) ? await vcs.pathKinds(paths.filter(Boolean)) : []
  const dirs = new Set(kinds.filter((k) => k.directory).map((k) => k.path))
  if (dirs.size) return importFolders([...dirs])
  return importFiles(files)
}
