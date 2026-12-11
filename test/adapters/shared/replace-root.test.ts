import { describe, expect, it } from 'vitest'

import { replaceRoot } from '../../../adapters/shared/replace-root'

/* Cspell:words mocharc */

describe('replaceRoot', () => {
  it('replaces every occurrence of the root in the strings of nested arrays and objects, and keeps the other values', () => {
    let settings = {
      options: { config: '/p/.mocharc.js', spec: ['/p/test', 'src'] },
      env: { PATHS: '/p/a:/p/b', OTHER: '/other' },
      flags: [['--import', '/p/setup.js']],
      timeout: 2000,
      missing: null,
      bail: false,
    }

    expect(replaceRoot(settings, '/p')).toStrictEqual({
      options: { config: '<root>/.mocharc.js', spec: ['<root>/test', 'src'] },
      env: { PATHS: '<root>/a:<root>/b', OTHER: '/other' },
      flags: [['--import', '<root>/setup.js']],
      timeout: 2000,
      missing: null,
      bail: false,
    })
  })
})
