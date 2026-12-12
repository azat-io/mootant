import { writeFile, realpath, mkdir } from 'node:fs/promises'
import { availableParallelism } from 'node:os'
import path from 'node:path'

import type { AdapterSession } from '../../types/adapter/adapter-session'
import type { AdapterContext } from '../../types/adapter/adapter-context'
import type { MochaAdapterOptions } from './types/mocha-adapter-options'
import type { MochaHandle } from './types/mocha-handle'

import { readEnvironmentFileOptions } from '../shared/read-environment-file-options'
import { readPreforkSwitch } from '../shared/read-prefork-switch'
import { stopProcessGroup } from '../shared/stop-process-group'
import { getMochaCacheInputs } from './get-mocha-cache-inputs'
import { readNodeOptions } from '../shared/read-node-options'
import { readNodeRuntime } from '../shared/read-node-runtime'
import { listMochaTestFiles } from './list-mocha-test-files'
import { listFlagValues } from '../shared/list-flag-values'
import { loadsBabelRegister } from './loads-babel-register'
import { getSpareLimit } from '../shared/get-spare-limit'
import { checkMochaSupport } from './check-mocha-support'
import { checkLoaderHooks } from './check-loader-hooks'
import { findMochaCommand } from './find-mocha-command'
import { findScriptShell } from './find-script-shell'
import { LOADER_FLAGS } from '../shared/loader-flags'
import { includesTsx } from '../shared/includes-tsx'
import { getPreloadPath } from './get-preload-path'
import { getUnitCommand } from './get-unit-command'
import { resolveMocha } from './resolve-mocha'
import { inspectMocha } from './inspect-mocha'
import { runIsolated } from './run-isolated'
import { runDry } from './run-dry'

/**
 * Text of mootant's reporter module, which Mocha requires by its path: it gives
 * the reporter class that the preload of the process holds, so the reporter
 * shares the preload's state.
 */
const REPORTER =
  "module.exports = globalThis[Symbol.for('mootant.mocha')].Reporter\n"

/**
 * Starts a Mocha session: finds the shell that runs the project's scripts
 * (`findScriptShell`), the Mocha command, whose globs that shell decides
 * (`findMochaCommand`), and the project's Mocha (`resolveMocha`), asks the Node
 * of mootant's process, which runs the tests, whether it compiles CommonJS
 * modules through `Module.prototype._compile` (`readNodeRuntime`), and reads
 * what a run of that Mocha runs in a test process of its own (`inspectMocha`).
 * The test processes get the variables of mootant's process, the command and
 * the options, without those named `MOOTANT_*`. When `bin/mocha.js` would spawn
 * a child, they get the variables as the child inherits them, and Mocha's
 * arguments as the child gets them (`MochaInspectRecord.child`), so they do not
 * run the rc file again, and they leave out the Node flags of the command, as
 * the child does. Without `NODE_OPTIONS` among those variables, they get the
 * one that the env files of their Node flags set, which Node takes from there
 * (`readEnvironmentFileOptions`). Then it refuses the options mootant cannot
 * run with and warns about those it overrides (`checkMochaSupport`), and
 * refuses tsx where it cannot load modules beside mootant's module hooks, with
 * the loaders of `NODE_OPTIONS`, of the Node flags of the command that the test
 * processes keep and of the options, and of Mocha's `--require`
 * (`checkLoaderHooks`), which also tell whether the test processes load tsx
 * (`includesTsx`). It writes mootant's reporter module to the real work
 * directory, and builds what the test processes run (`getUnitCommand`). As many
 * test files run at once as the context's concurrency, else as the cores but
 * one. Isolated runs may start spare test processes, up to the cores the
 * running units leave free (`getSpareLimit`), unless `MOOTANT_PREFORK=0`
 * (`readPreforkSwitch`), Windows or the flags rule them out. Closing the
 * session stops the test processes that still run, spares too, and so does an
 * interrupt of the run (`AdapterContext.signal`), the inspect's included;
 * closing also gives the errors that dry runs kept for failed global teardown
 * (`runDry`). Dry runs run each test file in a test process of its own, and so
 * do isolated units, each with its mutant (`runIsolated`). What every verdict
 * depends on beyond each test file's dependencies is built when the core asks
 * for it after the last dry run (`getMochaCacheInputs`), since it names
 * `@babel/register` when a unit of the dry runs loaded it
 * (`loadsBabelRegister`).
 *
 * @param context - Work directory, concurrency, root and output.
 * @param options - Options of the adapter.
 * @returns Session that knows Mocha's version, the workers, the warnings, the
 *   test files and the cache inputs.
 * @throws {Error} When the command or the test script runs anything besides one
 *   Mocha call, or the test script passes arguments to another script, when
 *   Mocha is missing, older than 10 or under Yarn Plug'n'Play, when the inspect
 *   fails, with what Mocha printed, when the options watch the files or ask for
 *   a dry run, or when tsx cannot load modules beside mootant's module hooks.
 * @throws The reason of the context's signal once it aborted before the
 *   inspect.
 */
