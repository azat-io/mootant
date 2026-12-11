/**
 * Specifier of a module of tsx that registers asynchronous module hooks where
 * Node lacks the fix of its CommonJS module hooks: `tsx` and `tsx/esm`, by name
 * or by the path or URL of their files, `dist/loader.mjs` and
 * `dist/esm/index.mjs`. `tsx/cjs`, and `tsx/preflight`, which loads it, hook
 * the CommonJS loader only; the other modules of tsx register no hooks as they
 * load.
 */
const ASYNCHRONOUS_TSX =
  /(?:^|[/\\])tsx(?:[/\\](?:dist[/\\](?:esm[/\\]index|loader)\.mjs|esm))?$/u

/**
 * Checks that tsx can load modules beside mootant's synchronous module hooks in
 * Mocha's test processes. Node versions that compile CommonJS modules past
 * `Module.prototype._compile` once such a hook is registered, such as Node
 * 22.15 to 22.22.2 and 24.0 to 24.11.0, also lack the fix of asynchronous
 * module hooks registered beside it, and every release of tsx registers
 * asynchronous hooks there, so each test process fails as soon as it loads
 * Mocha, whose modules are CommonJS. On later versions, tsx 4.23.1 and later
 * registers synchronous ones.
 *
 * @param input - The Node of the test processes and what they load.
 * @param input.loaders - Modules the test processes load before the test files:
 *   the values of Node's loader flags and of Mocha's `--require`.
 * @param input.compiles - Whether Node compiles CommonJS modules through
 *   `Module.prototype._compile` once a synchronous module hook is registered
 *   (`readNodeRuntime`).
 * @param input.version - Version of Node, such as `v24.11.0`.
 * @returns A sentence naming the problem, or null.
 */
export function checkLoaderHooks(input: {
  loaders: readonly string[]
  compiles: boolean
  version: string
}): string | null {
  if (
    input.compiles ||
    input.loaders.every(loader => !ASYNCHRONOUS_TSX.test(loader))
  ) {
    return null
  }
  return `tsx cannot load modules beside mootant's module hooks on Node ${input.version}; use Node 22.22.3, 24.11.1 or a later version, with tsx 4.23.1 or later.`
}
