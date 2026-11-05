// Runs the renderer as a plain web app (no Electron). Handy for quick UI
// iteration and for browser-based testing.
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
import { ortWasmPlugin } from './build/ort-wasm-plugin'

const root = import.meta.dirname

export default defineConfig({
  root: resolve(root, 'src/renderer'),
  plugins: [ortWasmPlugin(), react()],
  worker: { format: 'es', plugins: () => [ortWasmPlugin()] },
  build: { outDir: resolve(root, 'dist-web'), emptyOutDir: true }
})
