import { loadSources, pastedName, sourceFromUrl, type SourceInput } from './media'
import { useStore } from '../store'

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
