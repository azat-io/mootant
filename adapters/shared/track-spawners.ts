import { syncBuiltinESMExports } from 'node:module'
import childProcess from 'node:child_process'
import { promisify } from 'node:util'

/**
 * Functions of `node:child_process` that start a process; it gets the variables
 * of the process when the options own no `env` or a falsy one.
 */
const SPAWNERS = [
  'execFileSync',
  'spawnSync',
  'execFile',
  'execSync',
  'spawn',
  'exec',
  'fork',
]

/**
 * Key of the state on `globalThis`, so the functions are wrapped once in a
 * process, whatever module loads this one.
 */
const SPAWNER_SLOT = Symbol.for('mootant.spawners')

/**
 * What the wrappers of a process report to.
 */
interface SpawnerSlot {
  /**
   * Variables the process set for its own use, by name, with the value set
   * (`own`) and the one from before (`user`), which a child gets in its place.
   */
  kept: Map<string, { user: undefined | string; own: string }>

  /**
   * Receives `*` while it is the current receiver, or null.
   */
  record: ((name: string) => void) | null

  /**
   * Wrapper of every function of `node:child_process` wrapped so far, by the
   * function and by the wrapper itself, so no function is wrapped twice.
   */
  wrappers: WeakMap<Spawner, Spawner>

  /**
   * Whether code made the promisified form of `execFile` or `exec` before the
   * functions were wrapped: Node keeps it and hands it out again, and it starts
   * processes with the variables of the process without the wrappers.
   */
  early: boolean

  /**
   * `process.env` as Node made it, which a child gets when the options name it,
   * whatever stands in place of `process.env` now.
   */
  real: object
}

/**
 * Function of `node:child_process` that starts a process.
 */
type Spawner = (...parameters: unknown[]) => unknown

/**
 * Makes the functions of `node:child_process` that start a process report `*`
 * before they start one with the variables of the process: options that are
 * missing, own no `env` or a falsy one, as Node reads only an own one and takes
 * `process.env` in place of a falsy one, or name `process.env` itself, since
 * Node passes the variables on without reading them where tracking sees it. The
 * functions are wrapped once in a process, with their `util.promisify.custom`
 * too; later calls only replace the receiver. A promisified `execFile` or
 * `exec` made before the first call, as a preload may make and hand to tests
 * through a global, starts processes without the wrappers, which only the
 * caller can make up for; a function a preload put in place of one with no
 * promisified form of its own is wrapped as it is. A variable set through `own`
 * is the process's own, and no child gets it: a wrapper that starts a process
 * with variables that hold the value set, as `process.env` or a copy of it,
 * gives the child the value from before instead, or no such variable when there
 * was none.
 *
 * @param real - `process.env` as Node made it; the one of the first call
 *   applies.
 * @param record - Receives `*` while it is the current receiver; the next call
 *   replaces it, and null stops recording.
 * @param own - Variables to set in `real` for the process's own use.
 * @returns Whether such a promisified function was made before the first call,
 *   so that any process may get the variables with no word.
 */
export function trackSpawners(
  real: object,
  record: ((name: string) => void) | null,
  own: Record<string, string> = {},
): boolean {
  let global = globalThis as { [SPAWNER_SLOT]?: SpawnerSlot }
  let slot = global[SPAWNER_SLOT]
  if (slot === undefined) {
    slot = {
      early: ['execFile', 'exec'].some(name => {
        let custom: unknown = Reflect.get(
          Reflect.get(childProcess, name) as object,
          promisify.custom,
        )
        return (
          typeof custom === 'function' &&
          Reflect.get(custom, promisify.custom) === custom
        )
      }),
      wrappers: new WeakMap(),
      kept: new Map(),
      record: null,
      real,
    }
    global[SPAWNER_SLOT] = slot
    for (let name of SPAWNERS) {
      let original = Reflect.get(childProcess, name) as Spawner
      Reflect.set(childProcess, name, wrapSpawner(original, slot))
    }
    syncBuiltinESMExports()
  }
  slot.record = record
  for (let [name, value] of Object.entries(own)) {
    slot.kept.set(name, {
      user: Reflect.get(slot.real, name) as undefined | string,
      own: value,
    })
    Reflect.set(slot.real, name, value)
  }
  return slot.early
}

