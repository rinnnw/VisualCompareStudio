import { loadVideo, proxyRegistry } from './media'
import { activeTracks } from './modes'
import { useStore } from '../store'
import { t as tr } from '../../../shared/i18n'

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
    s.showToast(tr('importing.proxyDesktop'))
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
  if (failed.length) useStore.getState().showToast(tr('importing.proxyFailed', { list: failed.join(', ') }))
}

export function disableProxies(): void {
  useStore.getState().setUseProxies(false)
}
