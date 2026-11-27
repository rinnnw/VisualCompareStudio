# VisualCompare Studio

[中文](README.md) | English

A cross-platform (Windows / macOS) desktop app for comparing images and videos, **2–16 at a time**. The interface is available in English and Chinese: it follows the system language and can be switched in the bottom-left corner.

**Comparison modes**

- **Grid**: N tracks laid out automatically, or with a fixed number of columns
- **Side by side**: N tracks in one row
- **Slider**: drag a divider between two tracks. Available directly with exactly two tracks; with more, **Ctrl/⌘-click any two cells** to compare those two, Esc to go back
- **Difference**: every track against the “reference” as a CIEDE2000 perceptual (or absolute RGB) heatmap, with gain, threshold and opacity

All views share one zoom and pan: scroll or drag in any cell and every cell follows to the same spot. Sources with different resolutions (say 120p vs 1080p) cover the same picture area; when one source pixel covers two or more screen pixels, pixels are drawn with hard edges.

**Frame-exact**

- On import the bundled ffmpeg identifies the format: MP4/MOV are used as is; WebM, MKV and other containers are remuxed into MP4 (**pixels unchanged**); ProRes, VP8, >10-bit or rotated footage is transcoded to near-lossless H.264 (marked “Transcoded”).
- When paused, stepping or scrubbing, every track **decodes the exact frame** from the original file with WebCodecs (B-frames and keyframes handled); the transport shows “Exact”. Frame rates are read from the file.
- Playback is synced to a leading video’s clock; tracks stay within half a frame.

**Analysis**

- **Quality metrics** (I): PSNR, SSIM (luma, 11×11 Gaussian window), **LPIPS** (AlexNet, v0.1) and CIEDE2000 mean / P95 for every track against the reference, plus the no-reference **NIQE** for every track (reference included). Computed in background threads on the exact frame; the best value in each column is highlighted. An **SSIM grid** overlay shows where quality drops.
- The metrics match the implementations papers use (checked one by one in the tests, see `tests/fixtures/iqa`): LPIPS is within 1e-6 of the official `lpips` package; NIQE matches `pyiqa` (pyiqa itself varies by about 0.02 between CPUs because of float32 rounding); dataset PSNR / SSIM match BasicSR’s `calculate_psnr` / `calculate_ssim` (< 1e-9). The LPIPS model (about 10 MB) ships with the app and works offline. LPIPS runs on the native onnxruntime in a separate process, on every core: a 1080p pair takes about 0.35 s on 4 cores and 12 megapixels about 3.5 s, faster with more cores. If the native runtime can’t load, the WebAssembly build takes over (about 10× slower, same results).
- **Video metrics** (metrics panel → “Whole video…”): PSNR, SSIM, ΔE and optionally LPIPS for every frame (or every Nth) of each track against the reference, on exactly decoded frames with timeline offsets and alignment applied. One curve per track with the playhead; hover for values, click to jump to a frame; per-track mean and worst frame (click to jump); per-frame CSV export. A notice appears when tracks, offsets or alignment changed since.
- **Blind test** (B): shuffles the order and hides names, resolutions and thumbnails until revealed.
- Track tags show the codec, missing colour tags, and whether a file was remuxed or transcoded.

**Images**

- Import by dropping, choosing files, **Ctrl/⌘ + V** (screenshots, copied images or URLs) or **from a URL**.
- PNG, JPEG, WebP, GIF, AVIF and SVG are shown directly; **HEIC/HEIF, TIFF, EXR, PSD, JPEG 2000, DPX, QOI, HDR, TGA** and more are converted losslessly to PNG by the bundled ffmpeg / libheif (16-bit kept; linear formats such as EXR converted to sRGB).
- **Transparency** over a checkerboard (or black / white).
- **Channels** (C): RGB, R, G, B, alpha, luma; difference mode compares only the chosen channel.
- **Pixel inspector** (P): hovering finds the same image point in every track (at each one’s resolution) and shows position, RGBA, hex and the CIEDE2000 difference from the reference, with a synced loupe in every cell.
- **File info** (N): format, size, bit depth, ICC profile, camera EXIF and AI **generation parameters** (prompts, seed, sampler, model… written by Stable Diffusion WebUI / Forge, ComfyUI or NovelAI); settings that differ from the reference are highlighted. Each image gets RGB / luma histograms with clipping percentages.
- **Native-resolution export**: screenshots and videos can be rendered at the sources’ native size, regardless of window size and zoom.

**Automatic alignment**

