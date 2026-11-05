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

- **画质指标**（I）：每一路相对参考路的 PSNR、SSIM（亮度，11×11 高斯窗口）、**LPIPS**（AlexNet，v0.1）、CIEDE2000 色差均值和 P95，以及每一路（含参考）的无参考指标 **NIQE**，在后台线程计算，基于当前的精确帧，每列最好的值加粗。可在画面上叠加 **SSIM 网格**，定位画质下降的区域。
- 指标和论文常用的实现一致（测试里逐一对照，见 `tests/fixtures/iqa`）：LPIPS 与官方 `lpips` 包相差 < 1e-6；NIQE 与 `pyiqa` 一致（pyiqa 自身在不同 CPU 上因 float32 舍入会有约 0.02 的差别）；数据集模式下的 PSNR / SSIM 与 BasicSR 的 `calculate_psnr` / `calculate_ssim` 一致（< 1e-9）。LPIPS 模型约 10 MB，随安装包提供，离线可用。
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

**画面自动对齐**

- 自动找出每一路相对参考图的**缩放、旋转、平移**：适用于裁切后放大的图、重新取景或轻微旋转的画面、加了黑边的视频、调过色的版本。对齐后各路都以参考画面为准显示，没有内容的区域显示为背景（差异模式下为斜纹）。
- 黑边（letterbox / pillarbox）会自动识别并排除在比较之外。
- 指标、像素检查、差异图、导出都按对齐后的画面计算；指标面板会显示实际参与比较的区域比例。
- 每一路可手动微调（缩放 %、旋转 °、水平 / 垂直偏移 px），按 **A** 快速对比对齐前后。对齐结果保存在项目里。
- 视频按当前帧计算，结果用于整段视频。
- 算法：图像金字塔上的 Harris 角点 → 带方向的归一化块描述子（对亮度、对比度变化不敏感）→ 双向最近邻匹配 → RANSAC 估计相似变换 → 同时估计增益和偏移的 Gauss–Newton 由粗到细精修。在 Worker 中运行，1024 px 分析尺寸下每一路约 1 秒，实测误差在 0.1 像素以内。

**数据集模式**（论文 / 算法对比）

- 导入多个文件夹，每个文件夹是一种方法（如 `GT/`、`RCAN/`、`EDSR/`），也可以只选它们的上级文件夹。文件按名称和参考文件夹配对：完全同名优先，其次按名称包含关系（`0801.png` ↔ `0801_x4_SR.png`、`0801x4.png`），有歧义的不配对。
- 导入前可以改方法名、调整列顺序、选择参考（自动识别 GT / HR / reference / 原图 等名称），并显示每种方法配对和未配对的数量。
- 顶部样本栏和 **[ / ]**（或 PageUp / PageDown）逐个样本切换，所有对比模式、指标、对齐都对当前样本生效；左侧「样本」页可以搜索，彩色圆点显示每个样本有哪些方法。相邻样本会预加载，对齐结果按样本分别保存。
- **数据集指标**：一键计算所有样本的 PSNR / SSIM（Y 通道或 RGB、可裁边，同 BasicSR）、LPIPS、NIQE、ΔE，按原始分辨率计算，可使用每个样本的对齐结果。按方法汇总平均值（最好加粗、第二好下划线），也可以按样本查看。
- **导入 CSV**：把自己评测脚本的结果（如 MUSIQ、FID、DISTS）导入进来，按方法名和文件名自动匹配；支持「样本, 方法, 指标…」「样本, 方法_指标…」「方法, 指标…」三种表格。导出 CSV，或一键复制 LaTeX（booktabs）表格。指标表保存在项目里。

**时间轴与项目**

- 多轨时间轴：拖动片段调整各路起点，吸附到帧、播放头和其他片段的边缘（按住 Shift 只吸附到帧）；点击或拖动刻度条定位；Ctrl/⌘ + 滚轮缩放。
- **快速对比**：直接拖入就开始，不需要建项目。状态会自动记下来，下次启动可以在开始页「恢复上次的快速对比」。
- **项目**（.vcsproj）：Ctrl/⌘ + S 保存为项目后，之后的修改自动保存（标题栏和项目按钮会显示保存状态）。项目保存文件路径（同时保存相对项目文件的路径，整个文件夹移动后仍能打开）、偏移、可见性、参考路、声音轨道、模式和视图设置、对齐结果，以及数据集（文件夹、方法名、顺序、当前样本、每个样本的对齐）。
- 文件或文件夹被移动后，打开项目会提示缺失，点「查找…」选择新位置即可按名称找回。开始页列出最近的项目；双击 .vcsproj 文件或拖进窗口也能打开。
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
| A | 开 / 关画面对齐（对比对齐前后） |
| P | 像素检查（取色 + 放大镜） |
| N | 文件信息面板 |
| C / Shift + C | 切换通道（RGB → R → G → B → Alpha → 亮度） |
| I | 画质指标面板 |
| B | 盲测：开始 → 揭晓 → 结束 |
| [ / ]，PageUp / PageDown | 数据集：上一个 / 下一个样本 |
| Ctrl/⌘ + O | 导入文件 |
| Ctrl/⌘ + Shift + D | 导入文件夹（数据集） |
| Ctrl/⌘ + V | 粘贴图片、文件或网址 |
| Ctrl/⌘ + S | 保存为项目（之后自动保存） |
| Ctrl/⌘ + Shift + S | 另存为 |
| Ctrl/⌘ + Shift + O | 打开项目 |
| Ctrl/⌘ + E | 导出 |
| ? | 显示全部快捷键 |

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

