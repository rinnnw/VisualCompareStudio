/** The in-app guide (components/GuideDialog.tsx): one section per task, a few steps each. */
export const guide = {
  title: ['使用教程', 'Guide'],
  open: ['使用教程', 'Guide'],
  openTip: ['按任务分步介绍主要功能', 'Step-by-step introduction to the main features'],
  intro: ['按你想做的事情选择一个主题。每一步都可以在应用里直接照着做。', 'Pick what you want to do. Every step can be followed right in the app.'],
  shortcuts: ['查看全部快捷键', 'All keyboard shortcuts'],
  quick: {
    title: ['快速对比图片', 'Compare pictures'],
    s1: ['把图片或视频拖进窗口，或按 Ctrl/⌘+O 选择文件；也可以 Ctrl/⌘+V 粘贴图片或链接。不需要先建项目。', 'Drop pictures or videos on the window, or press Ctrl/⌘+O; Ctrl/⌘+V pastes a picture or a link. No project needed.'],
    s2: ['在顶部切换对比方式：网格（G）、并排（S）、滑块（V，两路时）、差异（D，相对参考的色差热力图）。', 'Switch the comparison at the top: grid (G), side by side (S), slider (V, with two tracks) and difference (D, a colour-difference heatmap against the reference).'],
    s3: ['滚轮缩放、拖动平移，所有画面同步；0 适应窗口，1 为 1:1 像素。双击一格单独放大，Esc 返回。', 'Wheel to zoom and drag to pan, in sync everywhere; 0 fits, 1 shows pixels 1:1. Double-click a cell to maximise it, Esc goes back.'],
    s4: ['点星标设定参考。按 P 看鼠标处每一路的像素值和色差，按 C 单独看某个通道。', 'Star a track to make it the reference. P shows the pixel values and colour difference under the pointer in every track; C isolates a channel.'],
    s5: ['按 N 打开信息面板：格式、色彩、EXIF、AI 生成参数（与参考不同的会高亮）和直方图。', 'N opens the info panel: format, colour, EXIF, AI generation parameters (differences from the reference highlighted) and histograms.'],
    action: ['选择文件', 'Choose files']
  },
  video: {
    title: ['对比视频', 'Compare videos'],
    s1: ['导入多个视频后会同步播放：空格播放 / 暂停，← → 逐帧，Shift+← → 前后 1 秒，J / L 变速。', 'Several videos play in sync: Space plays / pauses, ← → step frames, Shift+← → jump a second, J / L change speed.'],
    s2: ['暂停时显示逐帧精确解码的画面（底部显示「帧精确」），适合逐帧比较细节。', 'When paused, the exactly decoded frame is shown (“Frame-exact” at the bottom), so details can be compared frame by frame.'],
    s3: ['片段起点不一致时，在时间轴上拖动片段对齐，会吸附到帧、播放头和其他片段。', 'If clips start at different moments, drag them on the timeline; they snap to frames, the playhead and other clips.'],
    s4: ['同时播放很多路时，可以一键生成 540p 代理文件流畅播放；暂停时仍显示原片。', 'With many videos playing, create 540p proxies in one click; paused frames still come from the originals.'],
    s5: ['Ctrl/⌘+E 把当前布局导出为视频或截图。', 'Ctrl/⌘+E exports the current layout as a video or a screenshot.']
  },
  align: {
    title: ['对齐画面', 'Align pictures'],
    s1: ['画面有裁剪、缩放或轻微旋转时，按 A 打开对齐面板，「自动对齐全部」把每一路对齐到参考。', 'When pictures are cropped, scaled or slightly rotated, press A and “Auto-align all” to bring every track onto the reference.'],
    s2: ['对齐后，查看、指标和导出都在参考的画面坐标里进行；没有覆盖到的区域不参与计算。', 'After that, viewing, metrics and export all happen in the reference’s frame; uncovered areas are left out of the metrics.'],
    s3: ['也可以手动微调缩放、旋转和偏移；对齐结果随项目保存。', 'Scale, rotation and offset can be fine-tuned by hand; alignments are saved with the project.'],
    s4: ['只差几个像素、或整数倍缩小（LR）的图会自动按左上角像素对应，不需要手动对齐。', 'Pictures a few pixels off, or an integer factor smaller (LR), are matched pixel for pixel automatically.']
  },
  metrics: {
    title: ['画质指标', 'Quality metrics'],
    s1: ['按 I 打开指标面板：每一路相对参考的 PSNR、SSIM、LPIPS、ΔE，以及每一路的 NIQE，每列最好的加粗。', 'I opens the metrics panel: PSNR, SSIM, LPIPS and ΔE of every track against the reference, NIQE for every track, the best in each column in bold.'],
    s2: ['视频：面板里的「整段视频…」逐帧计算并画出曲线，点击曲线跳到那一帧，可以导出逐帧 CSV。', 'Videos: “Whole video…” in the panel measures every frame and plots curves; click a curve to jump to that frame, or export the values as CSV.'],
    s3: ['指标与论文常用实现一致：PSNR / SSIM 同 BasicSR，LPIPS 同官方 lpips 包，NIQE 同 pyiqa。', 'The metrics match the implementations papers use: PSNR / SSIM as BasicSR, LPIPS as the official lpips package, NIQE as pyiqa.'],
    s4: ['按 B 开始盲测：打乱顺序并隐藏名称，看完再揭晓。', 'B starts a blind test: order shuffled and names hidden until you reveal them.']
  },
  dataset: {
    title: ['数据集与分组', 'Datasets and groups'],
    s1: ['按文件夹整理的结果（GT/、方法A/、方法B/…）：Ctrl/⌘+Shift+D 导入这些文件夹，文件按名称自动配对。', 'Results sorted into folders (GT/, method A/, method B/…): press Ctrl/⌘+Shift+D and pick them; files are paired by name.'],
    s2: ['没有按文件夹整理时：先导入一组图片，点素材栏的「分组」，再「添加一组…」放入其他场景的图片，每张图会归到对应的方法列。', 'Not sorted into folders: import one set of pictures, click “Group” in the media panel, then “Add a group…” for each further scene; every picture goes to its method’s column.'],
    s3: ['[ 和 ] 逐个样本（组）切换，所有对比方式、指标和对齐都作用于当前样本。', '[ and ] step through samples (groups); every mode, metric and alignment applies to the current one.'],
    s4: ['「数据集指标」一次计算所有样本、按方法汇总，导出 CSV 或 LaTeX 表格；也可以导入自己的 CSV 结果一起比较。', '“Dataset metrics” computes every sample, summarises per method and exports CSV or a LaTeX table; your own CSV results can be added too.'],
    action: ['导入文件夹', 'Import folders']
  },
  figure: {
    title: ['做对比图', 'Make a figure'],
    s1: ['打开「对比图」，勾选样本和方法，排成网格（行 = 样本，或行 = 方法），实时预览。', 'Open “Figure”, pick samples and methods and lay them out as a grid (rows = samples or rows = methods), with a live preview.'],
    s2: ['用「放大框」工具（R）在图上框出要放大的区域，放大图放在图下面或角上。', 'With the zoom-box tool (R), mark regions to enlarge; the zooms go below the images or into a corner.'],
    s3: ['勾选指标后显示在图下，每项最好的红色加粗、第二蓝色。', 'Ticked metrics appear under the images, the best in bold red and the second in blue.'],
    s4: ['文字工具（T）在任意位置加说明，线工具（L）画分割线；拖动时自动吸附对齐，Ctrl/⌘+Z 撤销。', 'The text tool (T) adds notes anywhere and the line tool (L) draws dividers; dragging snaps into alignment, Ctrl/⌘+Z undoes.'],
    s5: ['选中任意文字可以加粗、斜体、改颜色和字体（包括本机安装的字体）；双击直接改字。', 'Select any text to make it bold or italic or change its colour and font (installed fonts included); double-click to reword it.'],
    s6: ['导出 PNG、SVG、PDF（嵌入字体，适合 LaTeX）或 PPTX（每个元素都能再编辑）。', 'Export PNG, SVG, PDF (fonts embedded, ready for LaTeX) or PPTX (every element stays editable).'],
    action: ['打开对比图', 'Open the figure']
  },
  profile: {
    title: ['时间切片（视频）', 'Temporal profiles (videos)'],
    s1: ['视频的对比图里勾选「时间切片」：每格显示所选那一行随时间的变化（纵向是时间），用来看闪烁和时序一致性。', 'In a figure of videos, tick “Temporal profile”: each cell shows how the chosen row changes over time (time runs downwards), revealing flicker and temporal inconsistency.'],
    s2: ['在左侧参考帧上横向拖动，选择切片所在的行和范围；也可以在侧栏输入。', 'Drag across the reference frame on the left to choose the row and span, or type them in the sidebar.'],
    s3: ['「排成论文常见样式」一键排成各方法上下排列、名称写在图内的版式。', '“Classic paper layout” stacks the methods with their names inside the slices.']
  },
  project: {
    title: ['项目与保存', 'Projects'],
    s1: ['快速对比不需要建项目，下次启动可以在开始页恢复。', 'A quick compare needs no project and can be restored from the start page next time.'],
    s2: ['Ctrl/⌘+S 保存为项目（.vcsproj）后，之后的修改自动保存；项目会记住文件、偏移、对齐、数据集、指标表和对比图。', 'After Ctrl/⌘+S saves a project (.vcsproj), changes save automatically; it keeps files, offsets, alignments, datasets, metric tables and figures.'],
    s3: ['文件移动后打开项目会提示缺失，点「查找…」选择新位置即可按名称找回。', 'If files moved, the project says so; “Locate…” finds them by name in the folder you choose.']
  }
} as const
