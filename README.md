# VisualCompare Studio

跨平台（Windows / macOS）桌面端图片、视频对比工具，支持 **2–16 路**同时对比。

**对比模式**

- **网格**：N 路自动排布，也可固定列数
- **并排**：N 路排成一行
- **滑块**：两路之间拖动分割线对比。正好 2 路时直接可用；N 路时 **Ctrl/⌘ + 点击任意两格**，进入这两路的滑块对比，Esc 返回
- **差异**：以「参考」轨道为基准，其余每一路显示 CIEDE2000 感知色差（或绝对 RGB 差）热力图，可调放大倍数、阈值和不透明度

所有视图共用一套缩放和平移：在任意一格滚轮缩放或拖动，所有格子会对准同一位置。分辨率不同的素材（比如 120p 对 1080p）会对齐到同一画面区域；放大到一个源像素占 2 个以上屏幕像素时，自动切换为硬边像素显示。

**逐帧精确**

- 导入时由内置 ffmpeg 识别格式：MP4/MOV 直接使用；WebM、MKV 等容器把视频流原样复制进 MP4（**像素不变**）；ProRes、VP8、10 bit 以上或带旋转的素材转为近无损 H.264（界面上会标注「已转码」）。
- 暂停、步进、拖动时间轴时，每一路都用 WebCodecs 从原始文件**精确解码**当前帧（正确处理 B 帧和关键帧），底栏显示「帧精确」。帧率直接从文件读取。
- 播放时以领头视频为时钟同步所有轨道，各路误差在半帧以内。

**分析**

- **画质指标**（I）：每一路相对参考路的 PSNR、SSIM（亮度，11×11 高斯窗口）、CIEDE2000 色差均值和 P95，在后台线程计算，基于当前的精确帧。可在画面上叠加 **SSIM 网格**，定位画质下降的区域。
- **盲测**（B）：打乱顺序并隐藏文件名、分辨率和缩略图，评估后再揭晓。
- 素材标签会提示编码、色彩标签缺失、是否重封装或转码。

**图片对比**

- 导入方式：拖入、选择文件、**Ctrl/⌘ + V 粘贴**（截图、复制的图片或网址）、**从网址导入**。
- 格式：PNG、JPEG、WebP、GIF、AVIF、SVG 直接显示；**HEIC/HEIF、TIFF、EXR、PSD、JPEG 2000、DPX、QOI、HDR、TGA** 等由内置 ffmpeg / libheif 无损转为 PNG（16 bit 保留，EXR 等线性格式转换到 sRGB）。
- **透明通道**：透明区域显示棋盘格（可改为黑色或白色背景）。
- **通道查看**（C）：RGB、R、G、B、Alpha、亮度；差异模式下会只比较所选通道。
- **像素检查**（P）：悬停时每一路都定位到同一图像位置（按各自分辨率换算），显示坐标、RGBA、HEX 和与参考像素的 CIEDE2000 色差，并给每格显示同步放大镜。
- **文件信息**（N）：格式、尺寸、位深、ICC 配置文件、相机 EXIF，以及 AI 生图的**生成参数**（Stable Diffusion WebUI / Forge、ComfyUI、NovelAI 写在 PNG 或 EXIF 里的提示词、种子、采样器、模型等），与参考图不同的参数会高亮；每张图附 RGB/亮度直方图和暗部/高光裁切比例。
- **原始分辨率导出**：截图和视频都可以按素材原始尺寸 1:1 拼接输出，不受窗口大小和缩放影响。

**时间轴与项目**

- 多轨时间轴：拖动片段调整各路起点，吸附到帧、播放头和其他片段的边缘（按住 Shift 只吸附到帧）；点击或拖动刻度条定位；Ctrl/⌘ + 滚轮缩放。
- 项目文件（.vcsproj）保存文件路径、偏移、可见性、参考路、声音轨道、模式和视图设置。
- 导出：PNG 截图，或按当前布局逐帧精确渲染的 MP4 视频（可带标签和声音）。
- 同时播放较多视频时，可一键生成 540p 代理文件流畅播放；暂停时仍显示原片的精确帧。

