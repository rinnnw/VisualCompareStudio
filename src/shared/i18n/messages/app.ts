import { s, type Params as P } from '../core'

export const common = {
  close: ['关闭', 'Close'],
  cancel: ['取消', 'Cancel'],
  open: ['打开', 'Open'],
  reference: ['参考', 'Reference'],
  remove: ['移除', 'Remove'],
  moveUp: ['上移', 'Move up'],
  moveDown: ['下移', 'Move down'],
  show: ['显示', 'Show'],
  hide: ['隐藏', 'Hide'],
  none: ['不显示', 'Hidden'],
  computing: ['计算中…', 'Computing…'],
  desktopOnly: ['需要桌面版', 'Requires the desktop app'],
  language: ['语言', 'Language'],
  languageName: ['中文', 'English'],
  /** The other language, in its own words (the switch button). */
  switchLanguage: ['English', '中文'],
  languageTip: ['切换界面语言', 'Switch the interface language']
} as const

export const modes = {
  grid: ['网格', 'Grid'],
  side: ['并排', 'Side by side'],
  slider: ['滑块', 'Slider'],
  difference: ['差异', 'Difference']
} as const

export const channels = {
  rgb: ['RGB', 'RGB'],
  r: ['R 通道', 'Red channel'],
  g: ['G 通道', 'Green channel'],
  b: ['B 通道', 'Blue channel'],
  a: ['Alpha 通道', 'Alpha channel'],
  luma: ['亮度', 'Luma']
} as const

export const backgrounds = {
  checker: ['棋盘格', 'Checkerboard'],
  black: ['黑色', 'Black'],
  white: ['白色', 'White']
} as const

export const toolbar = {
  saveStatus: {
    dirty: ['有未保存的修改', 'Unsaved changes'],
    saving: ['正在保存…', 'Saving…'],
    saved: ['已自动保存', 'Saved automatically'],
    error: ['保存失败', 'Saving failed']
  },
  quickCompare: ['快速对比', 'Quick compare'],
  quickCompareTip: ['快速对比：不需要建项目，关闭后可从开始页恢复', 'Quick compare: no project needed; restore it from the start page after closing'],
  newQuickCompare: ['新建快速对比', 'New quick compare'],
  openProject: ['打开项目…', 'Open project…'],
  saveAs: ['另存为…', 'Save as…'],
  saveAsProject: ['保存为项目…', 'Save as project…'],
  recentProjects: ['最近项目', 'Recent projects'],
  modesLabel: ['对比模式', 'Comparison mode'],
  sliderOnlyTwo: ['滑块只比较两路：{mod} + 点击任意两格进入', 'The slider compares two tracks: {mod}-click any two cells'],
  needTwo: ['至少需要两路素材', 'Needs at least two tracks'],
  gridColumns: ['网格列数', 'Grid columns'],
  autoColumns: ['自动列数', 'Auto columns'],
  columns: ['{n} 列', (p: P) => `${p.n} column${s(p.n)}`],
  backTip: ['回到之前的模式', 'Back to the previous mode'],
  back: ['返回{mode}', 'Back to {mode}'],
  referenceTip: ['差异、指标和对齐都以参考轨道为基准；在素材列表点星标更换', 'Difference, metrics and alignment use the reference track; change it with the star in the track list'],
  pairHint: ['再 {mod} + 点击一格进入滑块对比', '{mod}-click one more cell for a slider comparison'],
  display: ['显示', 'Display'],
  displayTip: ['通道和透明背景', 'Channels and transparency background'],
  channelSection: ['通道', 'Channel'],
  backgroundSection: ['透明区域背景', 'Behind transparency'],
  pick: ['取色', 'Inspect'],
  pickTip: ['像素检查：悬停查看每一路同一位置的像素值和放大镜', 'Pixel inspector: hover to see every track’s pixel at the same spot, with loupes'],
  align: ['对齐', 'Align'],
  alignOffTip: ['对齐已关闭（按 A 恢复）', 'Alignment is off (press A to turn it on)'],
  alignTip: ['自动对齐裁切、缩放、平移或轻微旋转过的画面', 'Automatically align cropped, scaled, shifted or slightly rotated pictures'],
  alignKbd: ['A 开关', 'A toggles'],
  metrics: ['指标', 'Metrics'],
  metricsTip: ['PSNR / SSIM / LPIPS / NIQE / 色差', 'PSNR / SSIM / LPIPS / NIQE / colour difference'],
  blind: ['盲测', 'Blind test'],
  blindTip: ['打乱顺序并隐藏文件名，评估后再揭晓', 'Shuffle the order and hide file names; reveal after judging'],
  reveal: ['揭晓', 'Reveal'],
  revealTip: ['显示每一格对应的文件', 'Show which file each cell is'],
  endBlind: ['结束盲测', 'End blind test'],
  endBlindTip: ['恢复原始顺序', 'Restore the original order'],
  info: ['信息', 'Info'],
  infoTip: ['文件信息、EXIF、生成参数和直方图', 'File info, EXIF, generation parameters and histograms'],
  figureTip: ['对比图：行 = 样本、列 = 方法，局部放大、指标，导出 PNG / SVG / PDF / PPTX', 'Comparison figure: rows = samples, columns = methods, zoomed regions, metrics; export PNG / SVG / PDF / PPTX'],
  exportTip: ['导出视频或截图', 'Export a video or screenshot'],
  zoom: ['缩放', 'Zoom'],
  zoomOut: ['缩小', 'Zoom out'],
  zoomIn: ['放大', 'Zoom in'],
  fit: ['适应窗口', 'Fit to window'],
  oneToOne: ['1:1 像素', '1:1 pixels'],
  importTip: ['导入文件，也可以直接拖入窗口', 'Import files (or drop them on the window)'],
  import: ['导入', 'Import'],
  moreImport: ['更多导入方式', 'More ways to import'],
  chooseFiles: ['选择文件…', 'Choose files…'],
  paste: ['从剪贴板粘贴', 'Paste from clipboard'],
  fromUrl: ['从网址导入…', 'Import from URL…'],
  datasetSection: ['数据集', 'Dataset'],
  importFolders: ['导入文件夹（每个文件夹一种方法）…', 'Import folders (one per method)…']
} as const

