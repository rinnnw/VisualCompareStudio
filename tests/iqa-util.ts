import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'

export const IQA_DIR = join(__dirname, 'fixtures/iqa')

/** Decodes a fixture PNG to 8-bit RGBA. */
export function loadPng(name: string): { data: Uint8Array; width: number; height: number } {
  const png = PNG.sync.read(readFileSync(join(IQA_DIR, name)))
  return { data: new Uint8Array(png.data.buffer, png.data.byteOffset, png.data.length), width: png.width, height: png.height }
}

export const reference = JSON.parse(readFileSync(join(IQA_DIR, 'reference.json'), 'utf8')) as {
  niqe: Record<string, number>
  lpips: Record<string, number>
  basicsr: Record<string, Record<'psnr_rgb' | 'ssim_rgb' | 'psnr_y' | 'ssim_y' | 'psnr_y_crop4' | 'ssim_y_crop4', number>>
  geometry: Record<string, { upsampled?: string; k?: number; common: [number, number]; psnr_rgb: number; ssim_rgb: number; psnr_y: number; ssim_y: number }>
}