## 快捷键

| 按键 | 功能 |
|---|---|
| 空格 / K | 播放 / 暂停 |
| ← / → | 上一帧 / 下一帧 |
| Shift + ← / → | 后退 / 前进 1 秒 |
| J / L | 减速 / 加速（L 在暂停时开始播放） |
| Home / End | 跳到开头 / 结尾 |
| G / S / V / D | 网格 / 并排 / 滑块 / 差异 |
| 滚轮、拖动 | 同步缩放、平移 |
| 0 / 1 | 适应窗口 / 1:1 像素 |
| + / - | 放大 / 缩小 |
| 双击某格 | 放大这一格，再次双击返回 |
| Ctrl/⌘ + 点击两格 | 这两路进入滑块对比 |
| Esc | 返回上一层（退出放大或滑块配对） |
| M | 静音 |
| P | 像素检查（取色 + 放大镜） |
| N | 文件信息面板 |
| C / Shift + C | 切换通道（RGB → R → G → B → Alpha → 亮度） |
| I | 画质指标面板 |
| B | 盲测：开始 → 揭晓 → 结束 |
| Ctrl/⌘ + O | 导入文件 |
| Ctrl/⌘ + V | 粘贴图片、文件或网址 |
| Ctrl/⌘ + S | 保存项目 |
| Ctrl/⌘ + Shift + O | 打开项目 |
| Ctrl/⌘ + E | 导出 |

## 开发

需要 Node.js 22 或更高版本。

```bash
npm install
```

```bash
npm run dev          # 启动 Electron 开发模式（热更新）
```

```bash
npm run dev:web      # 只在浏览器里跑界面，不启动 Electron
```

```bash
npm test             # 单元测试（vitest）
```

```bash
npm run typecheck    # 类型检查
```

设置环境变量 `VCS_DEBUG=1` 后启动，会把内部状态挂到 `window.__vcs` 上，方便在开发者工具或自动化测试里查看。网页版用 `?debug` 参数，效果相同。

## 打包

```bash
npm run dist:mac     # macOS 安装包（dmg，arm64 和 x64 各一个），需在 Mac 上运行
```

```bash
npm run dist:win     # Windows 安装包（nsis，x64；Windows on ARM 通过模拟运行）
```

两个 Mac 安装包分别打包对应架构的 ffmpeg：`dist:mac` 先打 arm64，再用 `scripts/fetch-ffmpeg.mjs` 换成 x64 的 ffmpeg 打 x64，最后恢复本机版本。

产物在 `release/<版本号>/` 目录下。也可以在 GitHub Actions 里手动运行 **Release builds** 工作流，或者推送 `v*` 标签，自动在 macOS 和 Windows 上分别打包。

**代码签名（可选，未配置时生成未签名安装包）**

- macOS：在仓库 Secrets 里配置 `CSC_LINK`、`CSC_KEY_PASSWORD`（Developer ID 证书），以及 `APPLE_ID`、`APPLE_APP_SPECIFIC_PASSWORD`、`APPLE_TEAM_ID`，再把 `electron-builder.yml` 里的 `notarize` 改为 `true`。未签名的版本首次打开时需要右键 →「打开」。
- Windows：配置 `CSC_LINK`、`CSC_KEY_PASSWORD`（代码签名证书）。未签名的版本安装时会弹出 SmartScreen 提示。

## 架构

