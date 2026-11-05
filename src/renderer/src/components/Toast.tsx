import { useEffect } from 'react'
import { useStore } from '../store'

export function Toast(): React.JSX.Element | null {
  const toast = useStore((s) => s.toast)
  const showToast = useStore((s) => s.showToast)
  useEffect(() => {
    if (!toast) return
    const id = setTimeout(() => showToast(null), 5000)
    return () => clearTimeout(id)
  }, [toast, showToast])
  if (!toast) return null
  return (
    <div className="toast" role="status" onClick={() => showToast(null)}>
      {toast.split('\n').map((line, i) => (
        <div key={i}>{line}</div>
      ))}
    </div>
  )
}
