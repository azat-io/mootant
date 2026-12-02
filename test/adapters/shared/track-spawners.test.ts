import { describe, expect, it } from 'vitest'
import childProcess from 'node:child_process'
import { promisify } from 'node:util'

import type { EnvironmentProxyState } from '../../../adapters/shared/types/environment-proxy-state'

import { createEnvironmentProxy } from '../../../adapters/shared/create-environment-proxy'
import { trackSpawners } from '../../../adapters/shared/track-spawners'

/**
 * Puts a tracking proxy of the variables in place of `process.env` while a
 * function runs.
 *
 * @param run - Function to run.
 * @returns Names the proxy reported.
 */
async function trackWhile(run: () => Promise<void> | void): Promise<string[]> {
  let names: string[] = []
  let { env } = process
  process.env = createEnvironmentProxy(
    env,
    createState(names),
  ) as NodeJS.ProcessEnv
  try {
    await run()
  } finally {
    process.env = env
  }
  return names
}

/**
 * Creates a tracking state like that of a test process, which ignores the
 * variable Node copies to every child itself.
 *
 * @param names - Receives the names reported.
 * @returns The state, with `GITHUB_SHA` counted by name only.
 */
function createState(names: string[]): EnvironmentProxyState {
  return {
    record: name => {
      names.push(name)
    },
    ignored: new Set(['NODE_V8_COVERAGE']),
    byName: new Set(['GITHUB_SHA']),
    listing: null,
  }
}

describe('trackSpawners', () => {
  it('reports * when a child gets the variables of the process, and nothing when it gets its own', async () => {
    let names: string[] = []
    trackSpawners(process.env, name => {
      names.push(name)
    })
    let node = process.execPath
    childProcess.spawnSync(node, ['-e', '0'])
    childProcess.spawnSync(node, ['-e', '0'], { stdio: 'ignore' })
    childProcess.spawnSync(node, ['-e', '0'], { env: process.env })
    childProcess.spawnSync(node, ['-e', '0'], { env: null as never })

    expect(names).toStrictEqual(['*', '*', '*', '*'])

    names.length = 0
    childProcess.spawnSync(node, ['-e', '0'], { env: { PATH: '' } })

    // eslint-disable-next-line typescript/strict-void-return -- promisify takes the promise form the function carries.
    await promisify(childProcess.execFile)(node, ['-e', '0'])

    expect(names).toStrictEqual(['*'])
  })

  it('wraps once and reports to the latest receiver alone', () => {
    let first: string[] = []
    let second: string[] = []
    trackSpawners(process.env, name => {
      first.push(name)
    })
    let { spawnSync } = childProcess
    trackSpawners(process.env, name => {
      second.push(name)
    })
    childProcess.spawnSync(process.execPath, ['-e', '0'])

    expect(childProcess.spawnSync).toBe(spawnSync)
    expect([first, second]).toStrictEqual([[], ['*']])

    trackSpawners(process.env, null)
    childProcess.spawnSync(process.execPath, ['-e', '0'])

    expect(second).toStrictEqual(['*'])
  })

  it('lets Node list a tracking proxy it passes on as the variables, as the proxy reports only *', async () => {
    trackSpawners(process.env, null)
    let node = process.execPath
    let tracked = await trackWhile(() => {
      let { env } = process
      let print = ['-e', 'process.stdout.write(process.env.GITHUB_SHA ?? "")']
      env['GITHUB_SHA'] = 'commit'
      let outputs = [
        childProcess.spawnSync(node, print).stdout,
        childProcess.spawnSync(node, print, { env }).stdout,
      ]
      delete env['GITHUB_SHA']

      expect(outputs.map(String)).toStrictEqual(['commit', 'commit'])
    })

    expect(new Set(tracked)).toStrictEqual(new Set(['*']))
  })

  it('lets Node list process.env after code read a variable of it by name', async () => {
    trackSpawners(process.env, null)
    let tracked = await trackWhile(() => {
      process.env['GITHUB_SHA'] = 'commit'
      let paths = process.env['PATH'] ?? ''
      childProcess.spawnSync(process.execPath, ['-e', '0'], {
        env: process.env,
      })
      delete process.env['GITHUB_SHA']

      expect(paths).not.toBe('')
    })

    expect(tracked).toStrictEqual(['PATH', '*'])
  })

  it('lets Node list a tracking proxy over a proxy that reads process.env, as Vitest gives import.meta.env', async () => {
    trackSpawners(process.env, null)
    let names: string[] = []
    let state = createState(names)
    let { env } = process
    let outer = createEnvironmentProxy(
      new Proxy(env, {
        get: (_, name) => Reflect.get(process.env, name) as unknown,
      }),
      state,
    )
    process.env = createEnvironmentProxy(env, state) as NodeJS.ProcessEnv
    try {
      childProcess.spawnSync(process.execPath, ['-e', '0'], {
        env: outer as NodeJS.ProcessEnv,
      })
    } finally {
      process.env = env
    }
    await Promise.resolve()

    expect(new Set(names)).toStrictEqual(new Set(['*']))
  })

  it('leaves the arguments as they are, so what their getters read counts and what they write reaches the child', async () => {
    trackSpawners(process.env, null)
    let print = ['-e', 'process.stdout.write(process.env.MOOTANT_FLAG ?? "")']
    Object.defineProperty(print, 0, {
      get: () => {
        process.env['MOOTANT_FLAG'] = process.env['GITHUB_SHA'] ?? 'new'
        return '-e'
      },
      enumerable: true,
    })
    let output = ''
    let tracked = await trackWhile(() => {
      output = String(childProcess.spawnSync(process.execPath, print).stdout)
      delete process.env['MOOTANT_FLAG']
    })

    expect(output).toBe('new')
    expect(tracked).toContain('GITHUB_SHA')
  })

  it('keeps the callback of execFile however the arguments and options are left out', async () => {
    trackSpawners(process.env, null)
    /**
     * Runs a process with the given arguments and options and waits for its
     * callback.
     *
     * @param parameters - Arguments and options.
     * @returns Whether the callback ran without an error.
     */
    async function run(parameters: unknown[]): Promise<boolean> {
      return await new Promise(resolve => {
        let child = Reflect.apply(childProcess.execFile, childProcess, [
          process.execPath,
          ...parameters,
          (error: Error | null) => {
            resolve(error === null)
          },
        ]) as childProcess.ChildProcess
        child.stdin?.end()
      })
    }
    let results: boolean[] = []
    await trackWhile(async () => {
      results = await Promise.all(
        [
          [undefined, undefined],
          [null, null],
          [['-e', '0'], undefined],
          [],
        ].map(run),
      )
    })

    expect(results).toStrictEqual([true, true, true, true])
  })

  it('says whether a promisified execFile or exec was made before the first call, which no wrapper sees', () => {
    expect(trackSpawners(process.env, null)).toBe(false)
  })
})
