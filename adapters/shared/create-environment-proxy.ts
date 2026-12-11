import type { EnvironmentProxyState } from './types/environment-proxy-state'
import type { EnvironmentListing } from './types/environment-listing'

import { ENVIRONMENT_SLOT } from './environment-slot'

/**
 * What a trap reads of a name: its descriptor, whether it exists, or its value.
 */
type ReadKind = 'descriptor' | 'presence' | 'value'

/**
 * Wraps an object of environment variables, or of other values code reads by
 * name, in a proxy that reports to the receiver of the state the names read and
 * `*` when they are listed. Reads in the same synchronous run after a listing
 * are part of that `*` and are not reported, but for the variables the state
 * names as counted by name only (`byName`): a read of one is reported unless it
 * is a read of a listing that goes through every name it returned, in order, as
 * spreading, `Object.keys`, `JSON.stringify` and `for...in` do. Such a listing
 * asks for the descriptor of each name but those rest destructuring took right
 * before, and reads each value either right after its descriptor, with a second
 * look at the descriptor allowed, or after all descriptors; reads another proxy
 * makes for its reads are part of it. The reads of a listing that stops short
 * are reported at the end of the synchronous run, and a question whether a name
 * exists is never part of a listing. While the state is `late`, as after the
 * end record of a test process, which may end before a listing does, each read
 * of a variable counted by name only is reported at once, a read of a listing
 * too. The fields of the state are read at every trap, since their owner
 * replaces them later.
 *
 * @param target - Object to wrap.
 * @param state - Tracking state; `listing` is written here too.
 * @returns Object that reads and writes through to the target and reports what
 *   code reads; a write made through an object that inherits from it goes to
 *   that object, as on the target. It answers that it has `ENVIRONMENT_SLOT`,
 *   so a caller can tell it from a plain object.
 */
export function createEnvironmentProxy(
  target: object,
  state: EnvironmentProxyState,
): object {
  /**
   * A test's fake timers replace the global after this.
   */
  let schedule = queueMicrotask
  /**
   * Names read by value through this proxy since its last other read, which
   * rest destructuring of it takes before it lists it.
   */
  let taken = new Set<string>()
  /**
   * Reports the reads of a listing that did not go through every name.
   *
   * @param listing - Listing to end.
   */
  function flush(listing: EnvironmentListing): void {
    for (let name of listing.deferred) {
      state.record?.(name)
    }
    listing.deferred = []
  }
  /**
   * Makes a read of a name and reports it while no listing is under way, or,
   * during one, when it counts by name only and is not a read of the listing,
   * whose reads of such names wait until it goes through every name, unless the
   * state is `late`, which reports them at once; while a read of the listing is
   * made, another proxy reading the same name for it counts as part of it too.
   *
   * @param name - Property key read.
   * @param kind - What the read asks of the name.
   * @param read - Makes the read.
   * @returns What the read gives.
   */
  function track<T>(name: string | symbol, kind: ReadKind, read: () => T): T {
    let { listing } = state
    if (typeof name !== 'string' || listing?.nested === name) {
      return read()
    }
    let reported = !state.ignored.has(name)
    if (listing === null || !isListed(listing, name, kind)) {
      if (kind === 'value') {
        taken.add(name)
      } else {
        taken.clear()
      }
      if (reported && (listing === null || state.byName.has(name))) {
        state.record?.(name)
      }
      return read()
    }
    taken.clear()
    if (reported && state.byName.has(name)) {
      if (state.late) {
        state.record?.(name)
      } else {
        listing.deferred.push(name)
      }
    }
    if (isComplete(listing)) {
      listing.deferred = []
    }
    let { nested } = listing
    listing.nested = name
    try {
      return read()
    } finally {
      listing.nested = nested
    }
  }
  let proxy: object = new Proxy(target, {
    ownKeys: object => {
      if (state.listing === null) {
        schedule(() => {
          if (state.listing !== null) {
            flush(state.listing)
          }
          state.listing = null
        })
      } else {
        flush(state.listing)
      }
      state.record?.('*')
      let keys = Reflect.ownKeys(object)
      state.listing = {
        names: keys.filter(key => typeof key === 'string'),
        described: 0,
        unread: null,
        nested: null,
        deferred: [],
        last: null,
        copied: 0,
        next: 0,
        taken,
      }
      taken = new Set()
      return keys
    },
    has: (object, name) =>
      track(
        name,
        'presence',
        () => name === ENVIRONMENT_SLOT || Reflect.has(object, name),
      ),
    getOwnPropertyDescriptor: (object, name) =>
      track(name, 'descriptor', () =>
        Reflect.getOwnPropertyDescriptor(object, name),
      ),
    // eslint-disable-next-line typescript/max-params -- A proxy's set trap takes four parameters.
    set: (object, name, value, receiver) =>
      Reflect.set(object, name, value, receiver === proxy ? object : receiver),
    get: (object, name) =>
      track(name, 'value', () => Reflect.get(object, name) as unknown),
  })
  return proxy
}

/**
 * Tells whether a read may be a read of a listing, and moves the listing on: a
 * descriptor of the next name, passing names rest destructuring took, while the
 * listing read no value yet or the value of every name it asked the descriptor
 * of; a second look at the descriptor the listing just asked for, as a guarded
 * `for...in` takes; a value right after the descriptor of the same name, while
 * the listing read the value of every earlier one; or, after the descriptors of
 * all names, the value of the next name in order right after the value of the
 * one before.
 *
 * @param listing - Listing under way.
 * @param name - Name read.
 * @param kind - What the read asks of the name.
 * @returns Whether the read may be a read of the listing.
 */
function isListed(
  listing: EnvironmentListing,
  name: string,
  kind: ReadKind,
): boolean {
  let { names, last } = listing
  if (
    kind !== 'presence' &&
    last?.name === name &&
    !last.value &&
    listing.copied === listing.described - 1
  ) {
    if (kind === 'value') {
      listing.copied += 1
      listing.last = { value: true, name }
    }
    return true
  }
  listing.last = null
  if (kind === 'descriptor') {
    let index = listing.next
    while (
      index < names.length &&
      names[index] !== name &&
      listing.taken.has(names[index]!)
    ) {
      index += 1
    }
    if (
      names[index] !== name ||
      listing.unread !== null ||
      (listing.copied !== 0 && listing.copied !== listing.described)
    ) {
      return false
    }
    listing.next = index + 1
    listing.described += 1
    listing.last = { value: false, name }
    return true
  }
  if (kind !== 'value' || last === null) {
    return false
  }
  if (
    listing.unread === null &&
    !last.value &&
    listing.copied === 0 &&
    listing.described === names.length
  ) {
    listing.unread = new Set(names)
  }
  if (listing.unread?.delete(name) !== true) {
    return false
  }
  listing.copied += 1
  listing.last = { value: true, name }
  return true
}

/**
 * Tells whether a listing asked for the descriptor of every name it returned
 * but those rest destructuring took.
 *
 * @param listing - Listing under way.
 * @returns Whether the descriptors are all read.
 */
function isDescribed(listing: EnvironmentListing): boolean {
  let { names, next } = listing
  while (next < names.length && listing.taken.has(names[next]!)) {
    next += 1
  }
  return next === names.length
}

/**
 * Tells whether a listing went through every name it returned: it asked for the
 * descriptor of each but those rest destructuring took, and read either no
 * value or the value of each.
 *
 * @param listing - Listing under way.
 * @returns Whether the listing is complete.
 */
function isComplete(listing: EnvironmentListing): boolean {
  return (
    isDescribed(listing) &&
    (listing.copied === 0 || listing.copied === listing.described)
  )
}