```
src/
  main/            Electron 主进程
    probe.ts         解析 ffmpeg 输出、决定直用 / 重封装 / 转码（有单元测试）
    ffmpeg.ts        调用内置 ffmpeg，进度上报
    media-service.ts 准备素材、缓存、vcs-media:// 协议（支持 Range，只开放用户打开的文件）
    export.ts        把渲染好的帧送进 ffmpeg 编码成 MP4
    ipc.ts           对话框、项目文件、导出
  preload/         contextBridge 接口（类型定义在 src/shared）
  shared/          主进程和渲染进程共用的类型
  renderer/src/
    core/          纯逻辑模块，大多有单元测试
      modes.ts       模式可用性规则、N 路格子生成、盲测顺序
      layout.ts      自动网格
      view.ts        共享相机（缩放、平移、1:1）
      time.ts        帧对齐的跳转、步进、时间码
      frametable.ts  帧表：显示顺序、B 帧解码范围、帧查找
      exact.ts       WebCodecs 精确解码：随机访问（暂停时）和顺序读取（导出时）
      exactframes.ts 暂停时用精确帧替换 <video> 画面
      playback.ts    N 路同步播放（支持时间轴偏移和代理）
      metrics.ts     PSNR / SSIM / CIEDE2000（在 Worker 中运行）
      inspect.ts     像素检查的坐标换算
      imagemeta.ts   PNG 文本块、生成参数解析（WebUI / ComfyUI / NovelAI）、直方图
      info.ts        读取 EXIF / ICC / XMP
      importing.ts   粘贴、网址导入
      color.ts       sRGB → Lab、CIEDE2000（与着色器一一对应）
      export.ts      截图和视频导出
      project.ts     项目保存和打开
      media.ts       导入（桌面版走 ffmpeg，网页版走浏览器）
    gl/            一个 WebGL2 画布，按格子分区绘制所有内容
    components/    React 界面
tests/             vitest 单元测试
```

几个关键设计：

- **暂停时显示精确帧**：`<video>` 跳转只能做到「差不多」，所以暂停时每一路改用 WebCodecs 从关键帧开始解码到目标帧，结果缓存，向前步进几乎不用等。
- **只解析不加载**：mp4box 只读取文件的帧索引，视频数据按需从磁盘读取，几 GB 的文件也不会全部读进内存。
- **所有格子共用一个 WebGL2 画布**，每格用 scissor 裁出自己的区域，避开浏览器对 WebGL 上下文数量的上限（约 16 个）。
- **同步播放以「领头视频」为时钟**：覆盖当前时间、结束最晚的那一路领头，其余各路跟随（漂移小时微调速率，漂移大时直接跳转）。所有片段都不覆盖当前时间时，改用系统时钟。
- **导出逐帧精确**：每一路用顺序解码器按显示顺序输出帧，渲染后送进 ffmpeg。
- **安全**：渲染进程沙箱化、生产构建启用严格 CSP；`vcs-media://` 只提供用户打开过的文件和缓存文件。

缓存的重封装、转码和代理文件放在用户数据目录的 `media-cache` 下，7 天未使用会自动清理。

## 已知限制

- 转码（ProRes、10 bit 以上等）会转成 8 bit 4:2:0 的近无损 H.264，像素有细微变化，界面上有标注。能重封装的格式不受影响。
- 网页版（`npm run dev:web`）没有 ffmpeg：只能打开浏览器能播放的格式，只有 MP4/MOV 能逐帧精确，其他格式的帧率是播放时测出来的（30 和 29.97 可能分不清）。保存项目、导出视频、代理播放只在桌面版提供。
- 没有颜色标签的视频，Chromium 会按分辨率猜测色彩矩阵：标清按 BT.601，高清按 BT.709。所以一个 540p 和一个 1080p 的未标记文件做差异对比时，纯色区域也会显示出色差。这是真实的显示差异，素材标签会提示「无色彩标签」。
- 可变帧率素材按平均帧率步进。
- 图片按 8 bit 显示和计算指标（16 bit 源文件转换时保留 16 bit，但浏览器渲染为 8 bit）；带嵌入 ICC 配置文件的图片会由 Chromium 转换到 sRGB 显示。
- 读取元数据时只读取文件开头 4 MB，写在文件末尾的 EXIF/文本块（少见）读不到。
- 内置的 ffmpeg 来自 `ffmpeg-static`，是 GPL 授权的版本。公开分发安装包时需要遵守 GPL 的要求（例如提供 ffmpeg 的源码获取方式）。

## 路线图

- 画面自动对齐（Align）、文档 / 3D 对比、素材库、自动更新
- 音频相关（自动对齐 Auto-sync、音频对比）暂缓
