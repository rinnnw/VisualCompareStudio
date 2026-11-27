import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../store'
import { addFiles, type GroupFile } from '../core/groups'
import { isReferenceName } from '../core/dataset'
import { applyGroups, initialDraft, newId, type GroupsDraft } from '../core/groupsRuntime'
import { MAX_TRACKS } from '../core/modes'
import { isMediaFile } from '../../../shared/media-ext'
import { Icon } from './Icon'
import { IconButton } from './ui'
import { t as tr } from '../../../shared/i18n'

/**
 * Edits image groups: rows are groups (one scene each), columns are methods, and every cell says
 * which of the group's pictures stands for that method. Opens the result as a dataset.
 */
export function GroupsDialog(): React.JSX.Element {
  const close = (): void => useStore.setState({ groupsOpen: false })
  const [draft, setDraft] = useState<GroupsDraft>(() => initialDraft(useStore.getState()))
  const [dropTarget, setDropTarget] = useState<string | 'new' | null>(null)
  const picker = useRef<HTMLInputElement>(null)
  const pickFor = useRef<string | null>(null)
  const { columns, groups, referenceId } = draft
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      close()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  const add = (files: GroupFile[], target: string | null): void => {
    if (!files.length) return
    setDraft((d) => {
      const next = addFiles(d.columns, d.groups, files, target, { id: newId, groupName: (n) => tr('groups.groupN', { n }) })
      const ref = d.columns.some((c) => c.id === d.referenceId) ? d.referenceId : (next.columns.find((c) => isReferenceName(c.name)) ?? next.columns[0])?.id ?? ''
      return { ...d, ...next, referenceId: ref }
    })
  }
  const filesOf = (list: FileList | File[]): GroupFile[] =>
    [...list]
      .map((f) => ({ name: f.name, path: window.vcs?.getPathForFile(f) ?? '' }))
      .filter((f) => f.path && isMediaFile(f.name))
  const pick = (target: string | null): void => {
    pickFor.current = target
    picker.current?.click()
  }

  const setColumns = (fn: (c: GroupsDraft['columns']) => GroupsDraft['columns']): void => setDraft((d) => ({ ...d, columns: fn(d.columns) }))
  const setGroups = (fn: (g: GroupsDraft['groups']) => GroupsDraft['groups']): void => setDraft((d) => ({ ...d, groups: fn(d.groups) }))
  const swap = <T,>(list: T[], i: number, j: number): T[] => {
    if (j < 0 || j >= list.length) return list
    const next = [...list]
    ;[next[i], next[j]] = [next[j], next[i]]
    return next
  }
  const removeColumn = (id: string): void =>
    setDraft((d) => {
      const cols = d.columns.filter((c) => c.id !== id)
      return { ...d, columns: cols, referenceId: d.referenceId === id ? (cols[0]?.id ?? '') : d.referenceId }
    })
  const addColumn = (): void =>
    setDraft((d) => ({ ...d, columns: [...d.columns, { id: newId('c'), name: tr('groups.columnN', { n: d.columns.length + 1 }) }], referenceId: d.referenceId || '' }))
  const assign = (groupId: string, colId: string, path: string | null): void =>
    setGroups((gs) =>
      gs.map((g) => {
        if (g.id !== groupId) return g
        const next = { ...g.assign }
        // a picture stands for one method: move it rather than copy it
        if (path) for (const [k, p] of Object.entries(next)) if (p === path) next[k] = null
        next[colId] = path
        return { ...g, assign: next }
      })
    )

  const stats = useMemo(() => {
    const ids = new Set(columns.map((c) => c.id))
    const noRef = groups.filter((g) => !g.assign[referenceId]).length
    const unused = groups.reduce((n, g) => n + g.files.filter((f) => !Object.entries(g.assign).some(([k, p]) => ids.has(k) && p === f.path)).length, 0)
    return { noRef, unused }
  }, [columns, groups, referenceId])
  const tooMany = columns.length > MAX_TRACKS
  const canApply = groups.length > 0 && columns.length > 0 && !tooMany

  const apply = (): void => {
    if (!canApply) return
    close()
    void applyGroups({ ...draft, referenceId: referenceId || columns[0].id })
  }

  const dropProps = (target: string | 'new'): React.HTMLAttributes<HTMLElement> => ({
    onDragOver: (e) => {
      if (!e.dataTransfer.types.includes('Files')) return
      e.preventDefault()
      e.stopPropagation()
      setDropTarget(target)
    },
    onDragLeave: (e) => {
      if (e.currentTarget.contains(e.relatedTarget as Node)) return
      setDropTarget((t) => (t === target ? null : t))
    },
    onDrop: (e) => {
      e.preventDefault()
      e.stopPropagation()
      setDropTarget(null)
      add(filesOf(e.dataTransfer.files), target === 'new' ? null : target)
    }
  })

  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className={`modal wide groups-dialog${dropTarget === 'new' ? ' dropping' : ''}`} role="dialog" aria-label={tr('groups.title')} data-testid="groups-dialog" {...dropProps('new')}>
        <header className="modal-head">
          <Icon name="group" />
          <h3>{tr('groups.title')}</h3>
          <IconButton icon="close" tip={tr('common.close')} kbd="Esc" onClick={close} />
        </header>
        <p className="note">{tr('groups.intro')}</p>

        {groups.length === 0 ? (
          <button className="groups-empty" onClick={() => pick(null)} data-testid="groups-empty">
            <Icon name="plus" size={18} />
            {tr('groups.empty')}
          </button>
        ) : (
          <div className="groups-scroll">
            <table className="groups-table" data-testid="groups-table">
              <thead>
                <tr>
                  <th className="g-name-col">{tr('groups.group')}</th>
                  {columns.map((c, i) => (
                    <th key={c.id} className={c.id === referenceId ? 'is-ref' : ''} data-testid="groups-column">
                      <div className="g-col-head">
                        <input type="radio" name="g-ref" checked={c.id === referenceId} onChange={() => setDraft((d) => ({ ...d, referenceId: c.id }))} data-tip={tr('groups.asReference')} aria-label={tr('groups.asReference')} />
                        <input className="ds-name" value={c.name} onChange={(e) => setColumns((cs) => cs.map((x) => (x.id === c.id ? { ...x, name: e.target.value } : x)))} spellCheck={false} data-testid="groups-column-name" />
                      </div>
                      <div className="g-col-actions">
                        <IconButton icon="left" tip={tr('groups.moveLeft')} className="xs" disabled={i === 0} onClick={() => setColumns((cs) => swap(cs, i, i - 1))} />
                        <IconButton icon="right" tip={tr('groups.moveRight')} className="xs" disabled={i === columns.length - 1} onClick={() => setColumns((cs) => swap(cs, i, i + 1))} />
                        <IconButton icon="close" tip={tr('common.remove')} className="xs danger" onClick={() => removeColumn(c.id)} />
                      </div>
                    </th>
                  ))}
                  <th className="g-add-col">
                    <IconButton icon="plus" tip={tr('groups.addColumn')} className="xs" onClick={addColumn} data-testid="groups-add-column" />
                  </th>
                </tr>
              </thead>
              <tbody>
                {groups.map((g, gi) => (
                  <tr key={g.id} className={dropTarget === g.id ? 'dropping' : ''} data-testid="groups-row" {...dropProps(g.id)}>
                    <td className="g-name-col">
                      <input className="ds-name" value={g.key} onChange={(e) => setGroups((gs) => gs.map((x) => (x.id === g.id ? { ...x, key: e.target.value } : x)))} spellCheck={false} data-testid="groups-row-name" />
                      <div className="g-row-actions">
                        <IconButton icon="plus" tip={tr('groups.addFiles')} className="xs" onClick={() => pick(g.id)} />
                        <IconButton icon="up" tip={tr('common.moveUp')} className="xs" disabled={gi === 0} onClick={() => setGroups((gs) => swap(gs, gi, gi - 1))} />
                        <IconButton icon="chevron" tip={tr('common.moveDown')} className="xs" disabled={gi === groups.length - 1} onClick={() => setGroups((gs) => swap(gs, gi, gi + 1))} />
                        <IconButton icon="close" tip={tr('common.remove')} className="xs danger" onClick={() => setGroups((gs) => gs.filter((x) => x.id !== g.id))} />
                      </div>
                    </td>
                    {columns.map((c) => {
                      const value = g.assign[c.id] ?? ''
                      return (
                        <td key={c.id} className={`${c.id === referenceId ? 'is-ref' : ''}${value ? '' : ' empty'}`}>
                          <select value={value} onChange={(e) => assign(g.id, c.id, e.target.value || null)} title={value} data-testid="groups-cell">
                            <option value="">{tr('groups.none')}</option>
                            {g.files.map((f) => (
                              <option key={f.path} value={f.path}>
                                {f.name}
                              </option>
                            ))}
                          </select>
                        </td>
                      )
                    })}
                    <td />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="ds-summary">
          <button className="btn btn-label sm" onClick={() => pick(null)} data-tip={tr('groups.addGroupTip')} data-testid="groups-add">
            <Icon name="plus" />
            <span className="btn-text">{tr('groups.addGroup')}</span>
          </button>
          <span className="grow" />
          {tooMany ? (
            <span className="warn">{tr('groups.tooMany', { max: MAX_TRACKS })}</span>
          ) : (
            groups.length > 0 && (
              <span data-testid="groups-summary">
                <b>{tr('groups.summary', { groups: groups.length, columns: columns.length })}</b>
                {stats.noRef > 0 && <span className="warn"> · {tr('groups.noReference', { n: stats.noRef })}</span>}
                {stats.unused > 0 && <span className="muted"> · {tr('groups.unused', { n: stats.unused })}</span>}
              </span>
            )
          )}
        </div>

        <div className="actions">
          <button className="btn btn-label" onClick={close}>
            {tr('common.cancel')}
          </button>
          <button className="btn btn-label primary" disabled={!canApply} onClick={apply} data-testid="groups-apply">
            <Icon name="check" />
            <span className="btn-text">{tr('groups.apply')}</span>
          </button>
        </div>
        {dropTarget === 'new' && <div className="groups-drop">{tr('groups.dropNew')}</div>}
        <input
          ref={picker}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files) add(filesOf(e.target.files), pickFor.current)
            e.target.value = ''
          }}
          data-testid="groups-file-input"
        />
      </div>
    </div>
  )
}
