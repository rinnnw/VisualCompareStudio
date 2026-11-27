import { s, type Params as P } from '../core'

export const info = {
  plan: {
    browser: ['浏览器直接打开', 'Opened directly'],
    direct: ['原文件', 'Original file'],
    remux: ['重封装（像素不变）', 'Remuxed (pixels unchanged)'],
    transcode: ['转码为近无损 H.264', 'Transcoded to near-lossless H.264'],
    convert: ['无损转换为 PNG', 'Converted losslessly to PNG']
  },
  video: ['视频', 'Video'],
  image: ['图片', 'Image'],
  meanLuma: ['平均亮度 {v}', 'Mean luma {v}'],
  clippedLow: ['暗部裁切 {v}%', 'Clipped shadows {v}%'],
  clippedHigh: ['高光裁切 {v}%', 'Clipped highlights {v}%'],
  format: ['格式', 'Format'],
  size: ['尺寸', 'Size'],
  file: ['文件', 'File'],
  depth: ['位深', 'Bit depth'],
  depthValue: ['{n} bit / 通道', '{n} bits / channel'],
  duration: ['时长', 'Duration'],
  color: ['色彩', 'Colour'],
  srgbNoProfile: ['sRGB（未嵌入配置文件）', 'sRGB (no embedded profile)'],
  untagged: ['未标注', 'Untagged'],
  processing: ['处理', 'Processing'],
  software: ['软件', 'Software'],
  hiddenBlind: ['（盲测中，已隐藏）', '(hidden during the blind test)'],
  generation: ['生成参数', 'Generation parameters'],
  copyRaw: ['复制原始参数', 'Copy the raw parameters'],
  expand: ['点击展开 / 收起', 'Click to expand / collapse'],
  negative: ['反向：', 'Negative: '],
  refValue: ['参考：{v}', 'Reference: {v}'],
  none: ['无', 'none'],
  histogramPending: ['直方图计算中…', 'Computing histogram…'],
  title: ['文件信息', 'File info'],
  noTracks: ['没有显示中的素材。', 'No tracks are shown.']
} as const

export const exporter = {
  screenshotSaved: ['截图已保存：{path}', 'Screenshot saved: {path}'],
  videoSaved: ['视频已导出：{path}', 'Video exported: {path}'],
  title: ['导出', 'Export'],
  videoDesktop: ['导出视频需要桌面版', 'Exporting video needs the desktop app'],
  noVideo: ['没有视频', 'No video'],
  video: ['视频 MP4', 'Video MP4'],
  screenshot: ['截图 PNG', 'Screenshot PNG'],
  resolution: ['分辨率', 'Resolution'],
  videoNote: [
    '按当前对比模式和布局逐帧渲染，共 {frames} 帧 · {fps} fps · H.264。每一帧都从原始文件精确解码；',
    (p: P) => `Rendered frame by frame in the current mode and layout: ${p.frames} frame${s(p.frames)} · ${p.fps} fps · H.264. Every frame is decoded exactly from the original files; `
  ],
  withAudio: ['包含当前选中轨道的声音。', 'the selected track’s audio is included.'],
  noAudio: ['不含声音。', 'no audio.'],
  currentView: ['当前画面', 'Current view'],
  native: ['原始分辨率', 'Native resolution'],
  nativeNote: [
    '按当前布局拼接完整图像，每格按最大素材的原始尺寸 1:1 输出（{size}），不受缩放和窗口大小影响。',
    'The whole layout at 1:1, each cell at the largest source’s native size ({size}), regardless of zoom and window size.'
  ],
  viewNote: ['保存查看器当前看到的画面（屏幕分辨率，包含当前的缩放和平移）。', 'Saves what the viewer shows now (screen resolution, with the current zoom and pan).'],
  labels: ['画面上显示轨道标签和文件名', 'Show track labels and file names on the picture'],
  failed: ['导出失败：{error}', 'Export failed: {error}'],
  export: ['导出', 'Export'],
  nativeSize: ['原始分辨率（{w}×{h}）', 'Native ({w}×{h})'],
  windowSize: ['当前窗口（{w}×{h}）', 'Window ({w}×{h})']
} as const

export const groups = {
  title: ['图片分组', 'Image groups'],
  intro: [
    '每一行是一组（同一场景下各方法的结果），每一列是一种方法。新加入的图片会按文件名或所在文件夹名自动归到对应的列，每个格子都可以手动改。指标以每组里「参考」列的图片为准。',
    'Each row is a group (the results of every method on one scene), each column a method. New pictures go to the column their file or folder name mentions; you can change any cell by hand. Metrics use the picture in each group’s reference column.'
  ],
  group: ['组', 'Group'],
  groupN: ['组 {n}', 'Group {n}'],
  columnN: ['方法 {n}', 'Method {n}'],
  addGroup: ['添加一组…', 'Add a group…'],
  addGroupTip: ['选择同一场景的几张图片作为新的一组，也可以直接把图片拖进来', 'Pick the pictures of one scene as a new group, or drop them here'],
  addFiles: ['向这一组添加图片', 'Add pictures to this group'],
  addColumn: ['添加一列', 'Add a column'],
  none: ['（无）', '(none)'],
  asReference: ['设为参考列', 'Use as the reference'],
  moveLeft: ['左移', 'Move left'],
  moveRight: ['右移', 'Move right'],
  empty: ['还没有分组。点「添加一组…」选择图片，或把图片拖到这里。', 'No groups yet. Click “Add a group…” to pick pictures, or drop them here.'],
  dropNew: ['松开，添加为新的一组', 'Drop to add a new group'],
  summary: ['{groups} 组 × {columns} 种方法', (p: P) => `${p.groups} group${s(p.groups)} × ${p.columns} method${s(p.columns)}`],
  noReference: ['{n} 组没有参考图，这些组无法计算 PSNR / SSIM 等指标', (p: P) => `${p.n} group${s(p.n)} without a reference picture; PSNR / SSIM can’t be computed for ${p.n === 1 ? 'it' : 'them'}`],
  unused: ['{n} 张图片没有放进任何一列', (p: P) => `${p.n} picture${s(p.n)} not in any column`],
  tooMany: ['最多 {max} 种方法，请删掉一些列', 'Up to {max} methods; remove some columns'],
  apply: ['完成', 'Done']
} as const

export const datasetDialog = {
  title: ['导入数据集', 'Import dataset'],
  intro1: ['每个文件夹是一种方法，按文件名与', 'Each folder is one method; files are paired by name with the '],
  intro2: ['参考', 'reference'],
  intro3: ['文件夹配对（如 {a} 与 {b}）。', ' folder (e.g. {a} and {b}).'],
  intro4: ['列的顺序就是对比和导出时的顺序。', ' The order here is the order in comparisons and exports.'],
  methodName: ['方法名', 'Method'],
  files: ['文件', 'Files'],
  matched: ['已配对', 'Matched'],
  unmatched: ['未配对', 'Unmatched'],
  asReference: ['{name} 作为参考', '{name} as the reference'],
  addFolders: ['添加文件夹', 'Add folders'],
  tooMany: ['最多 {max} 种方法，请移除一些文件夹', 'Up to {max} methods; remove some folders'],
  summary: ['{samples} 个样本 × {methods} 种方法', (p: P) => `${p.samples} sample${s(p.samples)} × ${p.methods} method${s(p.methods)}`],
  incomplete: ['（{n} 个样本缺少部分方法）', (p: P) => ` (${p.n} sample${s(p.n)} missing some methods)`]
} as const
