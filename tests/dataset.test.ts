import { describe, expect, it } from 'vitest'
import { buildDataset, containsKey, coverage, guessReference, type FolderScan } from '../src/renderer/src/core/dataset'

const folder = (name: string, files: string[]): FolderScan => ({
  folder: `/data/${name}`,
  name,
  files: files.map((f) => ({ name: f, path: `/data/${name}/${f}`, size: 1 }))
})

describe('containsKey', () => {
  it('matches keys at token boundaries', () => {
    expect(containsKey('0801x4', '0801')).toBe(true)
    expect(containsKey('img_0801_SR', 'img_0801')).toBe(true)
    expect(containsKey('baby_rcan', 'baby')).toBe(true)
    expect(containsKey('Baby-RCAN', 'baby')).toBe(true)
  })
  it('does not match inside a longer number or word', () => {
    expect(containsKey('10', '1')).toBe(false)
    expect(containsKey('babylon', 'baby')).toBe(false)
    // scale suffixes of LR files
    expect(containsKey('babyx4', 'baby')).toBe(true)
    expect(containsKey('BabyX2', 'baby')).toBe(true)
    expect(containsKey('babyxl', 'baby')).toBe(false)
    expect(containsKey('0801', '080')).toBe(false)
  })
})

describe('guessReference', () => {
  it('prefers folders named like ground truth', () => {
    expect(guessReference([folder('RCAN', []), folder('HR', []), folder('EDSR', [])])).toBe(1)
    expect(guessReference([folder('a', []), folder('b', [])])).toBe(0)
  })
})

describe('buildDataset', () => {
  const ds = buildDataset([
    folder('GT', ['0801.png', '0802.png', '0810.png', '0811.png']),
    folder('RCAN', ['0801x4_rcan.png', '0802x4_rcan.png', '0810x4_rcan.png', 'notes.png']),
    folder('EDSR', ['0801.png', '0802.png', '0811.png'])
  ])

  it('uses the GT folder as reference and keeps natural sample order', () => {
    expect(ds.referenceMethodId).toBe('m0')
    expect(ds.samples.map((s) => s.key)).toEqual(['0801', '0802', '0810', '0811'])
  })

  it('matches suffixed and exact names', () => {
    const s0801 = ds.samples[0].files
    expect(s0801).toEqual({ m0: '/data/GT/0801.png', m1: '/data/RCAN/0801x4_rcan.png', m2: '/data/EDSR/0801.png' })
    expect(ds.samples[3].files.m1).toBeNull()
    expect(ds.samples[2].files.m2).toBeNull()
  })

  it('reports unmatched files', () => {
    expect(ds.unmatched.m1).toEqual(['notes.png'])
    expect(ds.unmatched.m2).toEqual([])
  })

  it('counts coverage per method', () => {
    expect(coverage(ds)).toEqual({ m0: 4, m1: 3, m2: 3 })
  })

  it('prefers the longest key and refuses ambiguous ones', () => {
    const d = buildDataset([
      folder('GT', ['cat.png', 'cat_2.png', 'dog.png']),
      folder('A', ['cat_2_out.png', 'cat_dog.png'])
    ])
    expect(d.samples.find((s) => s.key === 'cat_2')!.files.m1).toBe('/data/A/cat_2_out.png')
    // "cat_dog" contains both "cat" and "dog" (same length) → ambiguous, not matched
    expect(d.unmatched.m1).toEqual(['cat_dog.png'])
  })

  it('does not assign two files of one method to the same sample', () => {
    const d = buildDataset([folder('GT', ['a.png']), folder('A', ['a.png', 'a_v2.png'])])
    expect(d.samples[0].files.m1).toBe('/data/A/a.png')
    expect(d.unmatched.m1).toEqual(['a_v2.png'])
  })
})
