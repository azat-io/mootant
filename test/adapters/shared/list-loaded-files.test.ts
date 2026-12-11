import { describe, expect, it } from 'vitest'

import { listLoadedFiles } from '../../../adapters/shared/list-loaded-files'

describe('listLoadedFiles', () => {
  it('lists the files of load records and of the require cache', () => {
    expect(
      listLoadedFiles([
        { file: '/a.js', kind: 'load' },
        { kind: 'served', file: '/s.js' },
        { required: ['/b.cjs', '/a.js'], kind: 'end' },
      ]),
    ).toStrictEqual(new Set(['/b.cjs', '/a.js']))
  })
})
