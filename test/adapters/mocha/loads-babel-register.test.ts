import { describe, expect, it } from 'vitest'

import { loadsBabelRegister } from '../../../adapters/mocha/loads-babel-register'

describe('loadsBabelRegister', () => {
  it('tells whether a path is in @babel/register, with either separator', () => {
    expect(
      loadsBabelRegister([
        '/p/src/a.js',
        '/p/node_modules/@babel/register/lib/index.js',
      ]),
    ).toBe(true)
    expect(
      loadsBabelRegister(
        new Set([String.raw`C:\p\node_modules\@babel\register\lib\index.js`]),
      ),
    ).toBe(true)
    expect(
      loadsBabelRegister([
        '/p/node_modules/@babel/core/lib/index.js',
        '/p/node_modules/@babel/register-extra/index.js',
        '/p/src/@babel/register/index.js',
      ]),
    ).toBe(false)
    expect(loadsBabelRegister([])).toBe(false)
  })
})
