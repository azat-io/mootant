import { describe, expect, it, vi } from 'vitest'

import { scoreNodeTest } from '../../adapters/node-test/score-node-test'
import { getBuiltInAdapters } from '../../cli/get-built-in-adapters'
import { detectVitest } from '../../adapters/vitest/detect-vitest'
import { scoreMocha } from '../../adapters/mocha/score-mocha'
import { scoreJest } from '../../adapters/jest/score-jest'

vi.mock(import('../../adapters/vitest/detect-vitest'))
vi.mock(import('../../adapters/jest/score-jest'))
vi.mock(import('../../adapters/mocha/score-mocha'))
vi.mock(import('../../adapters/node-test/score-node-test'))

describe('getBuiltInAdapters', () => {
  it('detects a supported Vitest from the root', async () => {
    vi.mocked(detectVitest).mockResolvedValue({
      modules: {
        runtime: '/repo/node_modules/vitest/dist/runtime.js',
        vitest: '/repo/node_modules/vitest/dist/index.js',
      },
      node: '/repo/node_modules/vitest/dist/node.js',
      version: '5.0.4',
      available: true,
    })

    await expect(getBuiltInAdapters()['vitest']!.detect('/repo')).resolves.toBe(
      1,
    )
    expect(detectVitest).toHaveBeenCalledExactlyOnceWith('/repo')
  })

  it('does not detect a project without Vitest', async () => {
    vi.mocked(detectVitest).mockResolvedValue({
      available: false,
      modules: null,
      version: null,
      node: null,
    })

    await expect(getBuiltInAdapters()['vitest']!.detect('/repo')).resolves.toBe(
      0,
    )
  })

  it('detects Vitest of another major version, so starting names it', async () => {
    vi.mocked(detectVitest).mockResolvedValue({
      available: false,
      version: '4.1.0',
      modules: null,
      node: null,
    })

    await expect(getBuiltInAdapters()['vitest']!.detect('/repo')).resolves.toBe(
      1,
    )
  })

  it('loads the Vitest adapter with default options', async () => {
    let adapter = await getBuiltInAdapters()['vitest']!.load()

    expect(adapter).toMatchObject({ name: 'vitest', batch: true })
  })
  it('lists Vitest, Jest, Mocha, then node:test, the order of a tie', () => {
    expect(Object.keys(getBuiltInAdapters())).toStrictEqual([
      'vitest',
      'jest',
      'mocha',
      'node-test',
    ])
  })

  it('detects Jest with its score', async () => {
    vi.mocked(scoreJest).mockResolvedValue(1)

    await expect(getBuiltInAdapters()['jest']!.detect('/repo')).resolves.toBe(1)
    expect(scoreJest).toHaveBeenCalledExactlyOnceWith('/repo')
  })

  it('loads the Jest adapter with default options', async () => {
    let adapter = await getBuiltInAdapters()['jest']!.load()

    expect(adapter).toMatchObject({ name: 'jest', batch: false })
  })

  it('detects Mocha with its score', async () => {
    vi.mocked(scoreMocha).mockResolvedValue(2)

    await expect(getBuiltInAdapters()['mocha']!.detect('/repo')).resolves.toBe(
      2,
    )
    expect(scoreMocha).toHaveBeenCalledExactlyOnceWith('/repo')
  })

  it('loads the Mocha adapter with default options', async () => {
    let adapter = await getBuiltInAdapters()['mocha']!.load()

    expect(adapter).toMatchObject({
      parallelUnits: true,
      name: 'mocha',
      batch: false,
    })
  })

  it('detects node:test with its score', async () => {
    vi.mocked(scoreNodeTest).mockResolvedValue(2)

    await expect(
      getBuiltInAdapters()['node-test']!.detect('/repo'),
    ).resolves.toBe(2)
    expect(scoreNodeTest).toHaveBeenCalledExactlyOnceWith('/repo')
  })

  it('loads the node:test adapter with default options', async () => {
    let adapter = await getBuiltInAdapters()['node-test']!.load()

    expect(adapter).toMatchObject({ name: 'node-test', batch: false })
  })
})
