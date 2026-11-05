declare module 'heic-convert' {
  export default function convert(opts: { buffer: Buffer | Uint8Array; format: 'PNG' | 'JPEG'; quality?: number }): Promise<ArrayBuffer>
}