/**
 * Wraps a function of `node:child_process` so it reports `*` before it starts a
 * process with the variables of the process. While it calls the function, the
 * variables Node gives the child, an `env` that the options own, unless it is
 * falsy, or else `process.env`, as Node reads only an own one and takes
 * `process.env` in place of a falsy one, hold the value from before in place of
 * each value the process set for its own use, or lack the variable when it had
 * none. `process.env` holds it in place, and the value set is back once the
 * function returns, since Node reads the variables before that. An `env` of the
 * caller's own is never changed: when it holds a value set, Node gets a copy of
 * it with every name it lists, own and inherited, and no prototype, so no value
 * set reaches the child through a frozen or inheriting `env` either, and a
 * variable named `__proto__` still does. Node gets the options as the wrapper
 * read them, once, as one object of their own names, as Node itself spreads
 * them, with that copy as their `env` when one is due. A function is wrapped
 * once: wrapping it again, or wrapping its wrapper, returns the same wrapper,
 * so a function that names itself as its `util.promisify.custom`, as the result
 * of `util.promisify(execFile)` does, gets a wrapper that names itself.
 *
 * @param original - Function to wrap.
 * @param slot - What the wrappers report to.
 * @returns Wrapper with the properties of the function, and its
 *   `util.promisify.custom` wrapped too, since it starts the process without
 *   the function.
 */
function wrapSpawner(original: Spawner, slot: SpawnerSlot): Spawner {
  let known = slot.wrappers.get(original)
  if (known !== undefined) {
    return known
  }
  /**
   * Reports `*` when the process inherits the variables, then calls the
   * function with the process's own variables as they were before.
   *
   * @param parameters - Arguments of the call.
   * @returns What the function returns.
   */
  function wrapper(this: unknown, ...parameters: unknown[]): unknown {
    let options = parameters
      .slice(1)
      .find(
        (value): value is { env?: unknown } =>
          typeof value === 'object' && value !== null && !Array.isArray(value),
      )
    let read = { ...options }
    // eslint-disable-next-line typescript/prefer-nullish-coalescing -- Node takes process.env in place of any falsy env.
    let variables = (read.env || process.env) as Record<string, unknown>
    if (variables === process.env || variables === slot.real) {
      slot.record?.('*')
    }
    let swapped = [...slot.kept].filter(
      ([name, { own }]) => variables[name] === own,
    )
    let called =
      options === undefined ? parameters : (
        parameters.with(parameters.indexOf(options, 1), read)
      )
    if (
      swapped.length > 0 &&
      variables !== process.env &&
      variables !== slot.real
    ) {
      let copy = Object.create(null) as Record<string, unknown>
      for (let name in variables) {
        copy[name] = variables[name]
      }
      read.env = copy
      variables = copy
    }
    for (let [name, { user }] of swapped) {
      if (user === undefined) {
        Reflect.deleteProperty(variables, name)
      } else {
        Reflect.set(variables, name, user)
      }
    }
    try {
      return original.apply(this, called)
    } finally {
      for (let [name, { own }] of swapped) {
        Reflect.set(variables, name, own)
      }
    }
  }
  slot.wrappers.set(original, wrapper)
  slot.wrappers.set(wrapper, wrapper)
  let descriptors = Object.getOwnPropertyDescriptors(original)
  let custom = (descriptors as Record<symbol, PropertyDescriptor | undefined>)[
    promisify.custom
  ]
  if (typeof custom?.value === 'function') {
    custom.value = wrapSpawner(custom.value as Spawner, slot)
  }
  Object.defineProperties(wrapper, descriptors)
  return wrapper
}
