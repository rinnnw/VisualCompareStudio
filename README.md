# VisualCompare Studio

跨平台（Windows / macOS）桌面端图片、视频对比工具，支持 **2–16 路**同时对比。

- **网格**：N 路自动排布，也可固定列数
- **并排**：N 路排成一行
- **滑块**：两路之间拖动分割线对比。正好 2 路时直接可用；N 路时 **Ctrl/⌘ + 点击任意两格**，进入这两路的滑块对比，Esc 返回
- **差异**：以「参考」轨道为基准，其余每一路显示 CIEDE2000 感知色差（或绝对 RGB 差）热力图，可调放大倍数、阈值和不透明度

所有视图共用一套缩放和平移：在任意一格滚轮缩放或拖动，所有格子会对准同一位置。分辨率不同的素材（比如 120p 对 1080p）会对齐到同一画面区域；放大到一个源像素占 2 个以上屏幕像素时，自动切换为硬边像素显示，方便逐像素查看。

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
| Ctrl/⌘ + O | 导入文件 |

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
npm run dist:mac     # macOS 安装包（dmg，arm64 + x64），需在 Mac 上运行
```

```bash
npm run dist:win     # Windows 安装包（nsis，x64 + arm64），需在 Windows 上运行
```

产物在 `release/<版本号>/` 目录下。也可以在 GitHub Actions 里手动运行 **Release builds** 工作流，或者推送 `v*` 标签，自动在 macOS 和 Windows 上分别打包。

**代码签名（可选，未配置时生成未签名安装包）**

- macOS：在仓库 Secrets 里配置 `CSC_LINK`、`CSC_KEY_PASSWORD`（Developer ID 证书），以及 `APPLE_ID`、`APPLE_APP_SPECIFIC_PASSWORD`、`APPLE_TEAM_ID`，再把 `electron-builder.yml` 里的 `notarize` 改为 `true`。未签名的版本首次打开时需要右键 →「打开」。
- Windows：配置 `CSC_LINK`、`CSC_KEY_PASSWORD`（代码签名证书）。未签名的版本安装时会弹出 SmartScreen 提示。

## 架构

```
src/
  main/            Electron 主进程（窗口、安全设置、软件 WebGL 兜底）
  preload/         最小化的 contextBridge 接口
  renderer/src/
    core/          纯逻辑模块，有单元测试
      modes.ts       模式可用性规则、N 路格子生成
      layout.ts      自动网格（让每格画面尽量大）
      view.ts        共享相机（缩放、平移、1:1）
      time.ts        帧对齐的跳转、步进、时间码、帧率估计
      color.ts       sRGB → Lab、CIEDE2000（与着色器一一对应）
      playback.ts    N 路视频同步引擎
      media.ts       导入、帧率测量、缩略图
    gl/            一个 WebGL2 画布，按格子分区绘制所有内容
    components/    React 界面
tests/             vitest 单元测试（包括 CIEDE2000 标准测试数据）
```

几个关键设计：

- **所有格子共用一个 WebGL2 画布**，每格用 scissor 裁出自己的区域。浏览器对同时存在的 WebGL 上下文数量有上限（约 16 个），每格一个画布的做法在 N 路时会出问题。
- **同步播放以「领头视频」为时钟**。领头的是最长的那一路，其余各路跟随它：漂移小时微调 `playbackRate` 追上，漂移大时直接跳转。这样启动延迟、缓冲或解码跟不上，都只会让所有轨道一起变慢，不会把各路拉开。
- **暂停或步进时跳到帧中点**，避免浮点误差导致显示成上一帧。
- **差异着色器和 `core/color.ts` 一一对应**，后者用 Sharma 2005 的 CIEDE2000 标准数据做了单元测试。

## 已知限制（P1）

- 视频解码依赖 Chromium 内置解码器：H.264、HEVC（需硬件支持）、VP8/VP9、AV1 都可以；ProRes 等格式会提示无法解码，P2 将通过 ffmpeg 转码支持。
- 帧率是导入时短暂播放测出来的，常见帧率会自动对齐（23.976、25、29.97 等）。可变帧率素材的步进可能不准，P2 改用 WebCodecs 加容器解析，做到逐帧精确。
- 没有颜色标签的视频，Chromium 会按分辨率猜测色彩矩阵：标清按 BT.601，高清按 BT.709。所以一个 540p 和一个 1080p 的未标记文件做差异对比时，纯色区域也会显示出色差。这是真实的显示差异，不是对比工具的问题。

## 路线图

- **P2**：WebCodecs 逐帧精确解码与帧缓存、多轨时间线、PSNR/SSIM 指标、盲测、项目保存、导出截图和视频、ffmpeg 代理文件和转码
- **P3**：音频自动对齐（Auto-sync）、画面自动对齐（Align）、音频/文档/3D 对比、素材库、自动更新
