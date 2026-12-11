import { describe, expect, it, vi } from 'vitest'

import type { EnvironmentProxyState } from '../../../adapters/shared/types/environment-proxy-state'

import { createEnvironmentProxy } from '../../../adapters/shared/create-environment-proxy'
import { ENVIRONMENT_SLOT } from '../../../adapters/shared/environment-slot'

/**
 * Creates a state that records into a list.
 *
 * @param names - Receives the names reported.
 * @returns The state, with nothing ignored, no listing under way, and `A`, `B`
 *   and `C` counted by name only.
 */
function createState(names: string[]): EnvironmentProxyState {
  return {
    record: name => {
      names.push(name)
    },
    byName: new Set(['A', 'B', 'C']),
    ignored: new Set(),
    listing: null,
  }
}

/**
 * Lets the current synchronous run end, so a listing of the variables no longer
 * covers the names read after it.
 */
async function nextRun(): Promise<void> {
  await Promise.resolve()
}

describe('createEnvironmentProxy', () => {
  it('reports a name read, tested or asked for its descriptor', () => {
    let names: string[] = []
    let proxy = createEnvironmentProxy({ A: '1' }, createState(names))

    expect(Reflect.get(proxy, 'A')).toBe('1')
    expect(Reflect.has(proxy, 'A')).toBe(true)
    expect(Reflect.has(proxy, 'B')).toBe(false)
    expect(Reflect.getOwnPropertyDescriptor(proxy, 'C')).toBeUndefined()
    expect(names).toStrictEqual(['A', 'A', 'B', 'C'])
  })

  it('writes through to the target and reports nothing', () => {
    let names: string[] = []
    let target: Record<string, string> = {}
    let proxy = createEnvironmentProxy(target, createState(names))

    expect(Reflect.set(proxy, 'A', '1')).toBe(true)
    expect(target).toStrictEqual({ A: '1' })
    expect(names).toStrictEqual([])
  })

  it('gives a name set on an object that inherits from it to that object, as process.env does', () => {
    let names: string[] = []
    let target: Record<string, string> = {}
    let proxy = createEnvironmentProxy(target, createState(names))
    let inheriting = Object.create(proxy) as Record<string, string>
    inheriting['A'] = '1'

    expect(target).toStrictEqual({})
    expect(Object.hasOwn(inheriting, 'A')).toBe(true)
    expect(names).toStrictEqual([])
  })

  it('reports no symbol and no ignored name', () => {
    let names: string[] = []
    let state = createState(names)
    state.ignored = new Set(['IGNORED'])
    let proxy = createEnvironmentProxy({ IGNORED: '1' }, state)

    expect(Reflect.get(proxy, Symbol.iterator)).toBeUndefined()
    expect(Reflect.get(proxy, 'IGNORED')).toBe('1')
    expect(names).toStrictEqual([])
  })

  it('answers that it has the slot, which the target does not', () => {
    let names: string[] = []
    let target = {}
    let proxy = createEnvironmentProxy(target, createState(names))

    expect(Reflect.has(proxy, ENVIRONMENT_SLOT)).toBe(true)
    expect(Reflect.has(proxy, Symbol.iterator)).toBe(false)
    expect(Reflect.has(target, ENVIRONMENT_SLOT)).toBe(false)
    expect(names).toStrictEqual([])
  })

  it('reports each listing and none of its reads, but a variable read by name right after it', async () => {
    let names: string[] = []
    let state = createState(names)
    let proxy = createEnvironmentProxy({ B: '2', A: '1' }, state)

    expect(Object.keys(proxy)).toStrictEqual(['B', 'A'])
    expect({ ...proxy }).toStrictEqual({ B: '2', A: '1' })
    expect(names).toStrictEqual(['*', '*'])

    expect(Reflect.get(proxy, 'A')).toBe('1')
    expect(state.listing).not.toBeNull()
    expect(names).toStrictEqual(['*', '*', 'A'])

    await nextRun()

    expect(state.listing).toBeNull()
  })

  it('takes the reads of copies of every variable as part of the listing', () => {
    let names: string[] = []
    let proxy = createEnvironmentProxy(
      { C: '3', B: '2', A: '1' },
      createState(names),
    )
    let copy: Record<string, unknown> = {}
    for (let name in proxy) {
      copy[name] = Reflect.get(proxy, name)
    }
    let { B, ...rest } = proxy as Record<string, string>
    let assigned: Record<string, unknown> = {}

    expect(Object.assign(assigned, proxy)).toStrictEqual({
      C: '3',
      B: '2',
      A: '1',
    })
    expect(Object.entries(proxy)).toHaveLength(3)
    expect(Object.values(proxy)).toStrictEqual(['3', '2', '1'])
    expect(copy).toStrictEqual({ C: '3', B: '2', A: '1' })
    expect([B, rest]).toStrictEqual(['2', { C: '3', A: '1' }])
    expect(names).toStrictEqual(['*', 'B', '*', '*', '*', '*'])
  })

  it('takes a for...in copy that checks each name with Object.hasOwn as part of the listing', () => {
    let names: string[] = []
    let proxy = createEnvironmentProxy(
      { C: '3', B: '2', A: '1' },
      createState(names),
    )
    let copy: Record<string, unknown> = {}
    for (let name in proxy) {
      if (Object.hasOwn(proxy, name)) {
        copy[name] = Reflect.get(proxy, name)
      }
    }

    expect(copy).toStrictEqual({ C: '3', B: '2', A: '1' })
    expect(names).toStrictEqual(['*'])
  })

  it('reports a variable read after a listing that read no values, even the last one it listed', () => {
    let names: string[] = []
    let proxy = createEnvironmentProxy(
      { C: '3', B: '2', A: '1' },
      createState(names),
    )

    expect(Object.keys(proxy)).toStrictEqual(['C', 'B', 'A'])
    expect(Reflect.get(proxy, 'A')).toBe('1')
    expect(Reflect.get(proxy, 'C')).toBe('3')

    let read: unknown[] = []
    for (let name in proxy) {
      if (name === 'B') {
        read.push(Reflect.get(proxy, name))
      }
    }

    expect(read).toStrictEqual(['2'])
    expect(names).toStrictEqual(['*', 'A', 'C', '*', 'B'])
  })

  it('takes the values a listing reads after all descriptors as part of it, as JSON.stringify reads them', async () => {
    let names: string[] = []
    let proxy = createEnvironmentProxy(
      { C: '3', B: '2', A: '1' },
      createState(names),
    )
    let copy: Record<string, unknown> = {}
    for (let name of Object.keys(proxy)) {
      copy[name] = Reflect.get(proxy, name)
    }

    expect(JSON.stringify(proxy)).toBe('{"C":"3","B":"2","A":"1"}')
    expect(copy).toStrictEqual({ C: '3', B: '2', A: '1' })

    await nextRun()

    expect(names).toStrictEqual(['*', '*'])
  })

  it('reports a variable read by name after a listing even when it is the first one listed', async () => {
    let names: string[] = []
    let proxy = createEnvironmentProxy(
      { C: '3', B: '2', A: '1' },
      createState(names),
    )

    expect(Object.keys(proxy)).toStrictEqual(['C', 'B', 'A'])
    expect(Reflect.get(proxy, 'C')).toBe('3')
    expect(names).toStrictEqual(['*'])

    await nextRun()

    expect(names).toStrictEqual(['*', 'C'])

    expect(Object.keys(proxy)).toStrictEqual(['C', 'B', 'A'])
    expect(Reflect.get(proxy, 'A')).toBe('1')
    expect(Reflect.get(proxy, 'C')).toBe('3')
    expect(Reflect.get(proxy, 'A')).toBe('1')
    expect(names).toStrictEqual(['*', 'C', '*', 'A'])

    await nextRun()

    expect(names).toStrictEqual(['*', 'C', '*', 'A', 'A', 'C'])
  })

  it('reports each read of a variable counted by name at once while the state is late, those a listing takes too', async () => {
    let names: string[] = []
    let state = createState(names)
    state.late = true
    let proxy = createEnvironmentProxy({ D: '4', C: '3' }, state)

    expect(Object.keys(proxy)).toStrictEqual(['D', 'C'])
    expect(names).toStrictEqual(['*', 'C'])

    expect(Reflect.get(proxy, 'C')).toBe('3')
    expect(names).toStrictEqual(['*', 'C', 'C'])

    await nextRun()

    expect(names).toStrictEqual(['*', 'C', 'C'])
  })

  it('takes the values JSON.stringify reads as part of the listing after a variable was read by name', async () => {
    let names: string[] = []
    let proxy = createEnvironmentProxy(
      { C: '3', B: '2', A: '1' },
      createState(names),
    )

    expect(Reflect.get(proxy, 'B')).toBe('2')
    expect(JSON.stringify(proxy)).toBe('{"C":"3","B":"2","A":"1"}')

    await nextRun()

    expect(names).toStrictEqual(['B', 'toJSON', '*'])
  })

  it('takes values read after all descriptors in any order as part of the listing, as Node reads them sorted on Windows', () => {
    let names: string[] = []
    let proxy = createEnvironmentProxy(
      { C: '3', B: '2', A: '1' },
      createState(names),
    )
    let keys = Object.keys(proxy)
    let values = keys.toSorted().map(name => Reflect.get(proxy, name) as string)

    expect(values).toStrictEqual(['1', '2', '3'])
    expect(names).toStrictEqual(['*'])
  })

  it('reports variables read by name after a listing even when they are the first ones listed, in order', async () => {
    let names: string[] = []
    let proxy = createEnvironmentProxy(
      { C: '3', B: '2', A: '1' },
      createState(names),
    )

    expect(Object.keys(proxy)).toStrictEqual(['C', 'B', 'A'])
    expect(Reflect.get(proxy, 'C')).toBe('3')
    expect(Reflect.get(proxy, 'B')).toBe('2')
    expect(names).toStrictEqual(['*'])

    await nextRun()

    expect(names).toStrictEqual(['*', 'C', 'B'])
  })

  it('reports a descriptor asked for by name after a listing that asked for none', async () => {
    let names: string[] = []
    let proxy = createEnvironmentProxy(
      { C: '3', B: '2', A: '1' },
      createState(names),
    )

    expect(Object.getOwnPropertyNames(proxy)).toStrictEqual(['C', 'B', 'A'])
    expect(Object.getOwnPropertyDescriptor(proxy, 'B')?.value).toBe('2')
    expect(Object.getOwnPropertyDescriptor(proxy, 'C')?.value).toBe('3')
    expect(Reflect.ownKeys(proxy)).toHaveLength(3)
    expect(Object.getOwnPropertyDescriptor(proxy, 'C')?.value).toBe('3')

    await nextRun()

    expect(names).toStrictEqual(['*', 'B', 'C', '*', 'C'])
  })

  it('takes the copy rest destructuring makes as part of the listing, but the names it takes', () => {
    let names: string[] = []
    let proxy = createEnvironmentProxy(
      { C: '3', B: '2', A: '1' },
      createState(names),
    )
    let { A, B, ...rest } = proxy as Record<string, string>

    expect([A, B, rest]).toStrictEqual(['1', '2', { C: '3' }])
    expect(names).toStrictEqual(['A', 'B', '*'])
  })

  it('reports whether a name exists and its descriptor after the listing passed it', () => {
    let names: string[] = []
    let proxy = createEnvironmentProxy({ B: '2', A: '1' }, createState(names))

    expect(Object.keys(proxy)).toStrictEqual(['B', 'A'])
    expect(Reflect.get(proxy, Symbol.iterator)).toBeUndefined()
    expect(Reflect.has(proxy, 'B')).toBe(true)
    expect(Object.hasOwn(proxy, 'B')).toBe(true)
    expect(names).toStrictEqual(['*', 'B', 'B'])
  })

  it('takes what another proxy reads for a read of the listing as part of it', () => {
    let names: string[] = []
    let state = createState(names)
    let target = { B: '2', A: '1' }
    let inner = createEnvironmentProxy(target, state)
    let outer = createEnvironmentProxy(
      new Proxy(target, {
        get: (_, name) => Reflect.get(inner, name) as unknown,
      }),
      state,
    )

    expect({ ...outer }).toStrictEqual({ B: '2', A: '1' })
    expect(names).toStrictEqual(['*'])

    expect(Reflect.get(outer, 'A')).toBe('1')
    expect(names).toStrictEqual(['*', 'A', 'A'])
  })

  it('takes every read of a variable that counts in * during a listing as part of it', () => {
    let names: string[] = []
    let state = createState(names)
    state.byName = new Set()
    let proxy = createEnvironmentProxy({ B: '2', A: '1' }, state)

    expect(Object.keys(proxy)).toStrictEqual(['B', 'A'])
    expect(Reflect.get(proxy, 'A')).toBe('1')
    expect(Reflect.has(proxy, 'C')).toBe(false)
    expect(names).toStrictEqual(['*'])
  })

  it('reads the state at every trap, never a copy of it', async () => {
    let first: string[] = []
    let second: string[] = []
    let state = createState(first)
    let proxy = createEnvironmentProxy({}, state)
    Reflect.get(proxy, 'A')

    state.record = name => {
      second.push(name)
    }
    state.ignored = new Set(['A'])
    Reflect.get(proxy, 'A')
    Reflect.get(proxy, 'B')
    Reflect.has(proxy, 'D')
    Reflect.getOwnPropertyDescriptor(proxy, 'E')

    state.ignored = new Set()
    Reflect.get(proxy, 'A')
    Object.keys(proxy)
    state.listing = null
    await nextRun()

    expect(first).toStrictEqual(['A'])
    expect(second).toStrictEqual(['B', 'D', 'E', 'A', '*'])
    expect(state.listing).toBeNull()
  })

  it('ends a listing after fake timers replace queueMicrotask', async () => {
    let names: string[] = []
    let state = createState(names)
    let proxy = createEnvironmentProxy({ B: '2', A: '1' }, state)
    vi.useFakeTimers({ toFake: ['queueMicrotask'] })
    Object.keys(proxy)
    let timers = vi.getTimerCount()
    await nextRun()
    vi.useRealTimers()

    expect(timers).toBe(0)
    expect(state.listing).toBeNull()
    expect(Reflect.get(proxy, 'A')).toBe('1')
    expect(names).toStrictEqual(['*', 'A'])
  })

  it('records nothing while there is no receiver', () => {
    let state = createState([])
    state.record = null
    let proxy = createEnvironmentProxy({ A: '1' }, state)

    expect(Reflect.get(proxy, 'A')).toBe('1')
    expect(Object.keys(proxy)).toStrictEqual(['A'])
  })
})
