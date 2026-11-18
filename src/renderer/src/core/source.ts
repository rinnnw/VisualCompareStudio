import { t as tr } from '../../../shared/i18n'

/** Random-access byte reader over a local file, independent of where the file lives. */
export interface ByteSource {
  size: number
  /** Reads bytes [start, end). */
  read(start: number, end: number): Promise<ArrayBuffer>
}

export function fileSource(file: Blob): ByteSource {
  return {
    size: file.size,
    read: (start, end) => file.slice(start, end).arrayBuffer()
  }
}

/** Reads through HTTP Range requests (our `vcs-media://` protocol in Electron). */
export async function urlSource(url: string): Promise<ByteSource> {
  const head = await fetch(url, { headers: { Range: 'bytes=0-0' } })
  const total = /\/(\d+)$/.exec(head.headers.get('content-range') ?? '')?.[1]
  await head.body?.cancel()
  if (!total) throw new Error(tr('importing.noSize'))
  const size = Number(total)
  return {
    size,
    read: async (start, end) => {
      const res = await fetch(url, { headers: { Range: `bytes=${start}-${Math.min(end, size) - 1}` } })
      if (!res.ok) throw new Error(tr('importing.readFailed', { status: res.status }))
      return res.arrayBuffer()
    }
  }
}
