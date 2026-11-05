// Builds one dmg per architecture, each with the matching ffmpeg binary (ffmpeg-static only
// downloads the binary for the machine it was installed on). Extra CLI args are passed to every
// electron-builder run, e.g. `node scripts/dist-mac.mjs -c.mac.identity=-` for ad-hoc signing.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const extra = process.argv.slice(2)
const run = (cmd, args) => execFileSync(cmd, args, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' })
const builder = (arch) => run('npx', ['electron-builder', '--mac', `--${arch}`, '--publish', 'never', ...extra])
const fetchFfmpeg = (...args) => run(process.execPath, [join(root, 'scripts/fetch-ffmpeg.mjs'), ...args])

try {
  fetchFfmpeg('darwin', 'arm64')
  builder('arm64')
  fetchFfmpeg('darwin', 'x64')
  builder('x64')
} finally {
  fetchFfmpeg() // restore the binary for this machine
}