产物在 `release/<版本号>/` 目录下。

**指标模型和参考数值**：LPIPS 的 ONNX 模型（`resources/models/lpips_alex_v0.1.onnx`）、NIQE 参数和测试用的参考数值由 `scripts/iqa/generate_references.py` 用官方 PyTorch 实现生成（导出后会和 PyTorch 结果对比）。这个脚本在 GitHub Actions 的 **IQA assets** 工作流里运行，改动 `scripts/iqa/` 或 `tests/fixtures/iqa/*.png` 时自动执行并提交结果；已有模型默认不重新导出（`REEXPORT=1` 强制）。打包时模型和 onnxruntime 的 wasm 会放进安装包的 `resources/models`。

**发布新版本**：先把 `package.json` 的 `version` 改成新版本号，并写好 `.github/release-notes/v<版本号>.md`，合入 `main`。然后在 GitHub 的 Actions 页面运行 **Release builds**，分支选 `main`，在「release_tag」里填 `v<版本号>`。工作流会在 macOS 和 Windows 上打包，创建对应的标签，并发布附带安装包的 GitHub Release。release_tag 留空则只打包，安装包保存在这次运行的产物里。推送 `v*` 标签也会触发同样的发布流程。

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
    ipc.ts           对话框、文件夹扫描、导出
    projects.ts      项目读写（相对路径、找回移动的文件）、最近项目、上次会话、从系统打开 .vcsproj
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
      metrics.ts     PSNR / SSIM / CIEDE2000（在 Worker 中运行），以及 BasicSR 口径的 PSNR / SSIM
      iqa/           NIQE（移植自 pyiqa）、LPIPS（onnxruntime-web 运行导出的模型）、IQA Worker
      metricsTable.ts 数据集指标表：汇总、排名、CSV / LaTeX 导出、CSV 导入（有单元测试）
      batchMetrics.ts 对整个数据集批量计算
      inspect.ts     像素检查的坐标换算
      align.ts       自动对齐：特征点、匹配、RANSAC、Gauss–Newton 精修（有合成图测试）
      alignmath.ts   对齐变换（归一化仿射）与界面参数的换算
      aligner.ts     在 Worker 中运行对齐
      imagemeta.ts   PNG 文本块、生成参数解析（WebUI / ComfyUI / NovelAI）、直方图
      info.ts        读取 EXIF / ICC / XMP
      importing.ts   粘贴、网址导入
      color.ts       sRGB → Lab、CIEDE2000（与着色器一一对应）
      export.ts      截图和视频导出
      project.ts     项目保存和打开、自动保存、恢复会话、找回缺失文件
      dataset.ts     数据集：按文件名把各方法文件夹配对成样本（有单元测试）
      datasetRuntime.ts 数据集切换样本：加载、预加载、缓存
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

- 数据集指标目前只计算图片；视频数据集会跳过（视频指标后续再做）。LPIPS 在 WebAssembly 单线程中运行，约 0.3 秒 / 百万像素。

- 转码（ProRes、10 bit 以上等）会转成 8 bit 4:2:0 的近无损 H.264，像素有细微变化，界面上有标注。能重封装的格式不受影响。
- 网页版（`npm run dev:web`）没有 ffmpeg：只能打开浏览器能播放的格式，只有 MP4/MOV 能逐帧精确，其他格式的帧率是播放时测出来的（30 和 29.97 可能分不清）。保存项目、导出视频、代理播放只在桌面版提供。
- 没有颜色标签的视频，Chromium 会按分辨率猜测色彩矩阵：标清按 BT.601，高清按 BT.709。所以一个 540p 和一个 1080p 的未标记文件做差异对比时，纯色区域也会显示出色差。这是真实的显示差异，素材标签会提示「无色彩标签」。
- 可变帧率素材按平均帧率步进。
- 自动对齐只估计相似变换（缩放、旋转、平移），不处理透视变化或镜头畸变；视频只用一帧计算，整段视频用同一个变换，镜头运动不同的两段视频需要手动处理。纹理很少的画面（纯色、大面积天空）可能找不到足够的特征点，可以手动微调。
- 图片按 8 bit 显示和计算指标（16 bit 源文件转换时保留 16 bit，但浏览器渲染为 8 bit）；带嵌入 ICC 配置文件的图片会由 Chromium 转换到 sRGB 显示。
- 读取元数据时只读取文件开头 4 MB，写在文件末尾的 EXIF/文本块（少见）读不到。
- 界面图标来自 [Lucide](https://lucide.dev)（ISC 授权）；HEIC 解码用的 libheif（`heic-convert`）是 LGPL-3.0 授权。
- 内置的 ffmpeg 来自 `ffmpeg-static`，是 GPL 授权的版本。公开分发安装包时需要遵守 GPL 的要求（例如提供 ffmpeg 的源码获取方式）。

## 路线图

- 文档 / 3D 对比、素材库、自动更新
- 对齐的后续：透视（单应性）变换、逐帧跟踪（镜头运动不同的视频）
- 音频相关（自动对齐 Auto-sync、音频对比）暂缓
