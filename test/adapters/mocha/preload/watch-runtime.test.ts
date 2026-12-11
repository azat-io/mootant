import { afterEach, describe, expect, it } from 'vitest'

import type { MochaRecord } from '../../../../adapters/mocha/types/mocha-record'

import { installMutantRuntime } from '../../../../core/runtime/install-mutant-runtime'
import { watchRuntime } from '../../../../adapters/mocha/preload/watch-runtime'
import { isHitLimitError } from '../../../../core/runtime/is-hit-limit-error'

/**
 * Installs a runtime with the given mutant and hit limit, and watches it.
 *
 * @param active - Id of the active mutant, or null.
 * @param hitLimit - Evaluations allowed.
 * @returns The runtime and the records the watcher wrote.
 */
function watch(
  active: string | null,
  hitLimit: number,
): {
  runtime: ReturnType<typeof installMutantRuntime>
  records: MochaRecord[]
} {
  let runtime = installMutantRuntime()
  let records: MochaRecord[] = []
  runtime.active = active
  runtime.hitLimit = hitLimit
  watchRuntime(runtime, record => {
    records.push(record)
  })
  return { runtime, records }
}

describe('watchRuntime', () => {
  afterEach(() => {
    Reflect.deleteProperty(globalThis, '__mootant')
  })

  it('writes the count at the first evaluation of the active site only', () => {
    let { runtime, records } = watch('m', Infinity)
    let results = ['a', 'm', 'b', 'm'].map(id => runtime.hit(id))

    expect(results).toStrictEqual([false, true, false, true])
    expect(runtime.reached).toBe(true)
    expect(records).toStrictEqual([{ kind: 'reached', hits: 2 }])
  })

  it('watches the evaluations of several removals too', () => {
    let { runtime, records } = watch('c', Infinity)

    expect(runtime.hitAny(['a', 'b'])).toBe(false)
    expect(runtime.hitAny(['c', 'd'])).toBe(true)
    expect(records).toStrictEqual([{ kind: 'reached', hits: 3 }])
  })

  it('writes the count once, before the evaluation that passes the limit throws', () => {
    let { runtime, records } = watch('m', 2)
    runtime.hit('a')
    runtime.hit('b')

    expect(records).toStrictEqual([])

    let thrown: unknown[] = []
    for (let id of ['m', 'c']) {
      try {
        runtime.hit(id)
      } catch (error) {
        thrown.push(error)
      }
    }

    expect(thrown.map(error => isHitLimitError(error))).toStrictEqual([
      true,
      true,
    ])
    expect(records).toStrictEqual([{ kind: 'crossed', hits: 3 }])
    expect(runtime.reached).toBe(false)
  })

  it('writes both records when the limit passes after the reach', () => {
    let { runtime, records } = watch('m', 1)
    runtime.hit('m')

    expect(() => runtime.hit('m')).toThrow('after 1 evaluations')
    expect(records).toStrictEqual([
      { kind: 'reached', hits: 1 },
      { kind: 'crossed', hits: 2 },
    ])
  })
})
