import { writeFile, mkdtemp, rm } from 'node:fs/promises'
import { afterEach, describe, expect, it } from 'vitest'
import { realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { collectNodeTestDependencies } from '../../../adapters/node-test/collect-node-test-dependencies'
import { createNodeTestEnd } from '../../helpers/create-node-test-end'

/**
 * Temporary project of the current test.
 */
let root = ''

describe('collectNodeTestDependencies', () => {
  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('adds the default snapshot file of the test file once, in order', async () => {
    root = realpathSync(await mkdtemp(path.join(tmpdir(), 'mootant-deps-')))
    await writeFile(path.join(root, 'package.json'), '{}')
    let file = path.join(root, 'a.test.js')
    let input = {
      records: [
        { file: path.join(root, 'a.test.js.helper.js'), kind: 'load' as const },
        createNodeTestEnd(),
      ],
      cache: { tsconfigs: new Map(), packages: new Map(), paths: new Map() },
      preload: path.join(root, 'mootant', 'preload', 'preload.js'),
      tsx: false,
      file,
    }

    expect(collectNodeTestDependencies(input)).toStrictEqual([
      file,
      path.join(root, 'a.test.js.helper.js'),
      `${file}.snapshot`,
      path.join(root, 'package.json'),
    ])
    expect(
      collectNodeTestDependencies({
        ...input,
        records: [createNodeTestEnd({ files: [`${file}.snapshot`] })],
      }),
    ).toStrictEqual([file, `${file}.snapshot`, path.join(root, 'package.json')])
    expect(collectNodeTestDependencies({ ...input, records: [] })).toBeNull()
  })
})