- Finds each track’s **scale, rotation and offset** relative to the reference: crops that were upscaled, reframed or slightly rotated pictures, letterboxed videos, regraded versions. Aligned tracks are shown in the reference’s frame; areas without content show the background (hatched in difference mode).
- Letterbox / pillarbox bars are detected and left out of comparisons.
- Metrics, the pixel inspector, difference maps and exports all use the aligned pictures; the metrics panel shows how much of the picture was compared.
- Each track can be adjusted by hand (scale %, rotation °, x / y offset in px); press **A** to compare before / after. Alignments are saved in projects.
- Videos are aligned on the current frame; the result applies to the whole video.
- Algorithm: Harris corners on an image pyramid → oriented, normalised patch descriptors (robust to brightness / contrast) → mutual nearest neighbours → RANSAC similarity → coarse-to-fine Gauss–Newton refinement that also fits gain and offset. Runs in a worker, about a second per track at 1024 px, with sub-0.1-pixel error in tests.

**Dataset mode** (papers / method comparisons)

- Import several folders, one per method (e.g. `GT/`, `RCAN/`, `EDSR/`), or just their parent folder. Files are paired with the reference folder by name: exact matches first, then names that contain the reference name (`0801.png` ↔ `0801_x4_SR.png`, `0801x4.png`, `baby.png` ↔ `babyx4.png`); ambiguous files are left unpaired.
- **Image groups** (no folder layout needed): in a quick compare, click “Group” in the media panel and the current pictures become group 1; “Add a group…” picks or takes dropped pictures for another group, as many as you need. Each row is a group, each column a method: new pictures go to the column their file name (`0802_EDSR.png` → EDSR) or folder name (`EDSR/0802.png`) mentions, and any cell can be changed by hand. Metrics use the picture in each group’s reference column. From there, groups work like a dataset: step through them, compute metrics, put several in one figure; they are saved with the project. “Ungroup” goes back to a normal comparison.
- Before opening you can rename methods, reorder them and choose the reference (GT / HR / reference / 原图 and similar names are detected), with paired and unpaired counts per method.
- The sample bar and **[ / ]** (or PageUp / PageDown) step through samples; every mode, metric and alignment applies to the current sample. The “Samples” tab on the left is searchable, with coloured dots for the methods each sample has. Neighbouring samples are preloaded; alignments are kept per sample.
- **Outputs of another size**: pictures a few pixels off the reference (super-resolution outputs are often 1–3 pixels smaller because the GT was cropped to a multiple of the scale) are shown and compared **pixel for pixel from the top-left corner**, on the common region only, never resampled (as BasicSR does after cropping the GT). LR pictures an integer factor smaller (×2 ×3 ×4 ×8) are upsampled with **MATLAB bicubic** (as BasicSR / pyiqa `imresize`) before measuring. Only other sizes are rescaled, and those are marked “Rescaled”. The track list, metrics panel and metrics table show which case applies.
- **Dataset metrics**: PSNR / SSIM (Y channel or RGB, optional border crop, as BasicSR), LPIPS, NIQE and ΔE over every sample at native resolution, optionally using each sample’s alignment; video samples are averaged over every (or every Nth) frame. Means per method (best in bold, second best underlined), or per sample.
- **CSV import**: bring in results from your own evaluation scripts (e.g. MUSIQ, FID, DISTS), matched by method and file name; “sample, method, metrics…”, “sample, method_metric…” and “method, metrics…” layouts are understood. Export as CSV, or copy a LaTeX (booktabs) table. The table is saved in the project.

**Figures** (for papers and slides)

- “Figure” in the toolbar or sample bar: choose samples and methods and lay them out as rows = samples, columns = methods (or transposed), with a live preview.
- With the zoom-box tool (R), drag on the preview to add **zoomed regions** (up to 4 per row; move, recolour or copy them to every row), shown below the image or in a corner; nearest-neighbour by default so pixels stay visible.
- Captions show method names and **metrics** (dataset metrics, imported CSV columns, or the metrics panel in a quick compare); each metric is ranked separately, best in bold red, second in blue. Method names can also be a single header row, and samples can be labelled (a)(b)(c). Font (Times / Arial or **any installed font**), size, column width, gaps and background (white / transparent) are adjustable.
- **Canvas editing**: the toolbar above the preview has four tools: select (V), zoom box (R), text (T) and line (L).
  - Add text anywhere (for example a scene or task description on the left, several lines if you like) and lines (solid / dashed / dotted, straightened when close to horizontal or vertical); divider lines between the grid’s rows or columns are one click.
  - Dragging text, lines or the whole image grid snaps to the edges and centres of everything else, with guides (hold Alt to place freely); with several selected (Shift-click), align left / centre / right / top / middle / bottom or distribute them; arrow keys nudge (Shift: 10 px).
  - Generated method names, sample names and metric values can be selected too: bold, italic, colour, font and size; double-click to reword one (e.g. a method to “Ours”); “Select every label of this kind” restyles all method names at once; Delete hides a single label and “Reset” restores the defaults.
  - While editing text, select part of it and press Ctrl/⌘ + B / I to make just those words bold or italic.
  - Ctrl/⌘ + Z undoes, Ctrl/⌘ + Shift + Z redoes. The canvas grows when things are placed outside the grid, so nothing is cut off.
