import { useMemo, useState } from 'react'
import { useStore } from '../store'
import { buildDataset, coverage, guessReference, type FolderScan } from '../core/dataset'
import { openDataset } from '../core/datasetRuntime'
import { MAX_TRACKS } from '../core/modes'
import { Icon } from './Icon'
import { IconButton } from './ui'

/**
 * Confirms a dataset import: one folder per method, files matched by name against the reference
 * folder. Lets the user rename methods, reorder the columns and pick the reference before opening.
 */
export function DatasetDialog({ scans: initial }: { scans: FolderScan[] }): React.JSX.Element {
  const close = (): void => useStore.getState().setDatasetDialog(null)
  // The reference goes first by default: it's the left-most column in grids and figures.
  const [folders, setFolders] = useState(() => {
    const r = guessReference(initial)
    return [initial[r], ...initial.filter((_, i) => i !== r)]
  })
  const [refPath, setRefPath] = useState(() => initial[guessReference(initial)]?.folder ?? '')
  const refIndex = Math.max(0, folders.findIndex((f) => f.folder === refPath))
  const tooMany = folders.length > MAX_TRACKS

  const ds = useMemo(() => (folders.length ? buildDataset(folders, refIndex) : null), [folders, refIndex])
  const cov = useMemo(() => (ds ? coverage(ds) : {}), [ds])
  const complete = ds ? ds.samples.filter((s) => ds.methods.every((m) => s.files[m.id])).length : 0

  const move = (i: number, d: number): void => {
    const j = i + d
    if (j < 0 || j >= folders.length) return
    const next = [...folders]
    ;[next[i], next[j]] = [next[j], next[i]]
    setFolders(next)
  }
  const rename = (i: number, name: string): void => setFolders(folders.map((f, k) => (k === i ? { ...f, name } : f)))
  const remove = (i: number): void => setFolders(folders.filter((_, k) => k !== i))
  const addMore = async (): Promise<void> => {
    const vcs = window.vcs
    if (!vcs) return
    const picked = await vcs.pickFolders()
    const known = new Set(folders.map((f) => f.folder))
    const scans = (await vcs.scanFolders(picked.filter((p) => !known.has(p)))).filter((f) => f.files.length)
    setFolders([...folders, ...scans.map(({ folder, name, files }) => ({ folder, name, files }))])
  }
  const open = (): void => {
    if (!ds || tooMany) return
    const named = { ...ds, methods: ds.methods.map((m) => ({ ...m, name: m.name.trim() || m.folder.split(/[\\/]/).pop() || m.id })) }
    close()
    void openDataset(named)
  }

  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal wide dataset-dialog" role="dialog" aria-label="导入数据集" data-testid="dataset-dialog">
        <header className="modal-head">
          <Icon name="dataset" />
          <h3>导入数据集</h3>
          <IconButton icon="close" tip="关闭" kbd="Esc" onClick={close} />
        </header>
        <p className="note">
          每个文件夹是一种方法，按文件名与<b>参考</b>文件夹配对（如 <code>0801.png</code> 与 <code>0801_x4_SR.png</code>）。
          列的顺序就是对比和导出时的顺序。
        </p>

        <table className="ds-table">
          <thead>
            <tr>
              <th>参考</th>
              <th>方法名</th>
              <th className="num">文件</th>
              <th className="num">已配对</th>
              <th className="num">未配对</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {folders.map((f, i) => {
              const id = ds?.methods[i]?.id ?? ''
              const matched = cov[id] ?? 0
              const unmatched = ds?.unmatched[id]?.length ?? 0
              const isRef = i === refIndex
              return (
                <tr key={f.folder} className={isRef ? 'is-ref' : ''} data-testid="ds-row">
                  <td>
                    <input type="radio" name="ds-ref" checked={isRef} onChange={() => setRefPath(f.folder)} aria-label={`${f.name} 作为参考`} />
                  </td>
                  <td>
                    <input className="ds-name" value={f.name} onChange={(e) => rename(i, e.target.value)} spellCheck={false} />
                    <div className="ds-path" title={f.folder}>
                      {f.folder}
                    </div>
                  </td>
                  <td className="num">{f.files.length}</td>
                  <td className="num">{isRef ? '—' : matched}</td>
                  <td className={`num${unmatched && !isRef ? ' warn' : ''}`} title={unmatched && !isRef ? ds!.unmatched[id].slice(0, 12).join('\n') : ''}>
                    {isRef ? '—' : unmatched}
                  </td>
                  <td className="ds-row-actions">
                    <IconButton icon="up" tip="上移" className="xs" disabled={i === 0} onClick={() => move(i, -1)} />
                    <IconButton icon="chevron" tip="下移" className="xs" disabled={i === folders.length - 1} onClick={() => move(i, 1)} />
                    <IconButton icon="close" tip="移除" className="xs danger" disabled={folders.length <= 1} onClick={() => remove(i)} />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>

        <div className="ds-summary">
          <button className="btn btn-label sm" onClick={() => void addMore()}>
            <Icon name="plus" />
            <span className="btn-text">添加文件夹</span>
          </button>
          <span className="grow" />
          {tooMany ? (
            <span className="warn">最多 {MAX_TRACKS} 种方法，请移除一些文件夹</span>
          ) : (
            ds && (
              <span data-testid="ds-summary">
                <b>{ds.samples.length}</b> 个样本 × <b>{ds.methods.length}</b> 种方法
                {complete < ds.samples.length && <span className="muted">（{ds.samples.length - complete} 个样本缺少部分方法）</span>}
              </span>
            )
          )}
        </div>

        <div className="actions">
          <button className="btn btn-label" onClick={close}>
            取消
          </button>
          <button className="btn btn-label primary" disabled={!ds || !ds.samples.length || tooMany} onClick={open} data-testid="ds-open">
            <Icon name="check" />
            <span className="btn-text">打开</span>
          </button>
        </div>
      </div>
    </div>
  )
}
