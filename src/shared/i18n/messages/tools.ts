import { s, type Params as P } from '../core'

export const metricsTable = {
  tips: {
    psnr: ['峰值信噪比', 'Peak signal-to-noise ratio'],
    ssim: ['结构相似度（11×11 高斯窗口）', 'Structural similarity (11×11 Gaussian window)'],
    lpips: ['感知距离（AlexNet v0.1，与 lpips 包一致）', 'Perceptual distance (AlexNet v0.1, same as the lpips package)'],
    niqe: ['无参考自然度（与 pyiqa 一致），参考方法也会计算', 'No-reference naturalness (same as pyiqa); computed for the reference too'],
    de: ['CIEDE2000 色差均值', 'Mean CIEDE2000 difference']
  },
  exported: ['已导出：{path}', 'Exported: {path}'],
  layout: { tidy: ['每行一个样本×方法', 'one row per sample × method'], wide: ['每行一个样本', 'one row per sample'], summary: ['每行一种方法', 'one row per method'] },
  imported: ['导入 {metrics}（{layout}），匹配 {matched}/{rows} 行', 'Imported {metrics} ({layout}); {matched}/{rows} rows matched'],
  unmatchedMethods: ['未匹配的方法：{list}', 'Unmatched methods: {list}'],
  unmatchedSamples: ['未匹配的样本：{list}', 'Unmatched samples: {list}'],
  importFailed: ['无法导入：{error}', 'Could not import: {error}'],
  title: ['数据集指标', 'Dataset metrics'],
  closeStops: ['关闭（会停止计算）', 'Close (stops computing)'],
  metrics: ['指标', 'Metrics'],
  yChannelTip: ['BT.601 YCbCr 的 Y 通道，超分论文常用（与 BasicSR / MATLAB 一致）', 'Y of BT.601 YCbCr, common in super-resolution papers (same as BasicSR / MATLAB)'],
  yChannel: ['Y 通道', 'Y channel'],
  cropTip: ['计算前从四周裁掉的像素数，超分论文通常等于放大倍数', 'Pixels cropped from each edge first; super-resolution papers usually use the scale factor'],
  crop: ['裁边', 'Crop'],
  alignTip: ['按每个样本保存的对齐结果变换后再比较', 'Warp with each sample’s saved alignment before comparing'],
  noAlignments: ['还没有对齐过的样本', 'No sample has been aligned yet'],
  useAlignment: ['使用对齐', 'Use alignment'],
  stop: ['停止', 'Stop'],
  compute: ['计算全部 {n} 个样本', (p: P) => `Compute all ${p.n} sample${s(p.n)}`],
  recompute: ['重新计算全部 {n} 个样本', (p: P) => `Recompute all ${p.n} sample${s(p.n)}`],
  stopped: ['已停止', 'stopped'],
  skipped: ['跳过 {n} 个：{list}', 'Skipped {n}: {list}'],
  video: ['视频', 'Video'],
  videoTip: ['视频按每帧（或每 N 帧）计算后取平均', 'Videos are measured on every (or every Nth) frame and averaged'],
  view: ['显示', 'Show'],
  meanPerMethod: ['每种方法的平均值', 'Mean per method'],
  perSample: ['每个样本：{metric}', 'Per sample: {metric}'],
  method: ['方法', 'Method'],
  removeColumn: ['移除这一列（来自 CSV）', 'Remove this column (from CSV)'],
  sample: ['样本', 'Sample'],
  csvSummary: ['CSV 汇总', 'CSV summary'],
  intro: [
    '计算整个数据集的平均指标，或导入你自己评测脚本输出的 CSV（如 MUSIQ、FID）。结果保存在项目里，之后可以直接用在对比图上。',
    'Compute mean metrics over the whole dataset, or import a CSV from your own evaluation scripts (e.g. MUSIQ, FID). Results are saved in the project and can be shown on figures.'
  ],
  importTip: ['列名为方法名（或 方法_指标），按文件名匹配样本', 'Columns named by method (or method_metric); samples are matched by file name'],
  importCsv: ['导入 CSV…', 'Import CSV…'],
  exportCsv: ['导出 CSV', 'Export CSV'],
  latexCopied: ['LaTeX 表格已复制（需要 booktabs 宏包）', 'LaTeX table copied (needs the booktabs package)'],
  latexTip: ['平均值表格：最好加粗，第二好加下划线', 'Table of means: best in bold, second best underlined'],
  copyLatex: ['复制 LaTeX', 'Copy LaTeX'],
  listSep: ['、', ', ']
} as const

