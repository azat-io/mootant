import type { builtinEnvironments } from 'vitest/runtime'
import type { TestRunner } from 'vitest'

import { pathToFileURL } from 'node:url'

import type { VitestModules } from '../types/vitest-modules'

/**
 * Parts of the project's Vitest that mootant's runner uses.
 */
interface ProjectVitest {
  /**
   * Test environments that come with Vitest, by name.
   */
  builtinEnvironments: typeof builtinEnvironments

  /**
   * Runner of Vitest, which mootant's runner extends.
   */
  TestRunner: typeof TestRunner
}

/**
 * Imports `vitest` and `vitest/runtime` in a worker from the files the main
 * process found from the project root and passed in the worker's environment
 * variable `MOOTANT_VITEST` (`createForksPool`), never from mootant's own
 * location. So the runner extends the very `TestRunner` the worker and the test
 * files use, also when mootant runs from outside the project, as with npx. The
 * variable is removed, so tests never see it.
 *
 * @returns The runner class and the built-in test environments of Vitest.
 */
export async function importVitest(): Promise<ProjectVitest> {
  let modules = JSON.parse(process.env['MOOTANT_VITEST']!) as VitestModules
  delete process.env['MOOTANT_VITEST']
  let vitest = (await import(pathToFileURL(modules.vitest).href)) as {
    TestRunner: typeof TestRunner
  }
  let runtime = (await import(pathToFileURL(modules.runtime).href)) as {
    builtinEnvironments: typeof builtinEnvironments
  }
  return {
    builtinEnvironments: runtime.builtinEnvironments,
    TestRunner: vitest.TestRunner,
  }
}
