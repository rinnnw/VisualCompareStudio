import { useCallback, useEffect, useRef, useState } from 'react'
import { masterFps, PLAYBACK_RATES, timelineDuration, useStore } from './store'
import { importClipboard, importDropped, importFiles, importFolders } from './core/importing'
import { stepSample } from './core/datasetRuntime'
import { stepFrame } from './core/time'
import { buildScene } from './core/scene'
import { oneToOneZoom } from './core/view'
import { Toolbar } from './components/Toolbar'
import { MediaPanel } from './components/MediaPanel'
import { Viewer } from './components/Viewer'
import { Transport } from './components/Transport'
import { Timeline } from './components/Timeline'
import { Jobs, Toast } from './components/Toast'
import { ExportDialog } from './components/ExportDialog'
import { UrlDialog } from './components/UrlDialog'
import { ShortcutsDialog } from './components/ShortcutsDialog'
import { TooltipLayer } from './components/ui'
import { InfoPanel } from './components/InfoPanel'
import { DatasetDialog } from './components/DatasetDialog'
import { GroupsDialog } from './components/GroupsDialog'
import { GuideDialog } from './components/GuideDialog'
import { SampleBar } from './components/SampleBar'
import { DatasetMetricsDialog } from './components/DatasetMetricsDialog'
import { FigureComposer } from './components/FigureComposer'
import { VideoMetricsPanel } from './components/VideoMetricsPanel'
import { initProjects, openProject, saveProject } from './core/project'
import { t as tr } from '../../shared/i18n'