export const batch = {
  yChannel: ['PSNR/SSIM：Y 通道（BT.601，同 BasicSR）', 'PSNR/SSIM: Y channel (BT.601, as BasicSR)'],
  rgb: ['PSNR/SSIM：RGB', 'PSNR/SSIM: RGB'],
  crop: ['裁边 {n} px', 'crop {n} px'],
  lpips: ['LPIPS：AlexNet v0.1', 'LPIPS: AlexNet v0.1'],
  niqe: ['NIQE：pyiqa', 'NIQE: pyiqa'],
  aligned: ['使用对齐', 'aligned'],
  videoStride: ['视频每 {n} 帧', 'video: every {n} frames']
} as const

export const figure = {
  currentView: ['当前画面', 'Current view'],
  title: ['对比图', 'Figure'],
  loading: [' · 加载中 {n}', ' · loading {n}'],
  samples: ['样本', 'Samples'],
  count: ['{n} 个', '{n}'],
  search: ['搜索', 'Search'],
  current: ['当前', 'current'],
  methods: ['方法', 'Methods'],
  earlier: ['前移', 'Move earlier'],
  later: ['后移', 'Move later'],
  layout: ['布局', 'Layout'],
  rowsSamples: ['行 = 样本', 'Rows = samples'],
  rowsMethods: ['行 = 方法', 'Rows = methods'],
  rowHeight: ['行高', 'Row height'],
  colWidth: ['列宽', 'Column width'],
  gap: ['间距', 'Gap'],
  padding: ['边距', 'Margin'],
  background: ['背景', 'Background'],
  white: ['白色', 'White'],
  transparent: ['透明', 'Transparent'],
  text: ['文字', 'Text'],
  methodLabels: ['方法名', 'Method names'],
  underEach: ['每张图下面', 'Under each image'],
  header: ['表头（只写一次）', 'Header (once)'],
  sampleLabels: ['样本名', 'Sample names'],
  fileName: ['文件名', 'File name'],
  font: ['字体', 'Font'],
  serif: ['Times（衬线）', 'Times (serif)'],
  sans: ['Arial（无衬线）', 'Arial (sans-serif)'],
  fontSize: ['字号', 'Font size'],
  metrics: ['指标', 'Metrics'],
  metricsOrder: ['按顺序显示在图下', 'shown under the images in this order'],
  best: ['最好', 'Best'],
  redBlue: ['红色最好，蓝色第二', 'Red best, blue second'],
  bold: ['加粗', 'Bold'],
  noHighlight: ['不标注', 'No highlight'],
  needDatasetMetrics: ['先在「数据集指标」里计算或导入 CSV。', 'Compute them or import a CSV in “Dataset metrics” first.'],
  needPanel: ['打开画质指标面板（I）后可显示指标。', 'Open the metrics panel (I) to show metrics.'],
  zoom: ['局部放大', 'Zoomed regions'],
  zoomHint: ['在右侧预览的图上拖动框选，拖动已有的框可以移动。每行最多 4 个。', 'Drag on an image in the preview to add a box; drag a box to move it. Up to 4 per row.'],
  position: ['位置', 'Position'],
  below: ['放在图下面', 'Below the image'],
  inset: ['放在图的角上', 'In a corner'],
  size: ['大小', 'Size'],
  lineWidth: ['线宽', 'Line width'],
  interpolation: ['插值', 'Interpolation'],
  nearest: ['最近邻（看清像素）', 'Nearest (shows pixels)'],
  smooth: ['平滑', 'Smooth'],
  deleteBox: ['删除这个框', 'Delete this box'],
  copyToRowsTip: ['把这一行的框复制到其他所有行（同一位置）', 'Copy this row’s boxes to every row (same position)'],
  copyToRows: ['应用到所有行', 'Apply to all rows'],
  formatsNote: [
    'PNG 适合直接用；SVG / PDF 的文字是矢量（PDF 内嵌字体，可直接放进 LaTeX）；PPTX 每张图、每个框、每段文字都是独立对象，可以自己再排。',
    'PNG is ready to use; SVG / PDF keep text as vectors (PDF embeds fonts, ready for LaTeX); in PPTX every image, box and label is a separate object you can rearrange.'
  ],
  pngScale: ['PNG 的像素倍数', 'PNG pixel scale'],
  pdfDesktop: ['PDF 需要桌面版', 'PDF needs the desktop app'],
  pngFiles: ['PNG 图片', 'PNG image'],
  exported: ['已导出：{path}', 'Exported: {path}'],
  failed: ['导出失败：{error}', 'Export failed: {error}']
} as const

