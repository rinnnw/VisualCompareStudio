import { useEffect } from 'react'
import { Icon } from './Icon'
import { IconButton, Kbd } from './ui'

const MOD = /Mac/.test(navigator.platform) ? '⌘' : 'Ctrl'

const GROUPS: { title: string; items: [string[], string][] }[] = [
  {
    title: '播放',
    items: [
      [['空格'], '播放 / 暂停'],
      [['K'], '暂停'],
      [['J', 'L'], '减速 / 加速'],
      [['←', '→'], '上一帧 / 下一帧'],
      [['Shift', '← →'], '后退 / 前进 1 秒'],
      [['Home', 'End'], '开头 / 结尾'],
      [['M'], '静音']
    ]
  },
  {
    title: '查看',
    items: [
      [['G', 'S', 'V', 'D'], '网格 / 并排 / 滑块 / 差异'],
      [['滚轮'], '同步缩放'],
      [['拖动'], '同步平移'],
      [['0'], '适应窗口'],
      [['1'], '1:1 像素'],
      [['+', '−'], '放大 / 缩小'],
      [['双击'], '放大单格 / 返回'],
      [[MOD, '点两格'], '这两路进入滑块对比'],
      [['Esc'], '返回']
    ]
  },
  {
    title: '分析',
    items: [
      [['P'], '取色（像素检查和放大镜）'],
      [['C'], '切换通道 RGB → R → G → B → Alpha → 亮度'],
      [['A'], '开关画面对齐'],
      [['I'], '画质指标'],
      [['N'], '文件信息'],
      [['B'], '盲测：开始 → 揭晓 → 结束']
    ]
  },
  {
    title: '文件',
    items: [
      [[MOD, 'O'], '导入文件'],
      [[MOD, 'Shift', 'D'], '导入文件夹（数据集）'],
      [['[', ']'], '数据集：上一个 / 下一个样本'],
      [[MOD, 'V'], '粘贴图片、文件或网址'],
      [[MOD, 'S'], '保存项目（之后自动保存）'],
      [[MOD, 'Shift', 'S'], '另存为'],
      [[MOD, 'Shift', 'O'], '打开项目'],
      [[MOD, 'E'], '导出'],
      [['?'], '显示本页']
    ]
  }
]

export function ShortcutsDialog({ onClose }: { onClose: () => void }): React.JSX.Element {
  useEffect(() => {
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', esc, true)
    return () => window.removeEventListener('keydown', esc, true)
  }, [onClose])
  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal wide" role="dialog" aria-label="快捷键">
        <header className="modal-head">
          <Icon name="keyboard" />
          <h3>快捷键</h3>
          <IconButton icon="close" tip="关闭" kbd="Esc" onClick={onClose} />
        </header>
        <div className="shortcut-grid">
          {GROUPS.map((g) => (
            <section key={g.title}>
              <h4>{g.title}</h4>
              <dl>
                {g.items.map(([keys, desc]) => (
                  <div key={desc}>
                    <dt>
                      {keys.map((k) => (
                        <Kbd key={k}>{k}</Kbd>
                      ))}
                    </dt>
                    <dd>{desc}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </div>
    </div>
  )
}
