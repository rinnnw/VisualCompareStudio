// Re-downloads the ffmpeg-static binary for another platform/arch, e.g. to package the Intel
// macOS build on an Apple Silicon runner: `node scripts/fetch-ffmpeg.mjs darwin x64`.
// Without arguments it restores the binary for the current machine.
import { execFileSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const [platform = process.platform, arch = process.arch] = process.argv.slice(2)
const require = createRequire(import.meta.url)
const dir = dirname(require.resolve('ffmpeg-static/package.json'))
for (const name of ['ffmpeg', 'ffmpeg.exe']) rmSync(join(dir, name), { force: true })
execFileSync(process.execPath, [join(dir, 'install.js')], {
  cwd: dir,
  stdio: 'inherit',
  env: { ...process.env, npm_config_platform: platform, npm_config_arch: arch }
})
console.log(`ffmpeg-static now holds the ${platform}-${arch} binary`)
