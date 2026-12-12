import { afterEach, describe, expect, it, vi } from 'vitest'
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
  afterEach(() => {
    /* Cspell:disable-next-line */
    vi.unstubAllEnvs()
  })

  it('reports * when a child gets the variables of the process, as Node gives them for any falsy env, and nothing when it gets its own', async () => {
    let names: string[] = []
    trackSpawners(process.env, name => {
      names.push(name)
    })
    let node = process.execPath
    let print = ['-e', 'process.stdout.write(process.env.MOOTANT_SEEN ?? "")']
    vi.stubEnv('MOOTANT_SEEN', 'process')
    childProcess.spawnSync(node, ['-e', '0'])
    childProcess.spawnSync(node, ['-e', '0'], { stdio: 'ignore' })
    childProcess.spawnSync(node, ['-e', '0'], { env: process.env })
    childProcess.spawnSync(node, ['-e', '0'], { env: null as never })
    let outputs = [
      childProcess.spawnSync(node, print, { env: '' as never }).stdout,
      childProcess.spawnSync(node, print, { env: false as never }).stdout,
    ]

    expect([outputs.map(String), names]).toStrictEqual([
      ['process', 'process'],
      ['*', '*', '*', '*', '*', '*'],
    ])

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

  it('reports * itself when the options name process.env as Node made it, which Node lists past the tracking proxy in its place', async () => {
    let names: string[] = []
    trackSpawners(process.env, name => {
      names.push(name)
    })
    let real = process.env
    let tracked = await trackWhile(() => {
      childProcess.spawnSync(process.execPath, ['-e', '0'], { env: real })
    })

    expect([names, tracked]).toStrictEqual([['*'], []])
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

  it('gives a child the value from before of a variable the process set for its own use, or none, through a frozen or inheriting env too, which it leaves as it is, and keeps the value set', async () => {
    let node = process.execPath
    let print = [
      '-e',
      'process.stdout.write(process.env.MOOTANT_OWN ?? "none")',
    ]
    /**
     * Starts children in every way that passes on the variables, and one with a
     * value of its own.
     *
     * @returns What each child printed, and the names that the inheriting
     *   variables own after the calls.
     */
    async function run(): Promise<[string[], string[]]> {
      let copy = { ...process.env }
      let frozen = Object.freeze({ env: Object.freeze({ ...process.env }) })
      let inheriting = Object.create(process.env) as NodeJS.ProcessEnv
      let outputs = [
        childProcess.spawnSync(node, print).stdout,
        childProcess.execFileSync(node, print, { env: process.env }),
        childProcess.spawnSync(node, print, { env: copy }).stdout,
        childProcess.spawnSync(node, print, { env: '' as never }).stdout,
        // eslint-disable-next-line typescript/strict-void-return -- promisify takes the promise form the function carries.
        (await promisify(childProcess.execFile)(node, print)).stdout,
        childProcess.spawnSync(node, print, {
          env: { ...copy, MOOTANT_OWN: 'mine' },
        }).stdout,
        childProcess.spawnSync(node, print, { env: frozen.env }).stdout,
        // eslint-disable-next-line typescript/strict-void-return -- promisify takes the promise form the function carries.
        (await promisify(childProcess.execFile)(node, print, frozen)).stdout,
        childProcess.execFileSync(node, print, { env: inheriting }),
      ]
      await trackWhile(() => {
        outputs.push(childProcess.spawnSync(node, print).stdout)
      })

      expect(copy['MOOTANT_OWN']).toBe(process.env['MOOTANT_OWN'])

      return [outputs.map(String), Object.keys(inheriting)]
    }
    vi.stubEnv('MOOTANT_OWN', undefined)
    trackSpawners(process.env, null, { MOOTANT_OWN: '/plan/babel.json' })

    await expect(run()).resolves.toStrictEqual([
      [
        'none',
        'none',
        'none',
        'none',
        'none',
        'mine',
        'none',
        'none',
        'none',
        'none',
      ],
      [],
    ])
    expect(process.env['MOOTANT_OWN']).toBe('/plan/babel.json')

    vi.stubEnv('MOOTANT_OWN', '/user/babel.json')
    trackSpawners(process.env, null, { MOOTANT_OWN: '/plan/babel.json' })

    await expect(run()).resolves.toStrictEqual([
      [
        '/user/babel.json',
        '/user/babel.json',
        '/user/babel.json',
        '/user/babel.json',
        '/user/babel.json',
        'mine',
        '/user/babel.json',
        '/user/babel.json',
        '/user/babel.json',
        '/user/babel.json',
      ],
      [],
    ])
    expect(process.env['MOOTANT_OWN']).toBe('/plan/babel.json')
  })

  it('hands a child the variables that an inheriting env inherits, as Node lists them, when it gives Node a copy', () => {
    vi.stubEnv('MOOTANT_OWN', undefined)
    trackSpawners(process.env, null, { MOOTANT_OWN: '/plan/babel.json' })
    /**
     * What the child prints of a variable set before this file ran, since on
     * Node 22 and 24 `for...in` lists the names of an object that inherits from
     * `process.env` as they were at the first such listing in the process.
     */
    let output = childProcess.execFileSync(
      process.execPath,
      [
        '-e',
        'process.stdout.write((process.env.MOOTANT_OWN ?? "none") + " " + process.env.PATH)',
      ],
      { env: Object.create(process.env) as NodeJS.ProcessEnv },
    )

    expect(String(output)).toBe(`none ${process.env['PATH']}`)
  })

  it('reads only an env that the options own, as Node does, so a child of options that inherit one gets the variables of the process with the value from before', () => {
    vi.stubEnv('MOOTANT_OWN', undefined)
    vi.stubEnv('MOOTANT_SEEN', 'process')
    let names: string[] = []
    trackSpawners(
      process.env,
      name => {
        names.push(name)
      },
      { MOOTANT_OWN: '/plan/babel.json' },
    )
    let outputs = [
      { MOOTANT_OWN: '/plan/babel.json', MOOTANT_SEEN: 'inherited' },
      { MOOTANT_SEEN: 'inherited' },
    ].map(environment =>
      String(
        childProcess.execFileSync(
          process.execPath,
          [
            '-e',
            'process.stdout.write((process.env.MOOTANT_OWN ?? "none") + " " + process.env.MOOTANT_SEEN)',
          ],
          Object.create({
            env: environment,
          }) as childProcess.ExecFileSyncOptions,
        ),
      ),
    )

    expect([outputs, names]).toStrictEqual([
      ['none process', 'none process'],
      ['*', '*'],
    ])
  })

  it('reads the options of a call once, as Node does, whether Node gets a copy of the env or not', async () => {
    vi.stubEnv('MOOTANT_OWN', undefined)
    trackSpawners(process.env, null, { MOOTANT_OWN: '/plan/babel.json' })
    let node = process.execPath
    let reads = 0
    /**
     * Makes options whose working directory is a getter that counts its reads.
     *
     * @param environment - Variables of the child, when it gets its own.
     * @returns The options.
     */
    function count(environment?: NodeJS.ProcessEnv): {
      env?: NodeJS.ProcessEnv
      cwd: string
    } {
      return {
        get cwd() {
          reads += 1
          return process.cwd()
        },
        ...(environment && { env: environment }),
      }
    }
    let counts: number[] = []
    childProcess.spawnSync(node, ['-e', '0'], count())
    counts.push(reads)
    childProcess.spawnSync(node, ['-e', '0'], count({ ...process.env }))
    counts.push(reads)
    childProcess.execFileSync(node, ['-e', '0'], count({ ...process.env }))
    counts.push(reads)
    // eslint-disable-next-line typescript/strict-void-return -- promisify takes the promise form the function carries.
    await promisify(childProcess.execFile)(node, ['-e', '0'], count())
    counts.push(reads)
    childProcess.execSync(`"${node}" -e 0`, count())
    counts.push(reads)

    expect(counts).toStrictEqual([1, 2, 3, 4, 5])
  })

  it('hands a child a variable named __proto__ of an env it copies', () => {
    vi.stubEnv('MOOTANT_OWN', undefined)
    trackSpawners(process.env, null, { MOOTANT_OWN: '/plan/babel.json' })
    let output = childProcess.execFileSync(
      process.execPath,
      [
        '-e',
        'process.stdout.write(Object.keys(process.env).includes("__proto__") + " " + (process.env.MOOTANT_OWN ?? "none"))',
      ],
      { env: { ...process.env, ['__proto__']: 'kept' } },
    )

    expect(String(output)).toBe('true none')
  })

  it('says whether a promisified execFile or exec was made before the first call, which no wrapper sees', () => {
    expect(trackSpawners(process.env, null)).toBe(false)
  })
})