- **Temporal profiles (x-t, videos)**: one row of the reference video (or part of it) is read from every frame and stacked downwards, so time runs top to bottom; flicker and temporal inconsistency show up as broken texture that single frames hide.
  - Every track uses exactly decoded frames with its timeline offset and alignment; tracks of other sizes (e.g. LR) give the same scene row. The row sits on pixel centres, with no blending of neighbouring rows.
  - Every Nth frame, vertical stretch and a time range are adjustable. The reference frame can be shown on the left with the slice marked in red; drag across it to choose the row and span.
  - “Classic paper layout” stacks the methods with their names inside the slices. Works in quick compare, groups and datasets.
- Export **PNG** (1–4×), **SVG**, **PDF** (vector text with embedded fonts, ready for LaTeX) or **PPTX** (every image, box and label is its own object to rearrange). Settings are saved with the project. PDFs embed the fonts used; SVG and PPTX name the font, so a computer without it substitutes another.

**Guide**: “Guide” on the start page or bottom left (F1) walks through the main tasks step by step: comparing pictures and videos, alignment, metrics, datasets and groups, figures, temporal profiles and projects.

**Timeline and projects**

- Multi-track timeline: drag clips to change each track’s start, snapping to frames, the playhead and other clips (hold Shift to snap to frames only); click or drag the ruler to seek; Ctrl/⌘ + wheel to zoom.
- **Quick compare**: drop files and go, no project needed. It is remembered, and the start page offers to restore it next time.
- **Projects** (.vcsproj): after Ctrl/⌘ + S, changes save automatically (the title bar and project button show the state). Projects keep file paths (also relative to the project file, so a moved folder still opens), offsets, visibility, the reference, the audio track, mode and view settings, alignments and datasets (folders, names, order, current sample, per-sample alignments).
- When files or folders have moved, the project says so; “Locate…” finds them by name in a folder you choose. Recent projects are on the start page; double-clicking a .vcsproj file or dropping it on the window opens it too.
- Export: PNG screenshots, or frame-exact MP4 video of the current layout (with labels and audio).
- When many videos play at once, 540p proxies can be created in one click; paused frames still come from the originals.

## Keyboard shortcuts

| Key | Action |
|---|---|
| Space / K | Play / pause |
| ← / → | Previous / next frame |
| Shift + ← / → | Back / forward 1 second |
| J / L | Slower / faster (L starts playback when paused) |
| Home / End | Start / end |
| G / S / V / D | Grid / side by side / slider / difference |
| Wheel, drag | Zoom, pan all cells |
| 0 / 1 | Fit / 1:1 pixels |
| + / - | Zoom in / out |
| Double-click a cell | Maximise it; double-click again to go back |
| Ctrl/⌘ + click two cells | Compare those two with the slider |
| Esc | Back (leave a maximised cell or slider pair) |
| M | Mute |
| A | Alignment on / off (compare before / after) |
| P | Pixel inspector (values + loupes) |
| N | File info |
| C / Shift + C | Cycle channels (RGB → R → G → B → Alpha → Luma) |
| I | Quality metrics |
| B | Blind test: start → reveal → end |
| [ / ], PageUp / PageDown | Dataset: previous / next sample |
| Ctrl/⌘ + O | Import files |
| Ctrl/⌘ + Shift + D | Import folders (dataset) |
| Ctrl/⌘ + V | Paste images, files or URLs |
| Ctrl/⌘ + S | Save as a project (autosaves afterwards) |
| Ctrl/⌘ + Shift + S | Save as |
| Ctrl/⌘ + Shift + O | Open project |
| Ctrl/⌘ + E | Export |
| ? | All shortcuts |

## Development

Requires Node.js 22 or later.

```bash
npm install
```

```bash
npm run dev          # Electron with hot reload
```

```bash
npm run dev:web      # the interface in a browser, without Electron
```

