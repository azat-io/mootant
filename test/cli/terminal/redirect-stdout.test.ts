import type { MockInstance } from 'vitest'

import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'

import { redirectStdout } from '../../../cli/terminal/redirect-stdout'

describe('redirectStdout', () => {
  let stdoutWrite: MockInstance<typeof process.stdout.write>
  let stderrWrite: MockInstance<typeof process.stderr.write>

  beforeEach(() => {
    stdoutWrite = vi
      .spyOn(process.stdout, 'write')
      .mockImplementation(() => true)
    stderrWrite = vi
      .spyOn(process.stderr, 'write')
      .mockImplementation(() => true)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('sends every write to stderr as it is until stdout is put back', () => {
    let restore = redirectStdout()
    let bytes = Buffer.from('я\n')

    expect(process.stdout.write('a\n')).toBe(true)
    expect(process.stdout.write(bytes.subarray(0, 1))).toBe(true)
    expect(process.stdout.write(bytes.subarray(1))).toBe(true)

    restore()
    process.stdout.write('c\n')

    expect(stderrWrite.mock.calls).toStrictEqual([
      ['a\n'],
      [bytes.subarray(0, 1)],
      [bytes.subarray(1)],
    ])
    expect(stdoutWrite).toHaveBeenCalledExactlyOnceWith('c\n')
    expect(process.stdout.write).toBe(stdoutWrite)
  })

  it('passes the encoding and the callback of a write on', () => {
    let restore = redirectStdout()
    let callback = vi.fn<(error?: Error | null) => void>()

    process.stdout.write('6869', 'hex', callback)
    restore()

    expect(stderrWrite).toHaveBeenCalledExactlyOnceWith('6869', 'hex', callback)
    expect(stdoutWrite).not.toHaveBeenCalled()
  })

  it('returns true when stderr asks to wait for a drain', () => {
    stderrWrite.mockReturnValue(false)
    let restore = redirectStdout()

    expect(process.stdout.write('a\n')).toBe(true)

    restore()
  })
})
