import { describe, expect, it } from 'vitest'

import { selectDryFiles } from '../../../adapters/shared/select-dry-files'

describe('selectDryFiles', () => {
  it('runs the files of the request as given', () => {
    expect(
      selectDryFiles(
        {
          files: [
            { file: '/p/c.test.js', project: '' },
            { file: '/p/a.test.js', project: '' },
          ],
          related: ['/p/src/x.js'],
        },
        ['/p/a.test.js', '/p/b.test.js'],
        new Map([['/p/a.test.js', new Set<string>()]]),
      ),
    ).toStrictEqual(['/p/c.test.js', '/p/a.test.js'])
  })

  it('runs the test files that loaded a related file and those that never ran', () => {
    expect(
      selectDryFiles(
        { related: ['/p/src/y.js', '/p/src/x.js'], files: null },
        ['/p/d.test.js', '/p/a.test.js', '/p/b.test.js', '/p/c.test.js'],
        new Map([
          ['/p/a.test.js', new Set(['/p/src/z.js', '/p/src/x.js'])],
          ['/p/b.test.js', new Set(['/p/src/z.js'])],
          ['/p/c.test.js', new Set<string>()],
        ]),
      ),
    ).toStrictEqual(['/p/d.test.js', '/p/a.test.js'])
  })
})
