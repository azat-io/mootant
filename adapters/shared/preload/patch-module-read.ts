import { syncBuiltinESMExports } from 'node:module'
import fs from 'node:fs'

import type { SourceSwitcher } from '../types/source-switcher'

/**
 * Pattern of the extensions of TypeScript files.
 */
const TYPESCRIPT_PATTERN = /\.[cm]?tsx?$/u

/**
 * Byte order mark as it appears at the start of a text read as UTF-8.
 */
const BYTE_ORDER_MARK = String.fromCodePoint(0xfe_ff)

/**
 * Patches `Module.prototype.load` to keep the stack of the files Node's
 * CommonJS loader is loading, and `fs.readFileSync` to switch a read of the
 * innermost of them: the first read of the load that gives a string, of exactly
 * that path, when the switch plan names the file (`SourceSwitcher.planned`).
 * Require hooks that compile what the loader read, such as `@babel/register`
 * and ts-node, or that read the file again in its place, such as `tsx/cjs`,
 * then compile the switched text, where `_compile` would get only their output
 * of the original. Every other read gives the file as it is: a Buffer, which
 * takes no turn, a read of another path or outside a load, and a later read of
 * the file while it loads, such as the module's own read of its file. A served
 * TypeScript text starts with a `// @ts-nocheck` line, after its byte order
 * mark and its shebang line if it has them, since the calls of switched code
 * have no types for a hook that type checks what it compiles, as ts-node does.
 * ES modules that import `readFileSync` by name get the patched function too.
 *
 * @param prototype - `Module.prototype` of `node:module`.
 * @param switcher - Switcher of module texts.
 */
export function patchModuleRead(
  prototype: object,
  switcher: SourceSwitcher,
): void {
  /**
   * `Module.prototype.load`, which loads a module from its file.
   */
  type Load = (this: unknown, filename: string) => unknown
  let load = Reflect.get(prototype, 'load') as Load
  let read = fs.readFileSync
  let loading: string[] = []
  /**
   * Loads a module, noting its file while it loads.
   *
   * @param filename - Absolute path of the module.
   * @returns What Node's `load` returns.
   */
  function patchedLoad(this: unknown, filename: string): unknown {
    loading.push(filename)
    try {
      return load.call(this, filename)
    } finally {
      loading.pop()
    }
  }
  /**
   * Reads a file, switched when it is the first string read of the planned
   * module that loads.
   *
   * @param parameters - Arguments of `fs.readFileSync`.
   * @returns What `fs.readFileSync` returns, or the text the switcher gives.
   */
  function patchedRead(
    this: unknown,
    ...parameters: Parameters<typeof read>
  ): ReturnType<typeof read> {
    let result = read.apply(this, parameters)
    let [file] = parameters
    let last = loading.length - 1
    if (
      typeof result !== 'string' ||
      file !== loading[last] ||
      !switcher.planned(file)
    ) {
      return result
    }
    loading[last] = ''
    let text = switcher.switch(file, result)
    if (text === null || !TYPESCRIPT_PATTERN.test(file)) {
      return text ?? result
    }
    let start = text.startsWith(BYTE_ORDER_MARK) ? BYTE_ORDER_MARK.length : 0
    if (text.startsWith('#!', start)) {
      start = text.indexOf('\n', start) + 1
    }
    return `${text.slice(0, start)}// @ts-nocheck\n${text.slice(start)}`
  }
  Reflect.set(prototype, 'load', patchedLoad)
  fs.readFileSync = patchedRead as typeof fs.readFileSync
  syncBuiltinESMExports()
}
