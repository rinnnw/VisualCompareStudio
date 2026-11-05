import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import { cspPlugin } from './build/csp-plugin'
import { ortWasmPlugin } from './build/ort-wasm-plugin'

export default defineConfig({
  main: {},
  preload: {},
  renderer: {
    plugins: [ortWasmPlugin(), react(), cspPlugin()],
    worker: { format: 'es', plugins: () => [ortWasmPlugin()] }
  }
})
