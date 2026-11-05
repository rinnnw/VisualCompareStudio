import type { Plugin } from 'vite'

/**
 * onnxruntime-web's bundle points at its .wasm with `new URL(…, import.meta.url)`, which makes
 * Vite copy the 12 MB file into the renderer build. The app hands the wasm binary to onnxruntime
 * directly (env.wasm.wasmBinary, read by the main process from resources/models), so the URL is
 * never fetched; rewriting it keeps the file out of the bundle.
 */
export function ortWasmPlugin(): Plugin {
  return {
    name: 'vcs-ort-wasm',
    enforce: 'pre',
    transform(code, id) {
      if (!/onnxruntime-web[\\/]dist[\\/]ort\..*\.mjs$/.test(id)) return null
      const out = code.replaceAll('new URL("ort-wasm-simd-threaded.wasm",import.meta.url)', 'new URL("ort-wasm-simd-threaded.wasm","file:///")')
      return out === code ? null : { code: out, map: null }
    }
  }
}