const isTyping = (el: EventTarget | null): boolean =>
  el instanceof HTMLElement &&
  (el.isContentEditable || ((el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA') && !(el instanceof HTMLInputElement && el.type === 'range')))

export function App(): React.JSX.Element {
  const fileInput = useRef<HTMLInputElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [urlOpen, setUrlOpen] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const dragDepth = useRef(0)
  const datasetDialog = useStore((s) => s.datasetDialog)
  const groupsOpen = useStore((s) => s.groupsOpen)
  const guideOpen = useStore((s) => s.guideOpen)
  const metricsTableOpen = useStore((s) => s.metricsTableOpen)
  const figureOpen = useStore((s) => s.figureOpen)

  const openPicker = useCallback(() => fileInput.current?.click(), [])
  const stageSize = useCallback(() => {
    const el = stageRef.current?.querySelector('.viewer-stage')
    const r = el?.getBoundingClientRect()
    return { w: r?.width ?? 0, h: r?.height ?? 0 }
  }, [])

  // Paste images, files or URLs anywhere (except into text fields)
  useEffect(() => {
    const onPaste = (e: ClipboardEvent): void => {
      if (isTyping(e.target)) return
      void importClipboard(e.clipboardData).then((used) => used && e.preventDefault())
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [])

  // Projects: autosave, recent list, last session, files opened from the OS
  useEffect(() => {
    let stop: (() => void) | undefined
    let cancelled = false
    void initProjects().then((fn) => (cancelled ? fn() : (stop = fn)))
    return () => {
      cancelled = true
      stop?.()
    }
  }, [])

  // Window title: project name and save state
  const project = useStore((s) => s.project)
  const saveStatus = useStore((s) => s.saveStatus)
  useEffect(() => {
    document.title = project ? `${project.name}${saveStatus === 'dirty' || saveStatus === 'error' ? ' •' : ''} — VisualCompare Studio` : 'VisualCompare Studio'
  }, [project, saveStatus])

  // Background ffmpeg jobs (Electron only)
  useEffect(() => window.vcs?.onJobProgress((p) => useStore.getState().setJob(p.jobId, p.progress, p.label)), [])

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (isTyping(e.target) || e.altKey) return
      const s = useStore.getState()
      // the figure composer covers the app and has its own keys
      if (s.figureOpen) return
      const duration = timelineDuration(s)
      const fps = masterFps(s)
      const rateIdx = PLAYBACK_RATES.indexOf(s.rate)
      const key = e.key
      const mod = e.ctrlKey || e.metaKey
      if (mod) {
        const k = key.toLowerCase()
        if (k === 'd' && e.shiftKey) void importFolders()
        else if (k === 'o' && e.shiftKey) void openProject()
        else if (k === 'o') openPicker()
        else if (k === 's' && e.shiftKey) void saveProject({ as: true })
        else if (k === 's') void saveProject()
        else if (k === 'e' && s.tracks.length) setExportOpen(true)
        else return
        e.preventDefault()
        return
      }
      const handled = ((): boolean => {
        switch (key) {
          case ' ':
            s.togglePlay()
            return true
          case 'k':
          case 'K':
            s.setPlaying(false)
            return true
          case 'l':
          case 'L':
            if (s.playing) s.setRate(PLAYBACK_RATES[Math.min(PLAYBACK_RATES.length - 1, rateIdx + 1)] ?? 1)
            else s.togglePlay()
            return true
          case 'j':
          case 'J':
            s.setRate(PLAYBACK_RATES[Math.max(0, rateIdx - 1)] ?? 1)
            return true
          case 'ArrowLeft':
          case 'ArrowRight': {
            if (duration <= 0) return false
            const dir = key === 'ArrowLeft' ? -1 : 1
            s.setPlaying(false)
            s.seek(e.shiftKey ? s.time + dir : stepFrame(s.time, fps, dir, duration))
            return true
          }
          case 'Home':
            s.seek(0)
            return true
          case 'End':
            s.seek(duration)
            return true
          case 'g':
          case 'G':
            s.setMode('grid')
            return true
          case 's':
          case 'S':
            s.setMode('side')
            return true
          case 'v':
          case 'V':
            s.setMode('slider')
            return true
          case 'd':
          case 'D':
            s.setMode('difference')
            return true
          case 'm':
          case 'M':
            s.toggleMute()
            return true
          case 'c':
          case 'C': {
            const order = ['rgb', 'r', 'g', 'b', 'a', 'luma'] as const
            s.setDisplay({ channel: order[(order.indexOf(s.display.channel) + (e.shiftKey ? order.length - 1 : 1)) % order.length] })
            return true
          }
          case 'a':
          case 'A':
            if (Object.keys(s.alignments).length === 0) return false
            s.setAlignOn(!s.alignOn)
            s.showToast(s.alignOn ? tr('viewer.alignOff') : tr('viewer.alignOn'))
            return true
          case 'p':
          case 'P':
            s.setInspectorOn(!s.inspectorOn)
            return true
          case 'n':
          case 'N':
            s.setInfoOpen(!s.infoOpen)
            return true
          case 'i':
          case 'I':
            s.setMetricsOpen(!s.metricsOpen)
            return true
          case 'b':
          case 'B':
            if (!s.blind.on) s.startBlind()
            else if (!s.blind.revealed) s.revealBlind()
            else s.stopBlind()
            return true
          case '0':
            s.resetView()
            return true
          case '1': {
            const { w, h } = stageSize()
            const [cell] = buildScene(s, w, h)
            if (!cell) return false
            s.setView({ zoom: oneToOneZoom(cell.rect, cell.geom.w, cell.geom.h, window.devicePixelRatio || 1), cx: s.view.cx, cy: s.view.cy })
            return true
          }
          case '+':
          case '=':
            s.setView({ ...s.view, zoom: Math.min(64, s.view.zoom * 1.25) })
            return true
          case '-':
          case '_':
            s.setView({ ...s.view, zoom: Math.max(0.1, s.view.zoom / 1.25) })
            return true
          case '[':
          case 'PageUp':
            if (!s.dataset) return false
            stepSample(-1)
            return true
          case ']':
          case 'PageDown':
            if (!s.dataset) return false
            stepSample(1)
            return true
          case 'Escape':
            s.exitTransient()
            return true
          case 'F1':
            useStore.setState({ guideOpen: true })
            return true
          case '?':
          case '/':
            if (key === '/' && !e.shiftKey) return false
            setShortcutsOpen(true)
            return true
          default:
            return false
        }
      })()
      if (handled) e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [openPicker, stageSize])

  // Language: the whole UI below re-mounts (keyed) so every label is read again.
  const lang = useStore((s) => s.lang)
  useEffect(() => {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en'
    window.vcs?.setLanguage(lang)
  }, [lang])

  const hasFiles = (e: React.DragEvent): boolean => Array.from(e.dataTransfer.types).includes('Files')

  return (
    <div
      key={lang}
      className="app"
      onDragEnter={(e) => {
        // the groups dialog takes its own drops
        if (!hasFiles(e) || useStore.getState().groupsOpen) return
        dragDepth.current++
        setDragging(true)
      }}
      onDragLeave={(e) => {
        if (!hasFiles(e)) return
        dragDepth.current = Math.max(0, dragDepth.current - 1)
        if (dragDepth.current === 0) setDragging(false)
      }}
      onDragOver={(e) => {
        if (hasFiles(e)) e.preventDefault()
      }}
      onDrop={(e) => {
        if (!hasFiles(e)) return
        e.preventDefault()
        dragDepth.current = 0
        setDragging(false)
        void importDropped(Array.from(e.dataTransfer.files))
      }}
    >
      <Toolbar onImport={openPicker} onImportUrl={() => setUrlOpen(true)} onImportFolders={() => void importFolders()} onExport={() => setExportOpen(true)} stageSize={stageSize} />
      <div className="body">
        <MediaPanel onImport={openPicker} onShortcuts={() => setShortcutsOpen(true)} />
        <main className="main" ref={stageRef}>
          <SampleBar />
          <Viewer onImport={openPicker} onImportUrl={() => setUrlOpen(true)} />
          <VideoMetricsPanel />
          <Timeline />
          <Transport />
        </main>
        <InfoPanel />
      </div>
      <input
        ref={fileInput}
        type="file"
        multiple
        accept="video/*,image/*,.mkv,.mov,.heic,.heif,.tif,.tiff,.exr,.psd,.dpx,.jp2,.j2k,.qoi,.hdr,.tga,.pfm"
        hidden
        data-testid="file-input"
        onChange={(e) => {
          void importFiles(Array.from(e.target.files ?? []))
          e.target.value = ''
        }}
      />
      {dragging && <div className="drop-overlay">{tr('viewer.dropToImport')}</div>}
      {datasetDialog && <DatasetDialog scans={datasetDialog} />}
      {groupsOpen && <GroupsDialog />}
      {guideOpen && <GuideDialog onClose={() => useStore.setState({ guideOpen: false })} onImport={openPicker} onShortcuts={() => setShortcutsOpen(true)} />}
      {metricsTableOpen && <DatasetMetricsDialog />}
      {figureOpen && <FigureComposer />}
      {urlOpen && <UrlDialog onClose={() => setUrlOpen(false)} />}
      {shortcutsOpen && <ShortcutsDialog onClose={() => setShortcutsOpen(false)} />}
      <TooltipLayer />
      {exportOpen && <ExportDialog onClose={() => setExportOpen(false)} stageSize={stageSize} />}
      <Jobs />
      <Toast />
    </div>
  )
}