```bash
npm test             # unit tests (vitest)
```

```bash
npm run typecheck    # type checks
```

With `VCS_DEBUG=1` the app exposes its internal state as `window.__vcs` for devtools and automated tests (`?debug` in the web version).

**Interface text**: every user-visible string lives in `src/shared/i18n/messages/` as a `[Chinese, English]` pair and is read with `t('area.key', { params })`, so a missing translation is a type error. A test fails if Chinese text appears anywhere else in `src/` (patterns that match user data in both languages are marked `i18n-ok`).

## Packaging

```bash
npm run dist:mac     # macOS dmgs (arm64 and x64); run on a Mac
```

```bash
npm run dist:win     # Windows installer (nsis, x64; runs on Windows on ARM via emulation)
```

Each Mac dmg carries the ffmpeg for its architecture: `dist:mac` builds arm64, swaps in the x64 ffmpeg with `scripts/fetch-ffmpeg.mjs`, builds x64 and restores the local one. Output goes to `release/<version>/`.

**Metric models and reference values**: the LPIPS ONNX model (`resources/models/lpips_alex_v0.1.onnx`), the NIQE parameters and the tests’ reference values come from `scripts/iqa/generate_references.py`, which uses the official PyTorch implementations (the exported model is checked against PyTorch). It runs in the **IQA assets** GitHub Actions workflow whenever `scripts/iqa/` or `tests/fixtures/iqa/*.png` change and commits the results; an existing model is only re-exported with `REEXPORT=1`. Installers carry the model and onnxruntime’s wasm in `resources/models`; `onnxruntime-node` keeps only the native libraries of the platform and architecture being built (`electron-builder.yml`), and `.npmrc` skips the CUDA files it would otherwise download on Linux.

**Releasing**: set the new `version` in `package.json`, write `.github/release-notes/v<version>.md` and merge to `main`. Then run **Release builds** in the Actions tab on `main` with `release_tag` set to `v<version>`. The workflow creates a draft release, the macOS and Windows builds upload their installers straight into it, and it is published (creating the tag) once both succeed. Installers never go through Actions artifacts, so releases don’t use the private repository’s Actions storage (0.5 GB on free accounts). A failed run leaves the draft; run again with the same version. Without `release_tag` the installers are kept as run artifacts for 7 days (these do use storage). Pushing a `v*` tag runs the same release.

**Code signing (optional; unsigned installers otherwise)**

- macOS: set `CSC_LINK`, `CSC_KEY_PASSWORD` (Developer ID certificate), `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD` and `APPLE_TEAM_ID` as repository secrets and set `notarize` to `true` in `electron-builder.yml`. Unsigned builds are opened the first time with right-click → Open.
- Windows: set `CSC_LINK` and `CSC_KEY_PASSWORD` (code-signing certificate). Unsigned installers show a SmartScreen prompt.

## Known limitations

- LPIPS runs on the CPU only (no GPU yet), so per-frame LPIPS on long videos is still slower than the other metrics; “every N frames” gives a quick first look. Per-frame video results aren’t saved in projects (dataset means are).
- Transcoding (ProRes, >10-bit…) produces 8-bit 4:2:0 near-lossless H.264, so pixels differ slightly; such tracks are marked. Remuxable formats are unaffected.
- The web version (`npm run dev:web`) has no ffmpeg: only formats the browser plays, frame-exact only for MP4/MOV, and other formats’ frame rates are measured during playback. Projects, video export and proxies are desktop-only.
- For videos without a colour tag, Chromium guesses the matrix from the resolution (SD: BT.601, HD: BT.709), so an untagged 540p and 1080p pair shows colour differences even in flat areas. That difference is real on screen; such tracks are tagged “No colour tag”.
- Variable-frame-rate footage steps at the average rate.
- Alignment estimates a similarity transform (scale, rotation, offset) only, not perspective or lens distortion; videos use one frame for the whole clip. Pictures with very little texture may not have enough feature points; adjust those by hand.
- Images are shown and measured at 8 bits (16-bit sources are kept when converted, but rendered at 8 bits); embedded ICC profiles are converted to sRGB by Chromium.
- Metadata is read from the first 4 MB of a file; EXIF / text chunks at the very end (rare) are missed.
- Icons are from [Lucide](https://lucide.dev) (ISC); HEIC decoding uses libheif (`heic-convert`, LGPL-3.0).
- The bundled ffmpeg comes from `ffmpeg-static` and is GPL-licensed; distributing installers publicly must follow the GPL (for example, offering ffmpeg’s source).
