import { describe, expect, it } from 'vitest'
import { addFiles, assignFiles, datasetToGroups, groupsToDataset, nameFiles, splitNames, uniqueKeys } from '../src/renderer/src/core/groups'

const f = (path: string): { name: string; path: string } => ({ name: path.split('/').pop()!, path })

describe('groups', () => {
  it('splits shared and distinguishing parts of file names', () => {
    expect(splitNames(['0801_GT.png', '0801_EDSR.png', '0801_RCAN.png'])).toEqual({ common: '0801', names: ['GT', 'EDSR', 'RCAN'] })
    expect(splitNames(['bird_x4_GT.png', 'bird_x4_EDSR.png'])).toEqual({ common: 'bird_x4', names: ['GT', 'EDSR'] })
    expect(splitNames(['gt.png', 'edsr.png'])).toEqual({ common: '', names: ['gt', 'edsr'] })
    // whole tokens only: car1 / car2 keep their numbers
    expect(splitNames(['car1.png', 'car2.png'])).toEqual({ common: '', names: ['car1', 'car2'] })
    expect(splitNames(['0801_GT.png', '0801_x4_EDSR.png']).names).toEqual(['GT', 'x4_EDSR'])
    expect(splitNames(['only.png'])).toEqual({ common: '', names: ['only'] })
  })

  it('names columns after folders when the file names are the same', () => {
    expect(nameFiles([f('/d/GT/0801.png'), f('/d/EDSR/0801.png')])).toEqual({ common: '0801', names: ['GT', 'EDSR'] })
    expect(nameFiles([f('/a/x/0801_GT.png'), f('/a/x/0801_EDSR.png')])).toEqual({ common: '0801', names: ['GT', 'EDSR'] })
  })

  it('assigns files to columns by name, then by order', () => {
    const cols = [
      { id: 'gt', name: 'GT' },
      { id: 'e', name: 'EDSR' },
      { id: 'ep', name: 'EDSR+' },
      { id: 'r', name: 'RCAN' }
    ]
    const files = [f('/x/0802_RCAN.png'), f('/x/0802_EDSR+.png'), f('/x/0802_GT.png'), f('/x/0802_EDSR.png'), f('/x/0802_new.png')]
    const { assign, extra } = assignFiles(files, cols)
    expect(assign).toEqual({ gt: '/x/0802_GT.png', e: '/x/0802_EDSR.png', ep: '/x/0802_EDSR+.png', r: '/x/0802_RCAN.png' })
    expect(extra.map((x) => x.name)).toEqual(['0802_new.png'])
    // folder names count too; unmatched files fill empty columns in order
    const byFolder = assignFiles([f('/d/RCAN/0803.png'), f('/d/a.png'), f('/d/GT/0803.png')], cols)
    expect(byFolder.assign).toEqual({ gt: '/d/GT/0803.png', e: '/d/a.png', ep: null, r: '/d/RCAN/0803.png' })
  })

  it('round-trips through a dataset with unique sample keys', () => {
    const cols = [
      { id: 'a', name: 'GT' },
      { id: 'b', name: 'Ours' }
    ]
    const groups = [
      { id: 'g0', key: 'bird', files: [f('/1/gt.png'), f('/1/ours.png')], assign: { a: '/1/gt.png', b: '/1/ours.png' } },
      { id: 'g1', key: 'bird', files: [f('/2/gt.png')], assign: { a: '/2/gt.png', b: null } }
    ]
    const ds = groupsToDataset(cols, groups, 'a')
    expect(ds.source).toBe('groups')
    expect(ds.samples.map((s) => s.key)).toEqual(['bird', 'bird (2)'])
    expect(ds.samples[1].files).toEqual({ a: '/2/gt.png', b: null })
    const back = datasetToGroups(ds)
    expect(back.columns).toEqual(cols)
    expect(back.groups[0].files.map((x) => x.path)).toEqual(['/1/gt.png', '/1/ours.png'])
    expect(uniqueKeys(['', 'A', 'a'])).toEqual(['—', 'A', 'a (2)'])
  })
})

describe('adding files', () => {
  let n = 0
  const make = { id: (p: string) => `${p}${n++}`, groupName: (i: number) => `G${i}` }
  it('starts columns from the first group and matches later groups by name', () => {
    let st = addFiles([], [], [f('/a/0801_GT.png'), f('/a/0801_EDSR.png')], null, make)
    expect(st.columns.map((c) => c.name)).toEqual(['GT', 'EDSR'])
    expect(st.groups[0].key).toBe('0801')
    st = addFiles(st.columns, st.groups, [f('/b/0802_EDSR.png'), f('/b/0802_GT.png'), f('/b/0802_RCAN.png')], null, make)
    expect(st.columns.map((c) => c.name)).toEqual(['GT', 'EDSR', 'RCAN'])
    const g = st.groups[1]
    expect(g.key).toBe('0802')
    expect(st.columns.map((c) => g.assign[c.id])).toEqual(['/b/0802_GT.png', '/b/0802_EDSR.png', '/b/0802_RCAN.png'])
    // adding to an existing group fills its empty column first
    st = addFiles(st.columns, st.groups, [f('/a/0801_RCAN.png'), f('/a/0801_GT.png')], st.groups[0].id, make)
    expect(st.columns.length).toBe(3)
    expect(st.groups[0].files.length).toBe(3)
    expect(st.groups[0].assign[st.columns[2].id]).toBe('/a/0801_RCAN.png')
  })
})
