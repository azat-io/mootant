import { execFileSync, spawnSync } from 'node:child_process'
import { describe, expect, it, vi } from 'vitest'
import childProcess from 'node:child_process'
import { promisify } from 'node:util'

import { trackEnvironment } from '../../../adapters/shared/track-environment'

/**
 * Lets the current synchronous run end, so a listing of the variables no longer
 * covers the names read after it.
 */
async function nextRun(): Promise<void> {
  await Promise.resolve()
}

describe('trackEnvironment', () => {
  it('reports the variables code reads, and all of them when it lists them', async () => {
    let names: string[] = []
    let state = { metaEnv: { MODE: 'test' } as object }
    let real = trackEnvironment(
      { ignored: new Set(['VITEST_POOL_ID']), holder: state },
      name => {
        names.push(name)
      },
    )
    process.env['MOOTANT_SET'] = 'value'
    process.env['GITHUB_SHA'] = 'commit'

    expect(process.env['MOOTANT_SET']).toBe('value')
    expect('MOOTANT_HAS' in process.env).toBe(false)
    expect(Object.hasOwn(process.env, 'MOOTANT_OWN')).toBe(false)
    expect(process.env['VITEST_POOL_ID']).toBeDefined()
    expect('NODE_V8_COVERAGE' in process.env).toBeTypeOf('boolean')
    expect(Reflect.get(process.env, Symbol.iterator)).toBeUndefined()
    expect(real['MOOTANT_SET']).toBe('value')
    expect(names).toStrictEqual(['MOOTANT_SET', 'MOOTANT_HAS', 'MOOTANT_OWN'])

    names.length = 0
    let copy = { ...process.env }

    expect(copy['MOOTANT_SET']).toBe('value')
    expect(Object.keys(process.env)).toContain('MOOTANT_SET')
    expect(Object.entries(process.env).length).toBeGreaterThan(0)
    expect(JSON.stringify(process.env)).toContain('MOOTANT_SET')
    expect(process.env['MOOTANT_SET']).toBe('value')
    expect(process.env['GITHUB_SHA']).toBe('commit')
    expect(names).toStrictEqual(['*', '*', '*', '*', 'GITHUB_SHA'])

    await nextRun()
    names.length = 0
    let { metaEnv } = state

    expect(Reflect.get(metaEnv, 'MODE')).toBe('test')
    expect('DEV' in metaEnv).toBe(false)
    expect(Object.keys(metaEnv)).toStrictEqual(['MODE'])
    expect(names).toStrictEqual(['MODE', 'DEV', '*'])

    await nextRun()
    names.length = 0

    expect(process.env['MOOTANT_SET']).toBe('value')
    expect(names).toStrictEqual(['MOOTANT_SET'])

    delete process.env['MOOTANT_SET']
    delete process.env['GITHUB_SHA']
  })

  it('reports all variables when a child process gets those of the worker', async () => {
    let names: string[] = []
    let real = trackEnvironment({ ignored: [] }, name => {
      names.push(name)
    })
    let node = process.execPath

    expect(
      spawnSync(node, ['-e', '0'], { env: { PATH: '' }, stdio: 'ignore' })
        .status,
    ).toBe(0)

    await nextRun()

    expect(names).toStrictEqual([])

    expect(String(execFileSync(node, ['-e', '0']))).toBe('')
    expect(spawnSync(node, ['-e', '0'], { env: process.env }).status).toBe(0)
    expect(spawnSync(node, ['-e', '0'], { env: real }).status).toBe(0)
    expect(spawnSync(node, ['-e', '0'], { env: null as never }).status).toBe(0)

    await nextRun()

    expect(names.length).toBeGreaterThanOrEqual(4)
    expect(new Set(names)).toStrictEqual(new Set(['*']))

    names.length = 0

    expect(String(execFileSync(node, ['-e', '0']))).toBe('')

    let run = process.env['GITHUB_RUN_ID']

    expect(run === undefined || typeof run === 'string').toBe(true)
    expect(names.at(-1)).toBe('GITHUB_RUN_ID')
    expect(new Set(names.slice(0, -1))).toStrictEqual(new Set(['*']))

    await nextRun()
    names.length = 0
    let execute = Reflect.get(childProcess.execFile, promisify.custom) as (
      file: string,
      parameters: string[],
    ) => Promise<{ stdout: string }>
    let { stdout } = await execute(node, ['-e', 'process.stdout.write("ok")'])

    expect(stdout).toBe('ok')
    expect(names[0]).toBe('*')

    trackEnvironment({ ignored: [] }, null)
  })

  it('reports a read held back as the start of a listing to the receiver it was made for', () => {
    let first: string[] = []
    let second: string[] = []
    let state = { metaEnv: { GITHUB_SHA: 'commit', MODE: 'test' } as object }
    trackEnvironment({ holder: state, ignored: [] }, name => {
      first.push(name)
    })
    let { metaEnv } = state

    expect(Object.getOwnPropertyNames(metaEnv)).toStrictEqual([
      'GITHUB_SHA',
      'MODE',
    ])
    expect(Object.getOwnPropertyDescriptor(metaEnv, 'GITHUB_SHA')?.value).toBe(
      'commit',
    )
    expect(first).toStrictEqual(['*'])

    trackEnvironment({ holder: state, ignored: [] }, other => {
      second.push(other)
    })

    expect(first).toStrictEqual(['*', 'GITHUB_SHA'])

    trackEnvironment({ holder: state, ignored: [] }, null)

    expect(second).toStrictEqual([])
  })

  it('tracks process.env alone without a holder and applies the latest ignored list', async () => {
    let names: string[] = []
    trackEnvironment({ ignored: ['MOOTANT_SKIPPED'] }, name => {
      names.push(name)
    })

    expect(process.env['MOOTANT_SKIPPED']).toBeUndefined()
    expect(process.env['MOOTANT_READ']).toBeUndefined()

    trackEnvironment({ ignored: [] }, name => {
      names.push(name)
    })

    expect(process.env['MOOTANT_SKIPPED']).toBeUndefined()

    trackEnvironment({ ignored: [] }, null)
    await nextRun()

    expect(names).toStrictEqual(['MOOTANT_READ', 'MOOTANT_SKIPPED'])
  })

  it("reports a read of the variable that marks Babel's worker thread at once during a listing, which never holds it", async () => {
    let names: string[] = []
    trackEnvironment({ ignored: [] }, name => {
      names.push(name)
    })

    expect(Object.keys(process.env).length).toBeGreaterThan(0)
    expect(
      process.env['___INTERNAL___IS_INSIDE_BABEL_REGISTER_WORKER___'],
    ).toBeUndefined()
    expect(names).toStrictEqual([
      '*',
      '___INTERNAL___IS_INSIDE_BABEL_REGISTER_WORKER___',
    ])

    await nextRun()
    trackEnvironment({ ignored: [] }, null)

    expect(names).toStrictEqual([
      '*',
      '___INTERNAL___IS_INSIDE_BABEL_REGISTER_WORKER___',
    ])
  })

  it('reports at once a variable counted by name that a listing reads while the call says late, and holds such a read back again after a call that does not', async () => {
    vi.stubEnv('GITHUB_SHA', 'commit')
    let names: string[] = []
    try {
      trackEnvironment({ ignored: [], late: true }, name => {
        names.push(name)
      })

      expect(Object.keys(process.env)).toContain('GITHUB_SHA')
      expect(names[0]).toBe('*')
      expect(names).toContain('GITHUB_SHA')

      await nextRun()
      names.length = 0
      trackEnvironment({ ignored: [] }, name => {
        names.push(name)
      })

      expect(Object.keys(process.env)).toContain('GITHUB_SHA')
      expect(process.env['GITHUB_SHA']).toBe('commit')
      expect(names).toStrictEqual(['*'])

      await nextRun()

      expect(names).toStrictEqual(['*', 'GITHUB_SHA'])
    } finally {
      trackEnvironment({ ignored: [] }, null)
      /* Cspell:disable-next-line */
      vi.unstubAllEnvs()
    }
  })

  it('installs once and passes reads to the current receiver only', async () => {
    let first: string[] = []
    let second: string[] = []
    let state = { metaEnv: {} as object }
    trackEnvironment({ holder: state, ignored: [] }, name => {
      first.push(name)
    })
    let { metaEnv } = state
    let proxy = process.env
    trackEnvironment({ holder: state, ignored: [] }, name => {
      second.push(name)
    })

    expect(process.env).toBe(proxy)
    expect(state.metaEnv).toBe(metaEnv)
    expect(process.env['MOOTANT_A']).toBeUndefined()

    trackEnvironment({ holder: state, ignored: [] }, null)

    expect(process.env['MOOTANT_B']).toBeUndefined()
    expect(Object.keys(process.env).length).toBeGreaterThan(0)
    expect(Object.keys(process.env).length).toBeGreaterThan(0)

    await nextRun()

    expect(first).toStrictEqual([])
    expect(second).toStrictEqual(['MOOTANT_A'])
  })
})
