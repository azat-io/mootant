import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { writeFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { importVitest } from '../../../../adapters/vitest/worker/import-vitest'

/**
 * Temporary directory with the stand-ins of Vitest's entries.
 */
let directory = ''

describe('importVitest', () => {
  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'mootant-import-vitest-'))
  })

  afterEach(async () => {
    /* Cspell:disable-next-line */
    vi.unstubAllEnvs()
    await rm(directory, { recursive: true, force: true })
  })

  it('imports the files named in the environment and removes it', async () => {
    let vitest = path.join(directory, 'index.mjs')
    let runtime = path.join(directory, 'runtime.mjs')
    await writeFile(vitest, 'export class TestRunner { static id = 7 }\n')
    await writeFile(runtime, 'export let builtinEnvironments = { node: 1 }\n')
    vi.stubEnv('MOOTANT_VITEST', JSON.stringify({ runtime, vitest }))

    let result = await importVitest()

    expect(result.builtinEnvironments).toStrictEqual({ node: 1 })
    expect(Reflect.get(result.TestRunner, 'id')).toBe(7)
    expect(process.env['MOOTANT_VITEST']).toBeUndefined()
  })
})
