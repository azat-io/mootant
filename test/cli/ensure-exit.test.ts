import type { MockInstance } from 'vitest'

import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'

import { ensureExit } from '../../cli/ensure-exit'

/**
 * Warning printed once something kept the process running past the limit.
 */
const WARNING =
  '\n▲ The process was still running 10 seconds after the command finished, so mootant ended it with the exit code of the command. Something keeps it running, such as a server, a connection, a timer or a child process that a global setup, a plugin or a configuration file leaves open; running the tests without mootant shows whether the cause is in their setup.'

/**
 * Makes a stream report bytes that its pipe has not taken yet.
 *
 * @param stream - Standard output or standard error.
 * @param length - Bytes the stream still holds.
 */
function holdOutput(stream: NodeJS.WriteStream, length: number): void {
  Object.defineProperty(stream, 'writableLength', {
    configurable: true,
    value: length,
  })
}

describe('ensureExit', () => {
  let setIntervalSpy: MockInstance<typeof setInterval>
  let consoleErrorSpy: MockInstance<typeof console.error>
  let consoleInfoSpy: MockInstance<typeof console.info>
  let consoleWarnSpy: MockInstance<typeof console.warn>
  let stdoutWriteSpy: MockInstance
  let stderrWriteSpy: MockInstance

  /**
   * Callbacks of the writes to standard error that have not ended yet.
   */
  let writes: (() => void)[] = []

  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubEnv('NO_COLOR', '1')
    vi.stubEnv('TERM', 'xterm-256color')
    setIntervalSpy = vi.spyOn(globalThis, 'setInterval')
    vi.spyOn(process, 'exit').mockImplementation(() => undefined as never)
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    consoleInfoSpy = vi.spyOn(console, 'info').mockImplementation(() => {})
    consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    stdoutWriteSpy = vi.spyOn(process.stdout, 'write')
    stderrWriteSpy = vi.spyOn(process.stderr, 'write').mockImplementation(((
      _chunk: string,
      callback: () => void,
    ) => {
      writes.push(callback)
      return true
    }) as never)
    holdOutput(process.stdout, 0)
    holdOutput(process.stderr, 0)
  })

  afterEach(() => {
    Reflect.deleteProperty(process.stdout, 'writableLength')
    Reflect.deleteProperty(process.stderr, 'writableLength')
    process.exitCode = undefined
    writes = []
    /* Cspell:disable-next-line */
    vi.unstubAllEnvs()
    /**
     * Mocks go first: restored after the real timers, the spy of `setInterval`
     * would put the fake one back.
     */
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it.each([{ code: undefined }, { code: 1 }])(
    'warns and ends the process 10 seconds after the command with exitCode $code',
    ({ code }) => {
      process.exitCode = code
      ensureExit()
      vi.advanceTimersByTime(9999)

      expect(consoleWarnSpy).not.toHaveBeenCalled()
      expect(stderrWriteSpy).not.toHaveBeenCalled()

      vi.advanceTimersByTime(1)

      expect(consoleWarnSpy).toHaveBeenCalledExactlyOnceWith(WARNING)
      expect(stderrWriteSpy).toHaveBeenCalledExactlyOnceWith(
        '',
        expect.any(Function),
      )
      expect(process.exit).not.toHaveBeenCalled()

      writes[0]!()

      expect(process.exit).toHaveBeenCalledExactlyOnceWith()
      expect(process.exitCode).toBe(code)
      expect(consoleWarnSpy.mock.invocationCallOrder[0]).toBeLessThan(
        stderrWriteSpy.mock.invocationCallOrder[0]!,
      )
      expect(consoleErrorSpy).not.toHaveBeenCalled()
      expect(consoleInfoSpy).not.toHaveBeenCalled()
      expect(stdoutWriteSpy).not.toHaveBeenCalled()
    },
  )

  it('arms one timer that does not hold the process', () => {
    ensureExit()

    expect(setIntervalSpy).toHaveBeenCalledExactlyOnceWith(
      expect.any(Function),
      10_000,
    )
    expect(
      (setIntervalSpy.mock.results[0]!.value as NodeJS.Timeout).hasRef(),
    ).toBe(false)
  })

  it.each([{ stream: 'stdout' }, { stream: 'stderr' }] as const)(
    'waits while $stream holds output its pipe has not taken, then ends the process',
    ({ stream }) => {
      holdOutput(process[stream], 1)
      ensureExit()
      vi.advanceTimersByTime(20_000)

      expect(consoleWarnSpy).not.toHaveBeenCalled()
      expect(stderrWriteSpy).not.toHaveBeenCalled()

      holdOutput(process[stream], 0)
      vi.advanceTimersByTime(9999)

      expect(consoleWarnSpy).not.toHaveBeenCalled()

      vi.advanceTimersByTime(1)
      writes[0]!()

      expect(consoleWarnSpy).toHaveBeenCalledExactlyOnceWith(WARNING)
      expect(process.exit).toHaveBeenCalledExactlyOnceWith()
    },
  )

  it('warns once and leaves no timer while its warning is written', () => {
    ensureExit()
    vi.advanceTimersByTime(10_000)

    expect(vi.getTimerCount()).toBe(0)

    vi.advanceTimersByTime(20_000)

    expect(consoleWarnSpy).toHaveBeenCalledExactlyOnceWith(WARNING)
    expect(stderrWriteSpy).toHaveBeenCalledExactlyOnceWith(
      '',
      expect.any(Function),
    )
    expect(process.exit).not.toHaveBeenCalled()

    writes[0]!()

    expect(process.exit).toHaveBeenCalledExactlyOnceWith()
  })
})
