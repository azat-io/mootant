import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { getUnitCommand } from '../../../adapters/mocha/get-unit-command'

/**
 * Path of the preload.
 */
const PRELOAD = '/m/preload.js'

/**
 * Real path of Mocha's directory.
 */
const MOCHA = '/p/node_modules/mocha'

/**
 * Path of Mocha's command line.
 */
const CLI = path.join(MOCHA, 'lib', 'cli', 'cli.js')

/**
 * Path of mootant's reporter module.
 */
const REPORTER = '/w/mocha/reporter.cjs'

/**
 * Flags mootant appends to Mocha's arguments.
 */
const APPENDED = ['--no-parallel', '--no-bail', '--reporter', REPORTER]

describe('getUnitCommand', () => {
  let directory = ''

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  it("runs the preload, the command's Node flags, those of Mocha's options, Mocha's command line and its arguments with mootant's flags before a kept --", async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'mootant-unit-'))

    expect(
      getUnitCommand({
        node: ['--trace-warnings', '--import=tsx'],
        args: ['--grep', 'a', '--', 'test/a.js'],
        nodeFlags: ['--expose-gc'],
        env: { HOME: '/h' },
        reporter: REPORTER,
        preload: PRELOAD,
        timeouts: true,
        mocha: MOCHA,
        directory,
      }),
    ).toStrictEqual({
      args: [
        '--import',
        pathToFileURL(PRELOAD).href,
        '--expose-gc',
        '--trace-warnings',
        '--import=tsx',
        CLI,
        '--grep',
        'a',
        ...APPENDED,
        '--',
        'test/a.js',
      ],
      env: { HOME: '/h' },
      allowsSpares: true,
      diagnostics: [],
    })
  })

  it("leaves debugger flags of Mocha's options off Node's command line, each with a warning, and turns Mocha's timeouts off after mootant's flags when the inspect found them off", async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'mootant-unit-'))

    expect(
      getUnitCommand({
        node: ['--inspect=9229', '--expose-gc', '--debug-port=1'],
        args: ['--inspect'],
        reporter: REPORTER,
        preload: PRELOAD,
        timeouts: false,
        nodeFlags: [],
        mocha: MOCHA,
        directory,
        env: {},
      }),
    ).toStrictEqual({
      diagnostics: [
        {
          message: 'mootant ignores --inspect=9229 of the Mocha options.',
          code: 'config-overridden',
          severity: 'warning',
          column: null,
          line: null,
          file: null,
        },
        {
          message: 'mootant ignores --debug-port=1 of the Mocha options.',
          code: 'config-overridden',
          severity: 'warning',
          column: null,
          line: null,
          file: null,
        },
      ],
      args: [
        '--import',
        pathToFileURL(PRELOAD).href,
        '--expose-gc',
        CLI,
        '--inspect',
        ...APPENDED,
        '--timeout=0',
      ],
      allowsSpares: true,
      env: {},
    })
  })

  it("runs Mocha's arguments that it is given, such as those of bin/mocha.js's child, in place of the command's, with mootant's flags after them", async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'mootant-unit-'))

    expect(
      getUnitCommand({
        args: ['spec', '--no-config', '--no-package', '--grep', 'base'],
        node: ['--expose-gc'],
        reporter: REPORTER,
        preload: PRELOAD,
        timeouts: true,
        nodeFlags: [],
        mocha: MOCHA,
        directory,
        env: {},
      }).args,
    ).toStrictEqual([
      '--import',
      pathToFileURL(PRELOAD).href,
      '--expose-gc',
      CLI,
      'spec',
      '--no-config',
      '--no-package',
      '--grep',
      'base',
      ...APPENDED,
    ])
  })

  it('requires the preload first when NODE_OPTIONS requires modules', async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'mootant-unit-'))

    expect(
      getUnitCommand({
        env: { NODE_OPTIONS: '--require ./a.cjs' },
        reporter: REPORTER,
        preload: PRELOAD,
        timeouts: true,
        nodeFlags: [],
        mocha: MOCHA,
        directory,
        args: [],
        node: [],
      }),
    ).toMatchObject({
      env: { NODE_OPTIONS: `--require="${PRELOAD}" --require ./a.cjs` },
      args: [CLI, ...APPENDED],
      allowsSpares: true,
    })
  })

  it("starts no spare with a legacy loader of Mocha's options, which the preload follows through a module of its own", async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'mootant-unit-'))

    expect(
      getUnitCommand({
        node: ['--experimental-loader=./loader.mjs'],
        reporter: REPORTER,
        preload: PRELOAD,
        timeouts: true,
        nodeFlags: [],
        mocha: MOCHA,
        directory,
        args: [],
        env: {},
      }),
    ).toMatchObject({
      args: [
        '--require',
        path.join(directory, 'preload.cjs'),
        '--experimental-loader=./loader.mjs',
        CLI,
        ...APPENDED,
      ],
      allowsSpares: false,
    })
  })

  it('starts no spare with a flag that keeps an idle process busy, in NODE_OPTIONS too', async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'mootant-unit-'))

    expect(
      getUnitCommand({
        nodeFlags: ['--cpu-prof'],
        reporter: REPORTER,
        preload: PRELOAD,
        timeouts: true,
        mocha: MOCHA,
        directory,
        args: [],
        node: [],
        env: {},
      }).allowsSpares,
    ).toBe(false)
    expect(
      getUnitCommand({
        env: { NODE_OPTIONS: '--heap-prof' },
        reporter: REPORTER,
        preload: PRELOAD,
        timeouts: true,
        nodeFlags: [],
        mocha: MOCHA,
        directory,
        args: [],
        node: [],
      }).allowsSpares,
    ).toBe(false)
  })
})
