import { readdir, mkdtemp, cp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { MochaAdapterOptions } from '../../adapters/mocha/types/mocha-adapter-options'

import { readMochaReference } from './read-mocha-reference'
import { mochaAdapter } from '../../adapters/mocha/index'
import { classifyVerdict } from './classify-verdict'
import { runMutants } from '../../core/run-mutants'
import { createBuiltIns } from './create-built-ins'
import { describeMutant } from './describe-mutant'
import { runReference } from './run-reference'

/**
 * Runs the mutants of a copy of a Mocha fixture with mootant and by hand, where
 * each source file `src/<name>.<ext>` is reached only by the test files
 * `test/<name>.test.<ext>`. The run by hand is plain Mocha on that one test
 * file: the project's `bin/mocha.js` with the command's arguments and
 * variables, on a copy whose configs and `MOCHA_OPTIONS` name no spec
 * (`readMochaReference`), so the test file is the only spec. It reads nothing
 * from the adapter. The caller clears the variables that must not reach Mocha
 * for both runs (`clearVariables` of `createMochaScope`).
 *
 * @param root - Root of the copy of the fixture.
 * @param options - Options of the adapter, which the run by hand reads too.
 * @returns Mootant's run, whether the copy without a mutant passed by hand, and
 *   a row per mutant: its description, its verdict reduced by `classifyVerdict`
 *   and its verdict by hand.
 */
export async function runMochaBothWays(
  root: string,
  options: MochaAdapterOptions = {},
): Promise<{
  rows: { reference: string; verdict: string; mutant: string }[]
  result: Awaited<ReturnType<typeof runMutants>>
  original: boolean
}> {
  let result = await runMutants({
    builtIns: createBuiltIns('mocha', mochaAdapter(options)),
    paths: ['src'],
    concurrency: 2,
    cache: false,
    cwd: root,
  })
  let copy = await mkdtemp(path.join(tmpdir(), 'mootant-mocha-reference-'))
  try {
    await cp(root, copy, { recursive: true })
    let { args, env } = await readMochaReference(copy, options)
    let tests = await readdir(path.join(copy, 'test'))
    let reference = await runReference(
      copy,
      result.results.map(entry => entry.mutant),
      {
        testFiles: file => {
          let name = path.basename(file, path.extname(file))
          return tests
            .filter(test => test.startsWith(`${name}.test.`))
            .map(test => `test/${test}`)
        },
        args: [path.join(copy, 'node_modules/mocha/bin/mocha.js'), ...args],
        node: process.execPath,
        timeout: 10_000,
        env,
      },
    )
    return {
      rows: result.results.map(entry => ({
        reference: reference.verdicts.get(entry.mutant.id)!,
        verdict: classifyVerdict(entry),
        mutant: describeMutant(entry),
      })),
      original: reference.original,
      result,
    }
  } finally {
    await rm(copy, { recursive: true, force: true })
  }
}
