import { useEffect } from 'react'
import { useStore } from '../store'
import { Icon } from './Icon'
import { BAD_TOAST, BUSY_TOAST } from '../../../shared/i18n/tone'

export function Toast(): React.JSX.Element | null {
  const toast = useStore((s) => s.toast)
  const showToast = useStore((s) => s.showToast)
  useEffect(() => {
    if (!toast) return
    const id = setTimeout(() => showToast(null), 5000)
    return () => clearTimeout(id)
  }, [toast, showToast])
  if (!toast) return null
  const bad = BAD_TOAST.test(toast)
  const busy = BUSY_TOAST.test(toast)
  return (
    <div className={`toast${bad ? ' bad' : ''}`} role="status" onClick={() => showToast(null)}>
      <Icon name={bad ? 'warn' : busy ? 'spinner' : 'checkCircle'} size={16} className={busy ? 'spin' : ''} />
      <div className="toast-text">
        {toast.split('\n').map((line, i) => (
          <div key={i}>{line}</div>
        ))}
      </div>
    </div>
  )
}

/** Progress of background ffmpeg jobs (remux / transcode / proxies). */
export function Jobs(): React.JSX.Element | null {
  const jobs = useStore((s) => s.jobs)
  const entries = Object.entries(jobs)
  if (!entries.length) return null
  return (
    <div className="jobs" role="status">
      {entries.map(([id, j]) => (
        <div key={id} className="job">
          <span className="job-label">{j.label}</span>
          <span className="job-bar">
            <span style={{ width: `${Math.max(2, j.progress * 100)}%` }} />
          </span>
          <span className="job-pct">{j.progress >= 0 ? `${Math.round(j.progress * 100)}%` : '…'}</span>
        </div>
      ))}
    </div>
  )
}