export async function startMochaSession(
  context: AdapterContext,
  options: MochaAdapterOptions,
): Promise<AdapterSession> {
  let { root } = context
  let prefork = readPreforkSwitch()
  let shell = await findScriptShell(root)
  let command = await findMochaCommand(root, options.command, shell.name)
  let mocha = await resolveMocha(root)
  let runtime = await readNodeRuntime(process.execPath, context.workDirectory)
  let environment = Object.fromEntries(
    Object.entries({
      ...process.env,
      ...command.env,
      ...options.env,
    }).filter(([name]) => !name.startsWith('MOOTANT_')),
  )
  let groups = new Set<number>()

  /**
   * Stops the test processes of the session that still run, the inspect and
   * spares too.
   */
  function stopGroups(): void {
    for (let pid of groups) {
      stopProcessGroup(pid)
    }
  }

  context.signal?.addEventListener('abort', stopGroups, { once: true })
  let preload = getPreloadPath()
  let inspect = await inspectMocha({
    env: environment,
    context,
    command,
    preload,
    groups,
    mocha,
  })
  environment = Object.fromEntries(
    Object.entries({ ...environment, ...inspect.child?.env }).filter(
      (entry): entry is [string, string] =>
        typeof entry[1] === 'string' && !entry[0].startsWith('MOOTANT_'),
    ),
  )
  let warnings = checkMochaSupport(inspect.options)
  let own = inspect.child === null ? command.nodeFlags : []
  environment = {
    ...readEnvironmentFileOptions(root, [...own, ...inspect.node]),
    ...environment,
  }
  let nodeOptions = readNodeOptions(environment['NODE_OPTIONS'] ?? '')
  let flags = [...nodeOptions, ...own, ...inspect.node]
  let loaders = [
    ...listFlagValues(flags, LOADER_FLAGS),
    ...(inspect.options.require ?? []),
  ]
  let refusal = checkLoaderHooks({
    compiles: runtime.compiles,
    version: runtime.version,
    loaders,
  })
  if (refusal !== null) {
    throw new Error(refusal)
  }
  let reporter = path.join(
    await realpath(context.workDirectory),
    'mocha',
    'reporter.cjs',
  )
  await mkdir(path.dirname(reporter), { recursive: true })
  await writeFile(reporter, REPORTER)
  let unit = getUnitCommand({
    args: inspect.child?.args ?? command.args,
    directory: context.workDirectory,
    timeouts: inspect.timeouts,
    mocha: mocha.directory,
    node: inspect.node,
    env: environment,
    nodeFlags: own,
    reporter,
    preload,
  })
  let workers = Math.max(1, context.concurrency ?? availableParallelism() - 1)
  let pipe = process.platform !== 'win32'
  let handle: MochaHandle = {
    state: {
      teardownErrors: new Map(),
      instrumented: new Map(),
      modules: new Map(),
      plan: null,
      count: 0,
    },
    spares: pipe && prefork && unit.allowsSpares ? getSpareLimit(workers) : 0,
    commonjs: !runtime.compiles,
    tsx: includesTsx(loaders),
    node: process.execPath,
    args: unit.args,
    env: unit.env,
    reporter,
    workers,
    context,
    inspect,
    preload,
    groups,
    mocha,
    pipe,
  }
  return {
    cacheInputs: () =>
      Promise.resolve(
        getMochaCacheInputs({
          babel: [...handle.state.modules.values()].some(modules =>
            loadsBabelRegister(modules),
          ),
          set: { ...command.env, ...options.env },
          nodeFlags: [...own, ...inspect.node],
          version: runtime.version,
          shellFiles: shell.files,
          mocha: mocha.version,
          args: command.args,
          env: environment,
          tsx: handle.tsx,
          inspect,
          root,
        }),
      ),
    listTestFiles: () =>
      listMochaTestFiles(handle, [
        ...nodeOptions,
        ...command.nodeFlags,
        ...inspect.node,
      ]),
    close: () => {
      stopGroups()
      handle.groups.clear()
      return Promise.resolve([...handle.state.teardownErrors.values()])
    },
    runBatch: () =>
      Promise.reject(new Error('The mocha adapter has no batch mode.')),
    diagnostics: [...command.diagnostics, ...warnings, ...unit.diagnostics],
    runIsolated: plan => runIsolated(handle, plan),
    dryRun: request => runDry(handle, request),
    workers: handle.workers,
    version: mocha.version,
  }
}