export const videoMetrics = {
  title: ['视频指标', 'Video metrics'],
  open: ['整段视频…', 'Whole video…'],
  openTip: ['逐帧计算整段视频的指标，画出曲线', 'Measure every frame of the video and plot the curves'],
  run: ['计算', 'Compute'],
  rerun: ['重新计算', 'Recompute'],
  stop: ['停止', 'Stop'],
  exportCsv: ['导出 CSV', 'Export CSV'],
  stride: ['每 {n} 帧', 'Every {n} frames'],
  everyFrame: ['每一帧', 'Every frame'],
  strideTip: ['每隔几帧计算一次（长视频可以先粗看）', 'Measure every Nth frame (for a quick look at long videos)'],
  lpipsTip: ['LPIPS 比其他指标慢：4 核 CPU 上每帧每路约 0.15 秒 / 百万像素', 'LPIPS is slower than the other metrics: about 0.15 s per megapixel per frame and track on 4 cores'],
  progress: ['{done}/{total} 帧 · {w}×{h}', '{done}/{total} frames · {w}×{h}'],
  stale: ['素材、偏移或对齐已经改变，结果可能过时', 'Tracks, offsets or alignment changed since; the results may be out of date'],
  empty: ['点「计算」逐帧比较每一路和参考视频。', 'Click “Compute” to compare every track with the reference, frame by frame.'],
  needVideo: ['至少需要两路素材，并且其中有视频', 'Needs at least two tracks, including a video'],
  mean: ['平均', 'Mean'],
  worst: ['最差', 'Worst'],
  worstTip: ['跳到最差的那一帧', 'Jump to the worst frame'],
  clickToSeek: ['点击曲线跳到那一帧', 'Click the curve to jump to that frame'],
  noData: ['—', '—'],
  csvName: ['视频指标', 'video-metrics']
} as const

export const fit = {
  crop: ['对齐裁剪', 'Cropped'],
  cropTip: [
    '与参考尺寸相差几个像素：左上角对齐、像素一一对应，只比较两者都有的 {w}×{h} 区域（不缩放）',
    'A few pixels off the reference size: matched pixel for pixel from the top-left corner, comparing only the common {w}×{h} region (no resampling)'
  ],
  upscale: ['bicubic ×{k}', 'bicubic ×{k}'],
  upscaleTip: [
    '比参考小 {k} 倍：指标按 MATLAB bicubic（与 BasicSR 一致）上采样后，在 {w}×{h} 公共区域计算',
    '{k}× smaller than the reference: upsampled with MATLAB bicubic (as BasicSR) before measuring, on the common {w}×{h} region'
  ],
  scale: ['已缩放', 'Rescaled'],
  scaleTip: [
    '尺寸和参考不成比例，已缩放到参考尺寸比较，指标只能作参考',
    'Its size isn’t related to the reference’s, so it was rescaled to compare; treat the metrics as approximate'
  ],
  samples: ['（{n} 个样本）', ' ({n} samples)']
} as const
