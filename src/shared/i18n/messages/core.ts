import { s, type Params as P } from '../core'

export const alignErrors = {
  fewFeatures: ['画面纹理太少，找不到足够的特征点', 'Too little texture to find enough feature points'],
  noMatch: ['两张图的内容对应不上', 'The two pictures’ content doesn’t match'],
  lowSimilarity: ['对齐后相似度太低，结果不可靠', 'Similarity after alignment is too low to trust'],
  readFailed: ['读取画面失败', 'Could not read the picture'],
  failed: ['对齐失败', 'Alignment failed']
} as const

export const files = {
  screenshotName: ['对比截图-{stamp}.png', 'comparison-{stamp}.png'],
  videoName: ['对比-{stamp}.mp4', 'comparison-{stamp}.mp4'],
  pngImage: ['PNG 图片', 'PNG image'],
  mp4Video: ['MP4 视频', 'MP4 video'],
  pasted: ['粘贴-{stamp}', 'pasted-{stamp}'],
  project: ['项目', 'project'],
  projectSuffix: ['-对比', '-comparison'],
  projectFilter: ['VisualCompare 项目', 'VisualCompare project'],
  pickFolders: ['选择方法文件夹（每个方法一个文件夹，可多选）', 'Choose method folders (one folder per method; select several)'],
  videoDesktop: ['导出视频需要桌面版', 'Exporting video needs the desktop app']
} as const

export const info = {
  camera: ['相机', 'Camera'],
  lens: ['镜头', 'Lens'],
  shutter: ['快门', 'Shutter'],
  aperture: ['光圈', 'Aperture'],
  iso: ['ISO', 'ISO'],
  focal: ['焦距', 'Focal length'],
  taken: ['拍摄时间', 'Taken']
} as const

export const importing = {
  importing: ['正在导入 {n} 个文件…', (p: P) => `Importing ${p.n} file${s(p.n)}…`],
  corsHint: ['{msg}（网页版受跨域限制，桌面版可直接下载）', '{msg} (the web version is limited by CORS; the desktop app can download it)'],
  clipboardDenied: ['无法读取剪贴板，请直接按 Ctrl/⌘ + V', 'Can’t read the clipboard; press Ctrl/⌘ + V instead'],
  clipboardEmpty: ['剪贴板里没有图片、文件或网址', 'The clipboard has no images, files or URLs'],
  datasetDesktop: ['数据集模式需要桌面版', 'Dataset mode needs the desktop app'],
  noMediaInFolders: ['这些文件夹里没有找到图片或视频', 'No images or videos were found in these folders'],
  unsupported: ['不支持的文件类型', 'Unsupported file type'],
  cannotDecode: ['{name}：无法解码', '{name}: can’t be decoded'],
  cannotDecodeWeb: [
    '{name}：无法解码（桌面版会用 ffmpeg 自动转码，网页版只支持浏览器能播放的格式）',
    '{name}: can’t be decoded (the desktop app converts it with ffmpeg; the web version only plays formats the browser supports)'
  ],
  timeout: ['{name}：加载超时', '{name}: loading timed out'],
  error: ['{name}：{msg}', '{name}: {msg}'],
  notFound: ['找不到文件', 'File not found'],
  noSize: ['无法读取文件大小', 'Can’t read the file size'],
  readFailed: ['读取失败 {status}', 'Read failed ({status})'],
  proxyDesktop: ['代理播放需要桌面版', 'Proxy playback needs the desktop app'],
  proxyFailed: ['以下文件无法生成代理：{list}', 'Couldn’t create proxies for: {list}'],
  lpipsDesktop: ['LPIPS 需要桌面版', 'LPIPS needs the desktop app'],
  lpipsNotLoaded: ['LPIPS 模型未加载', 'The LPIPS model isn’t loaded']
} as const

export const csv = {
  tooShort: ['CSV 至少需要表头和一行数据', 'The CSV needs a header and at least one row'],
  noMatch: ['没有找到能匹配的数值列：请确认方法名和数据集里的方法名一致', 'No matching numeric columns: check that the method names match the dataset’s']
} as const

export const project = {
  someFailed: ['部分文件无法打开：\n{list}', 'Some files couldn’t be opened:\n{list}'],
  desktopOnly: ['项目需要桌面版（网页版读不到文件在磁盘上的位置）', 'Projects need the desktop app (the web version can’t see where files are on disk)'],
  nothingToSave: ['还没有素材，无需保存', 'Nothing to save yet'],
  saveFailed: ['保存失败：{error}', 'Saving failed: {error}'],
  saved: ['项目已保存：{path}\n之后的修改会自动保存', 'Project saved: {path}\nChanges are saved automatically from now on'],
  notSaved: ['\n未保存（不在磁盘上）：{list}', '\nNot saved (not on disk): {list}'],
  openFailed: ['无法打开项目：{error}', 'Couldn’t open the project: {error}'],
  openedMissing: ['已打开项目，{n} 个文件或文件夹找不到', (p: P) => `Project opened; ${p.n} file${s(p.n)} or folder${s(p.n)} not found`],
  opened: ['已打开项目：{name}', 'Opened project: {name}'],
  relinkNone: ['这个文件夹里没有找到缺失的文件', 'None of the missing files are in this folder'],
  relinkSome: ['已找到 {n} 个，还缺 {left} 个', 'Found {n}; {left} still missing'],
  relinkAll: ['已找到 {n} 个，全部恢复', 'Found {n}; everything is back'],
  recentDataset: ['数据集 · {n} 种方法', (p: P) => `Dataset · ${p.n} method${s(p.n)}`],
  recentTracks: ['{n} 路素材', (p: P) => `${p.n} track${s(p.n)}`],
  notProject: ['不是 VisualCompare 项目文件', 'Not a VisualCompare project file']
} as const

export const main = {
  noFfmpeg: ['当前平台没有可用的 ffmpeg', 'No ffmpeg is available for this platform'],
  unknownError: ['未知错误', 'unknown error'],
  cannotRead: ['无法读取文件：{reason}', 'Can’t read the file: {reason}'],
  cancelled: ['已取消', 'Cancelled'],
  ffmpegExit: ['ffmpeg 退出码 {code}', 'ffmpeg exited with code {code}'],
  noVideo: ['文件中没有视频或图像', 'The file has no video or image'],
  remuxing: ['封装 {name}', 'Remuxing {name}'],
  transcoding: ['转码 {name}', 'Transcoding {name}'],
  proxying: ['生成代理 {name}', 'Creating proxy {name}'],
  onlyHttp: ['只支持 http / https 网址', 'Only http / https URLs are supported'],
  downloadFailed: ['下载失败：HTTP {status}', 'Download failed: HTTP {status}'],
  tooLarge: ['文件太大（超过 4 GB）', 'The file is too large (over 4 GB)'],
  downloading: ['下载 {name}', 'Downloading {name}'],
  exportEnded: ['导出已结束', 'The export has ended'],
  frameSize: ['帧大小不匹配：{got} ≠ {want}', 'Frame size mismatch: {got} ≠ {want}']
} as const
