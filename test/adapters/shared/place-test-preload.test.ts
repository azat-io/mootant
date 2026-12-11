import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { placeTestPreload } from '../../../adapters/shared/place-test-preload'

/**
 * Path of the preload.
 */
const PRELOAD = '/m/preload.js'

describe('placeTestPreload', () => {
  let directory = ''

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  it('places the preload as placePreload does without a legacy loader, and keeps the other variables', async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'mootant-place-'))

    expect(
      placeTestPreload({
        flags: ['--import', 'tsx'],
        env: { HOME: '/h' },
        preload: PRELOAD,
        directory,
      }),
    ).toStrictEqual({
      args: ['--import', pathToFileURL(PRELOAD).href, '--import', 'tsx'],
      env: { HOME: '/h' },
      legacy: [],
    })
    expect(
      placeTestPreload({
        env: { NODE_OPTIONS: '-r ./a.cjs', HOME: '/h' },
        flags: ['--expose-gc'],
        preload: PRELOAD,
        directory,
      }),
    ).toStrictEqual({
      env: { NODE_OPTIONS: `--require="${PRELOAD}" -r ./a.cjs`, HOME: '/h' },
      args: ['--expose-gc'],
      legacy: [],
    })
    expect(existsSync(path.join(directory, 'preload.cjs'))).toBe(false)
  })

  it('requires the preload through a module of its own first with a legacy loader of the flags or of NODE_OPTIONS', async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'mootant-place-'))
    let shim = path.join(directory, 'preload.cjs')

    expect(
      placeTestPreload({
        flags: ['--experimental-loader', './a.mjs', '--loader=./b.mjs'],
        env: { HOME: '/h' },
        preload: PRELOAD,
        directory,
      }),
    ).toStrictEqual({
      args: [
        '--require',
        shim,
        '--experimental-loader',
        './a.mjs',
        '--loader=./b.mjs',
      ],
      legacy: ['./a.mjs', './b.mjs'],
      env: { HOME: '/h' },
    })
    expect(
      placeTestPreload({
        env: { NODE_OPTIONS: '-r ./c.cjs --loader ./d.mjs' },
        flags: ['--expose-gc'],
        preload: PRELOAD,
        directory,
      }),
    ).toStrictEqual({
      env: { NODE_OPTIONS: '-r ./c.cjs --loader ./d.mjs' },
      args: ['--require', shim, '--expose-gc'],
      legacy: ['./d.mjs'],
    })
    expect(existsSync(shim)).toBe(true)
  })
})
