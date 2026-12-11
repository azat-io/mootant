import { describe, expect, it, vi } from 'vitest'
import path from 'node:path'

import { trackEnvironment } from '../../../adapters/shared/track-environment'
import { trackFileReads } from '../../../adapters/shared/track-file-reads'
import { trackInputs } from '../../../adapters/shared/track-inputs'

vi.mock(import('../../../adapters/shared/track-environment'), () => ({
  trackEnvironment: vi.fn(() => process.env),
}))

vi.mock(import('../../../adapters/shared/track-file-reads'), () => ({
  trackFileReads: vi.fn<(receiver: unknown) => void>(),
}))

/**
 * Gives the path of a file in the project root.
 *
 * @param name - Path relative to the root.
 * @returns Absolute path.
 */
function file(name: string): string {
  return path.join(path.resolve('/project'), name)
}

describe('trackInputs', () => {
  it('records the files that count, changed files and variables until it stops', () => {
    let root = path.resolve('/project')
    let options = { ignored: ['RUNNER_VARIABLE'] }
    let inputs = trackInputs(
      { directory: path.resolve('/work'), root },
      options,
    )
    let receiver = vi.mocked(trackFileReads).mock.calls[0]![0]!
    let [received, record] = vi.mocked(trackEnvironment).mock.calls[0]!
    receiver.read(file('b.json'))
    receiver.read(file('a.json'))
    receiver.read(root)
    receiver.read(path.resolve('/other/c.json'))
    receiver.read(path.resolve('/work/switched/0.json'))
    receiver.read(file('node_modules/x/index.js'))
    receiver.write(file('a.json'))
    receiver.write(file('out/new.txt'))
    receiver.read(file('out/new.txt'))
    record!('B')
    record!('A')

    expect(received).toBe(options)
    expect(inputs.real).toBe(process.env)
    expect([...inputs.files]).toStrictEqual([
      file('b.json'),
      file('a.json'),
      root,
      path.resolve('/other/c.json'),
      file('node_modules/x/index.js'),
    ])
    expect(inputs.stop()).toStrictEqual({
      files: [
        path.resolve('/other/c.json'),
        root,
        file('a.json'),
        file('b.json'),
        file('node_modules/x/index.js'),
      ],
      modified: [root, file('a.json')],
      environment: ['A', 'B'],
    })
    expect(vi.mocked(trackFileReads)).toHaveBeenLastCalledWith(null)
    expect(vi.mocked(trackEnvironment)).toHaveBeenLastCalledWith(options, null)
  })

  it('returns what was read as stop does, and hands each variable and file read for the first time after follow to its receiver, with no read held back by a listing', () => {
    let options = { ignored: [] }
    let inputs = trackInputs(
      { directory: path.resolve('/work'), root: path.resolve('/project') },
      options,
    )
    let receiver = vi.mocked(trackFileReads).mock.lastCall![0]!
    let record = vi.mocked(trackEnvironment).mock.lastCall![1]!
    let calls = vi.mocked(trackEnvironment).mock.calls.length
    let received: { environment: string[]; files: string[] }[] = []
    receiver.read(file('a.json'))
    record('A')
    let read = inputs.follow(late => {
      received.push(late)
    })
    receiver.read(file('a.json'))
    receiver.read(file('b.json'))
    receiver.read(file('b.json'))
    record('A')
    record('B')
    record('B')
    inputs.skipped.add('C')
    record('C')

    expect(read).toStrictEqual({
      files: [file('a.json')],
      environment: ['A'],
      modified: [],
    })
    expect(vi.mocked(trackEnvironment).mock.calls.slice(calls)).toStrictEqual([
      [{ ...options, late: true }, record],
    ])
    expect(received).toStrictEqual([
      { files: [file('b.json')], environment: [] },
      { environment: ['B'], files: [] },
    ])
    expect(inputs.stop()).toStrictEqual({
      files: [file('a.json'), file('b.json')],
      environment: ['A', 'B'],
      modified: [],
    })
  })

  it('leaves out reads of the skipped names while they are skipped, and records them again after', () => {
    let inputs = trackInputs(
      { directory: path.resolve('/work'), root: path.resolve('/project') },
      { ignored: [] },
    )
    let record = vi.mocked(trackEnvironment).mock.lastCall![1]!
    inputs.skipped.add('SHELL').add('_')
    record('SHELL')
    record('_')
    record('HOME')
    record('*')
    inputs.skipped.delete('SHELL')
    record('SHELL')

    expect(inputs.stop().environment).toStrictEqual(['*', 'HOME', 'SHELL'])
  })
})
