import {
  copyFile,
  realpath,
  mkdtemp,
  symlink,
  mkdir,
  rm,
} from 'node:fs/promises'
import { beforeAll, afterAll, describe, expect, it } from 'vitest'
import { execFile } from 'node:child_process'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { SlimRunReport } from '../../../types/report/slim-run-report'

import { getCleanEnvironment } from '../../helpers/get-clean-environment'
import { locatePackage } from '../../../core/files/locate-package'
import { writePackage } from '../../helpers/write-package'
import { dependencies } from '../../../package.json'

/**
 * Source of the project: a counter that only the hooks of its test check.
 */
const COUNTER = `export let state = { count: 0 }

export function bump(step) {
  state.count += step
}
`

/**
 * Test of the counter. Its hooks set the counter before the test and check it
 * after, and check that the worker keeps the variable of mootant from tests.
 */
const COUNTER_TEST = `import { aroundEach, beforeEach, expect, it } from 'vitest'

import { bump, state } from '../src/counter.js'

beforeEach(() => {
  expect(process.env.MOOTANT_VITEST).toBeUndefined()
  state.count = 1
})

aroundEach(async runTest => {
  await runTest()
  expect(state.count).toBe(3)
})

it('adds the step', () => {
  bump(2)
})
`

/**
 * Root of the repository, whose package the test builds.
 */
let repository = path.resolve(import.meta.dirname, '../../..')

/**
 * Temporary directory of the installed package and of the project.
 */
let directory = ''

/**
 * Runs a Node.js script in a directory with the environment of a terminal. The
 * command shims of pnpm set `NODE_PATH`, through which `require` would find the
 * packages of the repository from anywhere, so the script runs without it.
 *
 * @param cwd - Directory to run in.
 * @param words - Path of the script and its arguments.
 * @returns What the script printed.
 */
function runScript(cwd: string, words: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      process.execPath,
      words,
      { env: { ...getCleanEnvironment(), NODE_PATH: undefined }, cwd },
      (error, stdout, stderr) => {
        if (error === null) {
          resolve(stdout)
        } else {
          reject(new Error(`${words.join(' ')}: ${stderr}`, { cause: error }))
        }
      },
    )
  })
}

/**
 * Links a package installed for the repository into a `node_modules` folder, as
 * a package manager installs it there.
 *
 * @param modules - The `node_modules` folder.
 * @param name - Name of the package, scoped or not.
 */
async function linkPackage(modules: string, name: string): Promise<void> {
  let target = path.join(modules, name)
  await mkdir(path.dirname(target), { recursive: true })
  await symlink(locatePackage(name, repository)!, target)
}

describe('vitestAdapter', () => {
  beforeAll(async () => {
    directory = await realpath(
      await mkdtemp(path.join(tmpdir(), 'mootant-package-')),
    )
  })

  afterAll(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  it('runs the tests of a project with its own Vitest, hooks included, from the package installed apart from it, as npx installs it', async () => {
    let modules = path.join(directory, 'npx/node_modules')
    let mootant = path.join(modules, 'mootant')
    let bin = path.join(mootant, 'bin/mootant.js')
    let project = path.join(directory, 'project')
    await runScript(repository, [
      path.join(locatePackage('vite', repository)!, 'bin/vite.js'),
      'build',
      '--outDir',
      path.join(mootant, 'dist'),
      '--logLevel',
      'error',
    ])
    await mkdir(path.dirname(bin))
    await copyFile(path.join(repository, 'bin/mootant.js'), bin)
    await copyFile(
      path.join(repository, 'package.json'),
      path.join(mootant, 'package.json'),
    )
    await Promise.all(
      Object.keys(dependencies).map(name => linkPackage(modules, name)),
    )
    await writePackage(
      project,
      { type: 'module', private: true },
      { 'test/counter.test.js': COUNTER_TEST, 'src/counter.js': COUNTER },
    )
    await linkPackage(path.join(project, 'node_modules'), 'vitest')

    let report = JSON.parse(
      await runScript(project, [bin, 'run', 'src', '--all', '--json']),
    ) as SlimRunReport

    expect(report.diagnostics).toStrictEqual([])
    expect(report.summary.totalTests).toBe(1)
    expect(
      report.mutants.map(
        mutant => `${mutant.line} ${mutant.mutator} ${mutant.status}`,
      ),
    ).toStrictEqual(['1 number-literal Survived', '4 statement-removal Killed'])
  }, 180_000)
})
