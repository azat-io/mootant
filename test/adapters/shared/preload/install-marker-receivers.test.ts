import { afterEach, describe, expect, it, vi } from 'vitest'

import { installMarkerReceivers } from '../../../../adapters/shared/preload/install-marker-receivers'

/**
 * Receivers on `globalThis` as the calls of switched texts and of mootant's
 * reporter look them up.
 */
let global = globalThis as Record<
  symbol,
  ((value?: unknown) => void) | undefined
>

describe('installMarkerReceivers', () => {
  afterEach(() => {
    Reflect.deleteProperty(globalThis, Symbol.for('mootant.served'))
    Reflect.deleteProperty(globalThis, Symbol.for('mootant.loaded'))
    Reflect.deleteProperty(globalThis, Symbol.for('mootant.reported'))
  })

  it('puts the receivers on globalThis without listing them', () => {
    let served = vi.fn<(file: string) => void>()
    let loaded = vi.fn<() => void>()
    let reported = vi.fn<(record: unknown) => void>()
    installMarkerReceivers({ reported, served, loaded })
    global[Symbol.for('mootant.served')]?.('/a.js')
    global[Symbol.for('mootant.loaded')]?.()
    global[Symbol.for('mootant.reported')]?.({
      kind: 'todo',
      failed: true,
    })

    expect(served).toHaveBeenCalledWith('/a.js')
    expect(reported).toHaveBeenCalledWith({
      kind: 'todo',
      failed: true,
    })
    expect(loaded).toHaveBeenCalledExactlyOnceWith()
    expect(Object.keys(globalThis)).not.toContain('mootant.served')
    expect(
      Object.getOwnPropertyDescriptor(globalThis, Symbol.for('mootant.loaded'))
        ?.enumerable,
    ).toBe(false)
  })

  it('installs no receiver of reporter records when none is given', () => {
    let loaded = vi.fn<() => void>()
    installMarkerReceivers({ served: vi.fn<(file: string) => void>(), loaded })
    global[Symbol.for('mootant.reported')]?.({ kind: 'failure' })
    global[Symbol.for('mootant.loaded')]?.()

    expect(Object.hasOwn(globalThis, Symbol.for('mootant.reported'))).toBe(
      false,
    )
    expect(loaded).toHaveBeenCalledExactlyOnceWith()
  })

  it('installs no receiver of the end of evaluation when none is given', () => {
    let reported = vi.fn<(record: unknown) => void>()
    installMarkerReceivers({
      served: vi.fn<(file: string) => void>(),
      reported,
    })
    global[Symbol.for('mootant.loaded')]?.()
    global[Symbol.for('mootant.reported')]?.({ kind: 'failure' })

    expect(Object.hasOwn(globalThis, Symbol.for('mootant.loaded'))).toBe(false)
    expect(reported).toHaveBeenCalledExactlyOnceWith({ kind: 'failure' })
  })
})
