import type { Plugin } from 'vite'

// Injects a strict Content-Security-Policy into the production build only.
// The dev server needs inline scripts for React Fast Refresh, so it is skipped there.
const CSP = [
  "default-src 'self'",
  // wasm-unsafe-eval: compiling WebAssembly (onnxruntime for LPIPS); it does not allow eval().
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: vcs-media:",
  "media-src 'self' blob: vcs-media:",
  "connect-src 'self' blob: vcs-media:",
  "worker-src 'self' blob:"
].join('; ')

export function cspPlugin(): Plugin {
  return {
    name: 'vcs-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace(
        '<head>',
        `<head>\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`
      )
    }
  }
}
