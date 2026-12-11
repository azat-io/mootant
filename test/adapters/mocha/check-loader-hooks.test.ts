import { describe, expect, it } from 'vitest'

import { checkLoaderHooks } from '../../../adapters/mocha/check-loader-hooks'

describe('checkLoaderHooks', () => {
  it.each([
    'tsx',
    'tsx/esm',
    '/p/node_modules/tsx/dist/loader.mjs',
    'file:///p/node_modules/.pnpm/tsx@4.23.15/node_modules/tsx/dist/esm/index.mjs',
    String.raw`C:\p\node_modules\tsx\dist\loader.mjs`,
  ])(
    'refuses %s where Node compiles CommonJS modules past _compile',
    loader => {
      expect(
        checkLoaderHooks({
          loaders: ['./setup.js', loader],
          version: 'v24.11.0',
          compiles: false,
        }),
      ).toBe(
        "tsx cannot load modules beside mootant's module hooks on Node v24.11.0; use Node 22.22.3, 24.11.1 or a later version, with tsx 4.23.1 or later.",
      )
    },
  )

  it.each([
    'tsx/cjs',
    'tsx/cjs/api',
    'tsx/esm/api',
    'tsx/preflight',
    '/p/node_modules/tsx/dist/cjs/index.cjs',
    'ts-node/esm',
    'tsx-config',
  ])('takes %s for no tsx loader with asynchronous hooks', loader => {
    expect(
      checkLoaderHooks({
        version: 'v22.15.0',
        loaders: [loader],
        compiles: false,
      }),
    ).toBeNull()
  })

  it('lets tsx through where Node compiles CommonJS modules through _compile', () => {
    expect(
      checkLoaderHooks({
        loaders: ['tsx', 'tsx/esm'],
        version: 'v22.23.2',
        compiles: true,
      }),
    ).toBeNull()
  })
})
