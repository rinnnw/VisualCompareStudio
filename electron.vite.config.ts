import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import { cspPlugin } from './build/csp-plugin'
import { ortWasmPlugin } from './build/ort-wasm-plugin'

export default defineConfig({
  main: {
    build: {
      rollupOptions: {
        // lpips-process runs in its own utility process (src/main/lpips-service.ts)
        input: { index: resolve('src/main/index.ts'), 'lpips-process': resolve('src/main/lpips-process.ts') }
      }
    }
  },
  preload: {},
  renderer: {
    plugins: [ortWasmPlugin(), react(), cspPlugin()],
    worker: { format: 'es', plugins: () => [ortWasmPlugin()] }
  }
})
