import type { RunnerTestCase, RunnerTestFile } from 'vitest'

import { describe, expect, it, vi } from 'vitest'

import { installTryHook } from '../../../../adapters/vitest/worker/install-try-hook'

describe('installTryHook', () => {
  it('adds an outermost aroundEach hook without a timeout', async () => {
    /**
     * `aroundEach` hook as Vitest calls it.
     */
    type AroundHook = (
      runTest: () => Promise<void>,
      context: { task: RunnerTestCase },
    ) => Promise<void>
    let user: AroundHook = runTest => runTest()
    let hooks: { aroundEach: AroundHook[] } = { aroundEach: [user] }
    let file = {} as RunnerTestFile
    let getSuiteHooks = vi.fn(() => hooks as never)
    let order: string[] = []
    let test = { id: 't' } as RunnerTestCase
    installTryHook(
      file,
      async (started, runTest) => {
        order.push(`start ${started.id}`)
        await runTest()
        order.push('end')
      },
      getSuiteHooks,
    )

    expect(getSuiteHooks).toHaveBeenCalledWith(file)

    expect(hooks.aroundEach).toHaveLength(2)
    expect(hooks.aroundEach[1]).toBe(user)

    let [hook] = hooks.aroundEach
    await hook!(
      () => {
        order.push('run')
        return Promise.resolve()
      },
      { task: test },
    )

    expect(order).toStrictEqual(['start t', 'run', 'end'])
    expect(Reflect.get(hook!, Symbol.for('VITEST_AROUND_TIMEOUT'))).toBe(0)
  })

  it('leaves a file without hooks alone', () => {
    let around = vi.fn()

    expect(() => {
      installTryHook({} as RunnerTestFile, around, () => undefined as never)
    }).not.toThrow()
    expect(around).not.toHaveBeenCalled()
  })
})
