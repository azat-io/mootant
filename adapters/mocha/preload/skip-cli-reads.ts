import path from 'node:path'

/**
 * Variables that differ from one terminal or shell to another and that Mocha's
 * command line reads by name as it starts on Mocha 10 and 11: yargs reads `_`
 * for the name of the script, and `SHELL`, then `ZSH_NAME` when `SHELL` names
 * no zsh, for its completion, each time it makes an instance, and on 10
 * ansi-colors reads `TERM_PROGRAM` as it loads.
 */
const TERMINAL_VARIABLES = ['_', 'SHELL', 'TERM_PROGRAM', 'ZSH_NAME']

/**
 * Leaves out of what a unit records the reads that Mocha's own command line
 * makes of the variables that differ from one terminal or shell to another, so
 * that a run from another terminal or shell keeps its verdicts, while reads of
 * the same names by the project's code still count. On Mocha 10 and 11 the
 * command line, `lib/cli/cli.js`, is a CommonJS module that loads yargs and its
 * other modules and then runs as it loads: it merges the options, sets yargs up
 * and parses the arguments, up to the first `await`, after which the
 * `--require` modules load. So the names are skipped (`InputTracking.skipped`)
 * while `Module.prototype._compile` runs that module, where the only module of
 * the project that runs is a JS rc file, which Mocha's `loadOptions` loads, so
 * the names count again while `loadOptions` runs. Mocha 12's command line is an
 * ES module, which `_compile` never runs, and it reads none of them, so nothing
 * changes there.
 *
 * @param input - Where the project's Mocha is, and what to patch.
 * @param input.prototype - `Module.prototype` of `node:module`.
 * @param input.skipped - Names whose reads the tracking leaves out while they
 *   are in it (`InputTracking.skipped`).
 * @param input.mocha - Absolute real path of `lib/mocha` of the project's
 *   Mocha.
 */
export function skipCliReads(input: {
  skipped: Set<string>
  prototype: object
  mocha: string
}): void {
  let { prototype, skipped } = input
  let directory = path.join(path.dirname(input.mocha), 'cli')
  let cli = path.join(directory, 'cli.js')
  let options = path.join(directory, 'options.js')
  /**
   * `Module.prototype._compile`, which compiles and runs the text of a CommonJS
   * module.
   */
  type Compile = (
    this: unknown,
    ...parameters: [content: string, filename: string, ...rest: unknown[]]
  ) => unknown
  /**
   * `loadOptions` of Mocha's options module, which merges the options.
   */
  type LoadOptions = (this: unknown, ...parameters: unknown[]) => unknown
  let compile = Reflect.get(prototype, '_compile') as Compile
  let skipping = false

  /**
   * Starts or stops leaving out the reads of the names.
   *
   * @param on - Whether to leave them out.
   */
  function skip(on: boolean): void {
    skipping = on
    for (let name of TERMINAL_VARIABLES) {
      if (on) {
        skipped.add(name)
      } else {
        skipped.delete(name)
      }
    }
  }

  /**
   * Makes `loadOptions` of Mocha's options module count the names while it
   * runs.
   *
   * @param exports - Exports of the module.
   */
  function wrapLoadOptions(exports: { loadOptions: LoadOptions }): void {
    let { loadOptions } = exports
    /**
     * Merges the options as Mocha's `loadOptions` does, with the names counted.
     *
     * @param parameters - Arguments of `loadOptions`.
     * @returns What `loadOptions` returns.
     */
    function counted(this: unknown, ...parameters: unknown[]): unknown {
      let before = skipping
      skip(false)
      try {
        return loadOptions.apply(this, parameters)
      } finally {
        skip(before)
      }
    }
    exports.loadOptions = counted
  }

  /**
   * Compiles a module, leaving the names out while it runs Mocha's command
   * line, and wraps `loadOptions` once Mocha's options module ran.
   *
   * @param parameters - Text, path and the rest of Node's arguments.
   * @returns What Node's `_compile` returns.
   */
  function patched(this: unknown, ...parameters: Parameters<Compile>): unknown {
    let [, filename] = parameters
    if (filename !== cli) {
      let result = compile.apply(this, parameters)
      if (filename === options) {
        wrapLoadOptions(
          (this as { exports: { loadOptions: LoadOptions } }).exports,
        )
      }
      return result
    }
    skip(true)
    try {
      return compile.apply(this, parameters)
    } finally {
      skip(false)
    }
  }
  Reflect.set(prototype, '_compile', patched)
}