export const sampleBar = {
  dataset: ['数据集', 'Dataset'],
  groups: ['分组', 'Groups'],
  prevGroup: ['上一组', 'Previous group'],
  nextGroup: ['下一组', 'Next group'],
  editGroups: ['编辑分组', 'Edit groups'],
  editGroupsTip: ['添加或删除组、调整每张图片属于哪一列', 'Add or remove groups, and choose which column each picture belongs to'],
  ungroup: ['取消分组', 'Ungroup'],
  ungroupTip: ['回到普通对比，只保留当前这一组的图片', 'Go back to a normal comparison with the pictures of the current group'],
  prev: ['上一个样本', 'Previous sample'],
  next: ['下一个样本', 'Next sample'],
  findTip: ['在左侧列表中查找样本', 'Find the sample in the list on the left'],
  jumpTip: ['跳到第几个样本', 'Go to sample number'],
  number: ['样本序号', 'Sample number'],
  missingTip: ['这个样本有些方法没有对应的文件', 'Some methods have no file for this sample'],
  missing: ['缺 {n} 种方法', (p: P) => `${p.n} method${s(p.n)} missing`],
  figure: ['对比图', 'Figure'],
  figureTip: ['把选中的样本和方法排成一张对比图（论文 figure / PPT）', 'Lay out chosen samples and methods as one figure (for papers / slides)'],
  metrics: ['数据集指标', 'Dataset metrics'],
  metricsTip: ['整个数据集的 PSNR / SSIM / LPIPS / NIQE，导入 CSV，导出 CSV / LaTeX', 'PSNR / SSIM / LPIPS / NIQE over the whole dataset; import CSV, export CSV / LaTeX'],
  exit: ['退出数据集', 'Close dataset'],
  exitTip: ['关闭数据集，回到普通对比', 'Close the dataset and go back to a normal comparison']
} as const

export const viewer = {
  alignOff: ['已关闭对齐（按 A 恢复）', 'Alignment off (press A to turn it on)'],
  alignOn: ['已应用对齐', 'Alignment on'],
  dropToImport: ['松开以导入', 'Drop to import'],
  tooMany: ['最多支持 {max} 路素材，多出的文件已忽略', 'Up to {max} tracks are supported; the extra files were skipped'],
  noWebgl: ['WebGL2 不可用', 'WebGL2 is not available'],
  webglFailed: ['无法初始化 WebGL2：{error}', 'Could not start WebGL2: {error}'],
  viewingChannel: ['正在查看：{channel}', 'Viewing: {channel}'],
  backToRgb: ['恢复 RGB', 'Back to RGB'],
  doubleClickBack: ['双击返回网格', 'Double-click to go back to the grid']
} as const

export const inspector = {
  position: ['坐标', 'Position'],
  deltaETip: ['与参考像素的 CIEDE2000 色差', 'CIEDE2000 difference from the reference pixel']
} as const
