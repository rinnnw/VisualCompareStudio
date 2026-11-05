import { loadVideo, proxyRegistry } from './media'
import { activeTracks } from './modes'
import { useStore } from '../store'

/** Above this many simultaneous videos, the panel suggests proxy playback. */
export const PROXY_SUGGEST_AT = 5

/**
 * Generates (cached) 540p proxies for the active videos with ffmpeg and switches playback to them.
 * Paused frames still come from the originals (exact decoder), so analysis is unaffected.
 */
export async function enableProxies(): Promise<void> {
  const s = useStore.getState()
  const vcs = window.vcs
  if (!vcs) {
    s.showToast('代理播放需要桌面版')
    return
  }
  const todo = activeTracks(s.tracks).filter((t) => t.kind === 'video' && t.path && t.height > 540 && !proxyRegistry.has(t.id))
  const failed: string[] = []
  await Promise.all(
    todo.map(async (t) => {
      try {
        const p = await vcs.createProxy(t.path!)
        const v = await loadVideo(p.url)
        if (useStore.getState().tracks.some((x) => x.id === t.id)) proxyRegistry.set(t.id, v)
      } catch {
        failed.push(t.name)
      }
    })
  )
  useStore.getState().setUseProxies(true)
  if (failed.length) useStore.getState().showToast(`以下文件无法生成代理：${failed.join('、')}`)
}

export function disableProxies(): void {
  useStore.getState().setUseProxies(false)
}
